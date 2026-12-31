/**
 * Load the real cards and files a view receives from its dependency globs.
 *
 * Shared by the `/api/views/:slug/cards` route (the running app) and the
 * `bbx view check` command, so both feed a view provably the same data. Glob each
 * dependency pattern, parse `.card` files into ViewCard, list non-card files,
 * deep-list each card's attach scope, and annotate git working-tree status.
 *
 * Unlike the route's original inline version, this also reports cards that
 * matched a dependency glob but failed to load (`skipped`) — the route ignores
 * that list (a live page silently omits a broken card), but `bbx view check`
 * surfaces it as author feedback.
 */

import { SOURCE_CARD_SUFFIX, SOURCE_STORE_DIR } from "../sources/paths.js";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { glob } from "glob";
import { BOX_SCAN_IGNORE } from "../../lib/paths/core.js";
import { loadCardFromText } from "../card-io.js";
import { splitCardContent } from "../../exports/cards.js";
import { buildLoadContext } from "../load-context.js";
import { getStatus, gitBoxPrefix, isRepo } from "../../lib/git/core/operations.js";
import { fileEtag } from "../../webapp/file-etag.js";
import { attachDirFor } from "../../shared/attach-path.js";
import { isInBoxNamespace } from "../../shared/ref-path/box-namespace.js";
import { resolveBoxNamespacePathOnDisk } from "../../lib/box-namespace-resolve.js";
import type { ViewCard, ViewFile } from "./types.js";

/**
 * Every top-level box entry that is NOT an underscore area, each as a glob
 * `ignore` pattern (`name` and `name/**`) — passed to every dependency
 * glob so its search root is effectively restricted to box content,
 * regardless of how the pattern itself is phrased (`**\/*.card` included).
 */
async function nonNamespaceIgnorePatterns(boxRoot: string): Promise<string[]> {
  const entries = await fs.readdir(boxRoot, { withFileTypes: true }).catch(() => []);
  const ignore: string[] = [];
  for (const entry of entries) {
    if (isInBoxNamespace(entry.name)) continue;
    ignore.push(entry.name, `${entry.name}/**`);
  }
  return ignore;
}

/** A card whose dependency glob matched but that failed to load. */
export interface SkippedCard {
  path: string;
  error: string;
}

export interface ViewCardsResult {
  cards: ViewCard[];
  files: ViewFile[];
  /** Cards that matched a dependency glob but failed to load. Empty in the happy path. */
  skipped: SkippedCard[];
}

/**
 * Resolve a view's `dependencies` globs to the cards and files it renders.
 * `boxRoot` is the box directory; `dependencies` are the view's glob patterns.
 */
export async function loadViewCards(boxRoot: string, dependencies: string[]): Promise<ViewCardsResult> {
  if (dependencies.length === 0) {
    return { cards: [], files: [], skipped: [] };
  }

  // Collect matching files from all dependency globs: cards parse into
  // ViewCard; everything else (attachments, .md, .jsonl, ...) arrives as
  // metadata in `files`.
  //
  // Round-7 hardening finding 2: a dependency is box CONTENT by definition,
  // so (a) every glob's ROOT is restricted to the underscore areas —
  // `ignorePatterns` excludes every top-level entry that isn't one, so a
  // box-wide pattern like `**/*.doc.card` can never reach `src/` (package
  // internals) even though `boxRoot` is now also the npm package root — and
  // (b) each surviving match still has to clear
  // `resolveBoxNamespacePathOnDisk` in READ mode before it's trusted: a
  // match INSIDE an underscore area can still be a leaf symlink resolving
  // OUTSIDE the namespace (annex-style assets are the legitimate case the
  // "read" mode allows; anything else is dropped).
  const ignorePatterns = [...BOX_SCAN_IGNORE, ...(await nonNamespaceIgnorePatterns(boxRoot))];
  const cardPaths = new Set<string>();
  const filePaths = new Set<string>();
  for (const pattern of dependencies) {
    const matches = await glob(pattern, { cwd: boxRoot, nodir: true, ignore: ignorePatterns });
    for (const m of matches) {
      const ns = await resolveBoxNamespacePathOnDisk({ boxRoot, rawPath: m, mode: "read" });
      if (!ns.ok) continue; // escapes the namespace on disk — dropped, not served
      if (m.endsWith(".card")) cardPaths.add(m);
      else filePaths.add(m);
    }
  }

  const ctx = await buildLoadContext(boxRoot);
  const cards: ViewCard[] = [];
  const skipped: SkippedCard[] = [];

  for (const relPath of cardPaths) {
    try {
      const absPath = path.join(boxRoot, relPath);
      const content = await fs.readFile(absPath, "utf8");
      const loaded = await loadCardFromText({ content, source: absPath, ctx });
      // The same split `card.get` and the todo collector use, so a todo that
      // a view renders through `Markdown` gets the collector's locator.
      const viewCard = frontmatterViewCard(relPath, { fields: loaded.fields, bodyLineOffset: splitCardContent(content).lineOffset });
      const attachments = await listAttachments(boxRoot, relPath);
      if (attachments.length > 0) {
        viewCard.attachments = attachments;
      }
      cards.push(viewCard);
    } catch (e) {
      // The route omits broken cards silently; we additionally record them so
      // `bbx view check` can report "your dependency selected an invalid card".
      skipped.push({ path: relPath, error: e instanceof Error ? e.message : String(e) });
    }
  }

  const files: ViewFile[] = [];
  for (const relPath of [...filePaths].toSorted()) {
    const meta = await statViewFile(boxRoot, relPath);
    if (meta !== null) files.push(meta);
  }

  // Annotate git working-tree state so views can show unsaved/uncommitted
  // indicators and decide when to offer a commit affordance.
  const gitStatusOf = await buildGitStatusLookup(boxRoot);
  if (gitStatusOf !== null) {
    for (const file of files) annotateGitStatus(file, gitStatusOf);
    for (const card of cards) {
      for (const att of card.attachments ?? []) annotateGitStatus(att, gitStatusOf);
    }
  }

  return { cards, files, skipped };
}

