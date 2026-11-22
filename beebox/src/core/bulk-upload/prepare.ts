/**
 * Bulk-upload preparation (Track 1 of `plan:bulk-file-upload`).
 *
 * Turns a bulk staging session into a committed `upload-batch` document under
 * the target chat's `tmp-upload/`: it **copies** (never moves — parity with
 * capture, which retains staging until delivery is confirmed) the staged files
 * into the batch's attach scope, writes a
 * batch-local `.gitattributes`, writes the summary card, and commits the card
 * + the whole attach scope, so git-annex takes the blobs (see the staging
 * comment below for why the blobs must be staged, not excluded).
 *
 * Idempotence: the batch slug is derived from the session's stable `createdAt` +
 * id, so a crash re-run targets the SAME dir. The card is written last, so its
 * existence marks completion — a re-run whose card exists skips the copy/write
 * and re-commits (a no-op when clean), never a second batch. Sanitization +
 * collision dedupe are deterministic over staged-file order. A commit failure
 * throws loudly; nothing is deleted, so the whole run is safe to retry.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { stageAndCommitPaths } from "../../lib/git/core/operations.js";
import { isHeicFile, normalizeIncomingImage, withExtension } from "../../lib/heic/intake.js";
import { sanitizeFilename, dedupeName, nameKey, summarizeBatch, failedItemsNotArrived } from "./batch-format.js";
import { landmarkScanRelDir } from "../landmark/root-dir.js";
import { attachDirFor } from "../../shared/attach-path.js";
import { createUploadBatchTemplate, parseUploadBatch, type UploadBatchReceived } from "../../schemas/upload-batch.js";
import {
  readStagingSession,
  stagingSessionDir,
  isBulkSession,
  type StagingSession,
} from "../capture/staging-store/core.js";
import { fileExists } from "../../lib/file-exists.js";
import { isWithin } from "../../lib/box-containment.js";

/** The staging session named for bulk preparation is not a `kind: "bulk"` session. */
class NotABulkSessionError extends Error {
  constructor(id: string) {
    super(`Staging session ${id} is not a bulk-upload session`);
    this.name = "NotABulkSessionError";
  }
}

/** A batch's resolved directory escapes the box root (poisoned `contextDir`). */
class BulkBatchPathError extends Error {
  constructor(batchRelDir: string) {
    super(`Bulk batch dir escapes the box root: ${batchRelDir}`);
    this.name = "BulkBatchPathError";
  }
}

/**
 * Defense-in-depth containment guard: the batch dir MUST resolve to inside the
 * box root. `contextDir` is server-derived (never client-supplied) since the
 * traversal fix, but a poisoned on-disk session manifest is still untrusted
 * input — a batch dir that escapes is a broken invariant, not a fallback case.
 */
function assertBatchDirContained(opts: { boxRoot: string; batchRelDir: string }): void {
  const boxResolved = path.resolve(opts.boxRoot);
  const resolved = path.resolve(path.join(opts.boxRoot, opts.batchRelDir));
  if (!isWithin(boxResolved, resolved)) {
    throw new BulkBatchPathError(opts.batchRelDir);
  }
}

/** An item the uploader reported as failed at finalize (supplied by the caller). */
export interface BulkFailedItem {
  /** Predeclared registry item id, when the uploader knows it. */
  id?: string | undefined;
  name: string;
  reason: string;
}

export interface PreparedBulkBatch {
  batchSlug: string;
  /** Box-relative path of the written `upload-batch` card. */
  cardRelPath: string;
  /** Box-relative attach-scope dir holding the blobs + `manifest.json`. */
  attachRelDir: string;
  counts: { registered: number; received: number; missing: number; failed: number };
  totalBytes: number;
  /** The batch's one-line summary — the card body and the `<upload>` wrapper body. */
  summary: string;
  /** The boxholder's verbatim introduction, when the batch carried one. */
  note: string | undefined;
}

/**
 * Prepare (copy + card + attach manifest + commit) one bulk staging session.
 * Returns the batch summary, or `null` if the session vanished before prepare
 * ran (cleaned up / cancelled). Throws {@link NotABulkSessionError} if the id
 * names a non-bulk session.
 */