/** Phase-2 card → ViewCard: parsed fields in `frontmatter`, body split out. */
function frontmatterViewCard(relPath: string, { fields, bodyLineOffset }: { fields: Record<string, unknown>; bodyLineOffset: number }): ViewCard {
  const frontmatter: Record<string, unknown> = {};
  let body: string | undefined;
  for (const [key, value] of Object.entries(fields)) {
    if (key === "type") continue;
    if (key === "body") {
      // The body field is always named `body` — enforced by cardSchema().
      if (typeof value === "string") body = value;
      continue;
    }
    frontmatter[key] = value;
  }
  const type = fields["type"];
  const viewCard: ViewCard = {
    path: relPath,
    type: typeof type === "string" ? type : "",
    frontmatter,
    bodyLineOffset,
  };
  if (body !== undefined) viewCard.body = body;
  return viewCard;
}

type GitStatusLookup = (relPath: string) => "dirty" | "untracked" | null;

/**
 * One repo-wide status call mapped to a per-path lookup. Untracked entries
 * from porcelain can be whole directories ("?? new-dir/"), so untracked
 * matching is prefix-aware; dirty (modified/staged) entries are exact.
 */
async function buildGitStatusLookup(boxRoot: string): Promise<GitStatusLookup | null> {
  if (!(await isRepo(boxRoot))) return null;
  const status = await getStatus(boxRoot);
  // getStatus paths are repo-root-relative; a v2 box's repo root is the
  // package root, so they carry a `content/` prefix while `file.path` (the
  // lookup key) is box-relative. Strip the prefix so both frames match —
  // without this, no view file is ever annotated dirty/untracked on a v2 box.
  const prefix = await gitBoxPrefix(boxRoot);
  const strip = (p: string): string => (prefix !== "" && p.startsWith(prefix) ? p.slice(prefix.length) : p);
  const dirty = new Set([...status.modified, ...status.staged].map(strip));
  const untracked = status.untracked.map(strip);
  return (relPath: string) => {
    if (dirty.has(relPath)) return "dirty";
    for (const entry of untracked) {
      if (entry === relPath || (entry.endsWith("/") && relPath.startsWith(entry))) {
        return "untracked";
      }
    }
    return null;
  };
}

function annotateGitStatus(file: ViewFile, lookup: GitStatusLookup): void {
  const status = lookup(file.path);
  if (status !== null) file.gitStatus = status;
}

/** Stat one file into ViewFile metadata; null when it vanished mid-request. */
async function statViewFile(boxRoot: string, relPath: string): Promise<ViewFile | null> {
  try {
    const st = await fs.stat(path.join(boxRoot, relPath));
    if (!st.isFile()) return null;
    return { path: relPath, size: st.size, mtimeMs: st.mtimeMs, etag: fileEtag(st) };
  } catch (_e) {
    return null;
  }
}

/**
 * Deep metadata listing of a card's attach scope (box-relative paths with
 * size/mtime) — so a view can discover e.g. ".../sessions/history.jsonl"
 * next to its card and fetch it via readFile()/fileUrl(). Metadata only:
 * attachments can be huge or binary, so content is never inlined here.
 */
async function listAttachments(boxRoot: string, cardRelPath: string): Promise<ViewFile[]> {
  const scopeRel = attachDirFor(cardRelPath);
  const scopeAbs = path.join(boxRoot, scopeRel);
  const isSourceStore = cardRelPath.endsWith(SOURCE_CARD_SUFFIX);
  const out: ViewFile[] = [];
  async function walk(absDir: string, relPrefix: string): Promise<void> {
    let entries;
    try {
      entries = await fs.readdir(absDir, { withFileTypes: true });
    } catch (_e) {
      return; // no attach scope — the common case
    }
    for (const entry of entries) {
      const rel = relPrefix === "" ? entry.name : `${relPrefix}/${entry.name}`;
      // A source's store can hold thousands of files; a view reads it by path (`readSourceRecords`), never by listing.
      if (isSourceStore && rel === SOURCE_STORE_DIR) continue;
      if (entry.isDirectory()) {
        await walk(path.join(absDir, entry.name), rel);
      } else if (entry.isFile()) {
        const meta = await statViewFile(boxRoot, `${scopeRel}/${rel}`);
        if (meta !== null) out.push(meta);
      }
    }
  }
  await walk(scopeAbs, "");
  return out.toSorted((a, b) => a.path.localeCompare(b.path));
}