export async function prepareBulkBatch(opts: {
  boxRoot: string;
  id: string;
  /** Box-relative target context dir; `""` (the root scope) lands under `_content/`. */
  contextDir: string;
  /** Items the uploader reported failing (name + reason), for the `failed` list. */
  failedItems?: BulkFailedItem[];
}): Promise<PreparedBulkBatch | null> {
  const { boxRoot, id, contextDir } = opts;
  const failedItems = opts.failedItems ?? [];

  const session = await readStagingSession({ boxRoot, id });
  if (session === null) return null;
  if (!isBulkSession(session)) throw new NotABulkSessionError(id);

  const batchSlug = bulkBatchSlug({ startedAt: session.createdAt, id });
  const batchRelDir = bulkBatchRelDir({ startedAt: session.createdAt, id, contextDir });
  assertBatchDirContained({ boxRoot, batchRelDir });
  const { cardRelPath, attachRelDir } = await resolveBulkBatchPaths({ boxRoot, startedAt: session.createdAt, id, contextDir });
  const cardAbsPath = path.join(boxRoot, cardRelPath);
  const attachAbsDir = path.join(boxRoot, attachRelDir);

  const summary = await buildBatchSummary({ boxRoot, session, cardAbsPath, attachAbsDir, failedItems });

  await writeAttachGitattributes(attachAbsDir);

  // Stage the BLOB DIRECTORY, not just the control files.
  //
  // This used to stage exactly [card, manifest, .gitignore] and never the
  // blobs — correct under the manifest model, where the bytes were gitignored
  // on purpose. Under git-annex it would silently commit a card describing
  // content that exists in no repository: `git annex pre-commit` cannot annex
  // a path that was never passed to `git add`, and the staging copy is cleaned
  // up after delivery, so the bytes would be gone with nothing reporting it.
  //
  // Staging attachRelDir lets the batch-local `.gitattributes` above route
  // every blob into the annex and keep the control files as plain git objects.
  await stageAndCommitPaths(boxRoot, {
    paths: [cardRelPath, attachRelDir],
    message: `Upload batch: ${batchSlug}`,
    trailers: { "Created-By": "bulk-upload" },
  });

  return {
    batchSlug,
    cardRelPath,
    attachRelDir,
    counts: {
      registered: session.expectedItems?.length ?? 0,
      received: summary.received.length,
      missing: summary.missing.length,
      failed: summary.failed.length,
    },
    totalBytes: summary.totalBytes,
    summary: summary.summary,
    note: summary.note,
  };
}

/**
 * Batch-local `.gitattributes`, replacing the `.gitignore` this used to write.
 *
 * A bulk batch lands ARBITRARY extensions (.zip, .csv, extensionless, …), which
 * the box-wide asset allowlist deliberately does not cover. Under git-annex the
 * old `.gitignore` would have been actively harmful: a gitignored file never
 * reaches the annex, so every batch blob would stay untracked forever and
 * nothing would report it.
 *
 * `annex.largefiles=anything` is correct HERE and only here — a bulk batch
 * genuinely does hold arbitrary types, unlike an ordinary attach scope where
 * cards sit beside the assets. The control files are exempted so
 * they stay ordinary git objects.
 *
 * **It takes two files to annex a `.zip`.** This one widens what git-annex
 * *would* annex; `.git/info/attributes` decides what the filter-process ever
 * *sees*, and it is scoped to the asset extensions. `BULK_BATCH_ATTACH_PATTERN`
 * (`lib/asset-extensions.ts`) is the line over there that puts this scope on the
 * filter's path. Without it this file is inert for exactly the extensions it
 * exists to cover, which is how batch `.zip`s committed as raw blobs between
 * 2026-08-04 and 2026-08-18.
 */
const ATTACH_GITATTRIBUTES = `# Managed by bbx bulk-upload. A batch holds arbitrary file types, so annex
# everything in this scope except the control files. See docs/plans/asset-annex.md.
* annex.largefiles=anything
.gitattributes annex.largefiles=nothing
*.card annex.largefiles=nothing
`;

/** Write the batch-local `.gitattributes` (idempotent — always the same content). */
async function writeAttachGitattributes(attachAbsDir: string): Promise<void> {
  await fs.writeFile(path.join(attachAbsDir, ".gitattributes"), ATTACH_GITATTRIBUTES);
}

interface BatchSummary {
  received: UploadBatchReceived[];
  missing: string[];
  failed: Array<{ name: string; reason: string }>;
  totalBytes: number;
  /** The one-line card body summary (regenerated fresh, or recovered from the card). */
  summary: string;
  /** The boxholder's introduction (from the sealed session, or recovered from the card). */
  note: string | undefined;
}

/**
 * Build (or, on an idempotent re-run, recover) the batch's received/missing/
 * failed summary. When the card doesn't yet exist this copies the staged files
 * into the attach scope, writes the manifest, and writes the card (last, as the
 * completion marker); when it exists the card is parsed back rather than
 * rewriting bytes (which would change mtimes and defeat idempotence).
 */
async function buildBatchSummary(opts: {
  boxRoot: string;
  session: StagingSession;
  cardAbsPath: string;
  attachAbsDir: string;
  failedItems: BulkFailedItem[];
}): Promise<BatchSummary> {
  const { boxRoot, session, cardAbsPath, attachAbsDir, failedItems } = opts;

  if (await fileExists(cardAbsPath)) return recoverSummaryFromCard(cardAbsPath);

  const sessionDir = stagingSessionDir(boxRoot, session.id);
  await fs.mkdir(attachAbsDir, { recursive: true });

  const received: UploadBatchReceived[] = [];
  const usedNames = new Set<string>();
  const arrivedKeys = new Set<string>();

  for (const file of session.files) {
    const stored = await storeBatchFile({ source: path.join(sessionDir, file.filename), name: sanitizeFilename(file.originalName || file.filename), attachAbsDir, usedNames });
    const item: UploadBatchReceived = { name: stored.name, size: stored.size };
    const mimetype = stored.mimeType ?? file.mimeType;
    if (mimetype !== "") item.mimetype = mimetype;
    received.push(item);

    // Match arrival by itemId — every bulk upload carries the registry id, so
    // id is authoritative. Name is only a fallback for a file that somehow lacks
    // an itemId (two registry items can share a name; matching by name alone
    // would wrongly mark BOTH arrived when only one did).
    if (file.itemId !== undefined) arrivedKeys.add(`id:${file.itemId}`);
    else arrivedKeys.add(`name:${file.originalName}`);
  }

  const stillFailed = failedItemsNotArrived({ failedItems, files: session.files });
  const failed = stillFailed.map((f) => ({ name: f.name, reason: f.reason }));
  const failedKeys = new Set<string>();
  for (const f of stillFailed) {
    // Key by id when the uploader knows it, by name ONLY as the fallback for one
    // that doesn't. Adding both would let a single failed item mask every OTHER
    // registry item sharing its name: two picks both called `image.png`, one
    // reported failed and one that never arrived, and the second silently drops
    // out of `missing` — so registered no longer reconciles with
    // received+failed+missing, which is the whole point of the registry.
    if (f.id !== undefined) failedKeys.add(`id:${f.id}`);
    else failedKeys.add(`name:${f.name}`);
  }

  const missing = (session.expectedItems ?? [])
    .filter((it) => {
      const arrived = arrivedKeys.has(`id:${it.id}`) || arrivedKeys.has(`name:${it.name}`);
      const isFailed = failedKeys.has(`id:${it.id}`) || failedKeys.has(`name:${it.name}`);
      return !arrived && !isFailed;
    })
    .map((it) => it.name);
  // NB: `arrived` above resolves by id first (see arrivedKeys construction) — the
  // name branch only catches the itemId-less fallback, so same-named registry
  // items are told apart correctly.

  const totalBytes = received.reduce((n, r) => n + r.size, 0);
  const endedAt = latestUploadedAt(session) ?? session.createdAt;
  const summary = summarizeBatch({ received: received.length, missing: missing.length, failed: failed.length, totalBytes });

  const cardContent = createUploadBatchTemplate({
    batchId: bulkBatchSlug({ startedAt: session.createdAt, id: session.id }),
    targetSessionId: session.targetSessionId,
    startedAt: session.createdAt,
    endedAt,
    registered: session.expectedItems?.length ?? 0,
    totalBytes,
    received,
    missing,
    failed,
    summary,
    note: session.note,
  });
  await fs.writeFile(cardAbsPath, cardContent);

  return { received, missing, failed, totalBytes, summary, note: session.note };
}

/**
 * Copy one staged file into the batch's attach scope. A HEIC is converted to
 * WebP first (plan:heic-intake-conversion). The decision reads only the
 * file's header; only a HEIC is read into memory, so a large video still streams.
 */
async function storeBatchFile(opts: { source: string; name: string; attachAbsDir: string; usedNames: Set<string> }): Promise<{ name: string; size: number; mimeType?: string }> {
  const { source, attachAbsDir, usedNames } = opts;
  if (await isHeicFile(source)) {
    const image = await normalizeIncomingImage({ name: opts.name, bytes: await fs.readFile(source) });
    const name = dedupeName(image.name, usedNames);
    await fs.writeFile(path.join(attachAbsDir, name), image.bytes);
    // A re-run after a crash before the card was written can differ in outcome
    // from the first run (a HEIC kept as `.heic`, then converted to `.webp`).
    // The commit stages the whole directory, so drop the other outcome's file
    // unless this run wrote it for another upload.
    const other = withExtension(name, path.extname(name) === ".webp" ? ".heic" : ".webp");
    if (!usedNames.has(nameKey(other))) await fs.rm(path.join(attachAbsDir, other), { force: true });
    return { name, size: image.bytes.length, ...(image.mimeType === undefined ? {} : { mimeType: image.mimeType }) };
  }
  const name = dedupeName(opts.name, usedNames);
  const destAbs = path.join(attachAbsDir, name);
  await fs.copyFile(source, destAbs);
  // Size straight from the file: git-annex holds the bytes and records their
  // hash itself, so nothing here needs to compute or store one.
  const { size } = await fs.stat(destAbs);
  return { name, size };
}

/** Recover the summary from an already-written card (idempotent re-run). */
async function recoverSummaryFromCard(cardAbsPath: string): Promise<BatchSummary> {
  const content = await fs.readFile(cardAbsPath, "utf-8");
  const parsed = parseUploadBatch(content);
  if (parsed === null) return { received: [], missing: [], failed: [], totalBytes: 0, summary: "", note: undefined };
  const fm = parsed.frontmatter;
  return {
    received: (fm.received ?? []).map((r) => (r.mimetype !== undefined ? { name: r.name, size: r.size, mimetype: r.mimetype } : { name: r.name, size: r.size })),
    missing: (fm.missing ?? []).map((m) => m.name),
    failed: (fm.failed ?? []).map((f) => ({ name: f.name, reason: f.reason })),
    totalBytes: fm["total-bytes"],
    summary: parsed.body.trim(),
    note: fm.note,
  };
}

/** Deterministic `upload-YYYYMMDDTHHMM-<shortId>` slug (mirrors capture's). */
export function bulkBatchSlug(opts: { startedAt: string; id: string }): string {
  const datePart = new Date(opts.startedAt).toISOString().slice(0, 16).replace(/[:-]/g, "");
  const formattedDate = `${datePart.slice(0, 8)}T${datePart.slice(9, 13)}`;
  return `upload-${formattedDate}-${opts.id.slice(0, 8)}`;
}

/**
 * Box-relative batch dir: `<contextDir>/tmp-upload/<slug>`. A root-scope chat
 * (`contextDir` "") lands under `_content/`, the root scope's physical home:
 * the box root is a closed vocabulary, and a bare `tmp-upload/` there made the
 * commit hook refuse every batch.
 */
function bulkBatchRelDir(opts: { startedAt: string; id: string; contextDir: string }): string {
  const slug = bulkBatchSlug({ startedAt: opts.startedAt, id: opts.id });
  return `${landmarkScanRelDir(opts.contextDir)}/tmp-upload/${slug}`;
}

/** A batch's card and its attach scope, box-relative. */
export interface BulkBatchPaths {
  cardRelPath: string;
  attachRelDir: string;
}

/**
 * Where a batch's card and attach scope live, derived from the session.
 *
 * The card is named after the batch slug so its attach scope, by the
 * `<basename>.attach` convention every attach-aware tool follows, is
 * `<slug>.attach`: `bbx rm` and `bbx mv` carry it with the card, and the
 * `upload-` prefix keeps it on the annex filter path (`BULK_BATCH_ATTACH_PATTERN`)
 * wherever the card is moved. Before 2026-10 the names were fixed,
 * `Batch.upload-batch.card` + `Batch.upload-batch.attach`, matching neither the
 * convention nor any tool. A batch already written under those names keeps
 * them: resuming it under the new names would prepare and deliver it twice.
 */
export async function resolveBulkBatchPaths(opts: {
  boxRoot: string;
  startedAt: string;
  id: string;
  contextDir: string;
}): Promise<BulkBatchPaths> {
  const batchRelDir = bulkBatchRelDir(opts);
  const legacyCard = `${batchRelDir}/Batch.upload-batch.card`;
  if (await fileExists(path.join(opts.boxRoot, legacyCard))) {
    return { cardRelPath: legacyCard, attachRelDir: `${batchRelDir}/Batch.upload-batch.attach` };
  }
  const cardRelPath = `${batchRelDir}/${bulkBatchSlug(opts)}.upload-batch.card`;
  return { cardRelPath, attachRelDir: attachDirFor(cardRelPath) };
}

/** Latest `uploadedAt` across the staged files, or `null` when there are none. */
function latestUploadedAt(session: StagingSession): string | null {
  return session.files.reduce<string | null>(
    (latest, f) => (latest === null || f.uploadedAt > latest ? f.uploadedAt : latest),
    null,
  );
}
