/**
 * Pull of a tabbed Google Doc: one Markdown file per tab under `tabs/`.
 *
 * Exports run only when the Docs revision moved past the last complete
 * export, or a file is missing or moving: the per-tab export endpoint is rate
 * limited. All tabs are exported and checked before anything is written, so a
 * failed or untrustworthy export leaves the previous files and baseline as
 * they were, and the card says why (plan:gdoc-tabs, Track 3).
 *
 * Writing follows the single-file rule: a file with an unpushed edit is never
 * overwritten. A file at a tab's path that the connector has no record of
 * (bookkeeping lost, or written by someone else) is not overwritten either;
 * the export is parked beside it as `.remote.md`, the usual merge flow.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { contentHash } from "../../../../lib/content-hash.js";
import { errorMessage, errnoCode } from "../../../../shared/error-guards.js";
import type { DocumentStructure, DocumentTab, DriveFile, GoogleDriveService } from "../../../../services/google-drive/core.js";
import type { FileState } from "../../types.js";
import { flattenTabs, lossyToTemplateItems, tallyTab } from "./lossy.js";
import { recordParked, type RemoteState } from "./sync-state.js";
import { checkTabExports, tabText } from "./tab-export-check.js";
import { planTabFiles, tabFileMap, type TabPlan } from "./tab-layout.js";
import {
  forgetParkedTabFiles,
  isDirty,
  readParkedTabFiles,
  readStaleTabFiles,
  readTabFiles,
  TABS_EXPORTED_REVISION,
  writeStaleTabFiles,
  writeTabFiles,
} from "./tab-state.js";
import type { GdocTabEntry } from "../../../../schemas/gdoc.js";

export interface TabPullInput {
  file: DriveFile;
  doc: DocumentStructure;
  service: GoogleDriveService;
  state: FileState;
  boxRoot: string;
  localDir: string;
  cardBasename: string;
}

export interface TabPullResult {
  written: string[];
  changed: boolean;
  /** The card's `tabs:` entries. */
  tabs: GdocTabEntry[];
  /** Why the tabs could not be read; the baseline must not move. */
  problem: string | null;
  /** Some content file still holds an unpushed edit. */
  dirty: boolean;
}

async function readOptional(filePath: string): Promise<string | null> {
  try {
    return await fs.readFile(filePath, "utf-8");
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return null;
    throw e;
  }
}

function cardTabs(plan: TabPlan, byId: Map<string, DocumentTab>): GdocTabEntry[] {
  return plan.assignments.map(({ tab, file }) => {
    const source = byId.get(tab.id);
    const lossy = source === undefined ? [] : lossyToTemplateItems(tallyTab(source));
    return {
      id: tab.id,
      title: tab.title,
      ref: `attach/${file}`,
      ...(tab.parentId !== undefined && { parent: tab.parentId }),
      ...(lossy.length > 0 && { lossy }),
    };
  });
}

/** Export every assigned tab; null and a reason when any export fails or does not check out. */
async function exportAll(
  input: TabPullInput,
  opts: { plan: TabPlan; byId: Map<string, DocumentTab> },
): Promise<{ exports: Map<string, string> } | { problem: string }> {
  const exports = new Map<string, string>();
  try {
    for (const { tab } of opts.plan.assignments) {
      exports.set(tab.id, await input.service.exportDocTab(input.file.id, tab.id));
    }
  } catch (e) {
    return { problem: errorMessage(e) };
  }
  const check = checkTabExports(opts.plan.assignments.map(({ tab }) => {
    const source = opts.byId.get(tab.id);
    return { title: tab.title, text: source === undefined ? "" : tabText(source), markdown: exports.get(tab.id) ?? "" };
  }));
  return check.ok ? { exports } : { problem: check.reason };
}

export async function pullTabLayout(input: TabPullInput): Promise<TabPullResult> {
  const { file, doc, state, localDir } = input;
  const flat = flattenTabs(doc.tabs);
  const byId = new Map(flat.map((tab) => [tab.tabProperties.tabId, tab]));
  const previous = readTabFiles(state);
  const singleFile = `${input.cardBasename}.md`;
  const dirty = new Set<string>();
  for (const relPath of [...Object.keys(previous), singleFile]) {
    if (await isDirty({ state, localDir, relPath })) dirty.add(relPath);
  }
  // A file a copy was parked for that is clean again was reverted, not
  // merged: it no longer has a merge to push.
  forgetParkedTabFiles(state, [...readParkedTabFiles(state)].filter((rel) => !dirty.has(rel)));
  const plan = planTabFiles({
    tabs: flat.map((tab) => ({ id: tab.tabProperties.tabId, title: tab.tabProperties.title, parentId: tab.tabProperties.parentTabId })),
    previous,
    dirty,
  });
  const tabs = cardTabs(plan, byId);

  const missing = await Promise.all(
    plan.assignments.map(async ({ file: rel }) => !dirty.has(rel) && (await readOptional(path.join(localDir, rel))) === null),
  );
  // A read-only share carries no Docs revision; Drive's modifiedTime is then
  // the only change signal there is.
  const exportKey = doc.revisionId ?? `modified:${file.modifiedTime}`;
  // Files an earlier export skipped because they held an edit: once clean
  // (pushed, or reverted), they need the export they missed.
  const stale = readStaleTabFiles(state);
  const needExport =
    exportKey !== state.extra[TABS_EXPORTED_REVISION] ||
    missing.some(Boolean) ||
    plan.removed.length > 0 ||
    stale.some((rel) => !dirty.has(rel)) ||
    plan.assignments.some((a) => a.movedFrom !== undefined || state.contentHashes[a.file] === undefined);
  if (!needExport) return { written: [], changed: false, tabs, problem: null, dirty: dirty.size > 0 };

  const exported = await exportAll(input, { plan, byId });
  if ("problem" in exported) {
    return {
      written: [],
      changed: false,
      tabs,
      problem: `Could not read every tab of this Google Doc (${exported.problem}); retrying on the next sync.`,
      dirty: dirty.size > 0,
    };
  }

  const remote = { modifiedTime: file.modifiedTime, revisionId: doc.revisionId ?? null };
  const applied = await applyExports({ input, plan, exports: exported.exports, dirty, remote });
  const written = [...applied.written, ...(await removeObsolete({ input, plan, dirty, singleFile }))];

  writeTabFiles(state, tabFileMap(plan));
  writeStaleTabFiles(state, applied.skipped);
  state.extra[TABS_EXPORTED_REVISION] = exportKey;
  return { written, changed: written.length > 0, tabs, problem: null, dirty: dirty.size > 0 };
}


/** Write each clean tab's export; skip (and report) the ones holding an edit. `dirty` gains them. */
async function applyExports(opts: {
  input: TabPullInput;
  plan: TabPlan;
  exports: Map<string, string>;
  dirty: Set<string>;
  remote: RemoteState;
}): Promise<{ written: string[]; skipped: string[] }> {
  const { input, plan, dirty, remote } = opts;
  const { state, localDir, boxRoot } = input;
  const written: string[] = [];
  const skipped: string[] = [];
  for (const { tab, file: rel } of plan.assignments) {
    const markdown = opts.exports.get(tab.id) ?? "";
    const abs = path.join(localDir, rel);
    // Read once, after the exports, and decide on these bytes: an edit made
    // while the paced exports ran must not be overwritten.
    const existing = await readOptional(abs);
    const stored = state.contentHashes[rel];
    if (dirty.has(rel) || (stored !== undefined && existing !== null && contentHash(existing) !== stored)) {
      dirty.add(rel);
      skipped.push(rel);
      continue;
    }
    await fs.mkdir(path.dirname(abs), { recursive: true });
    if (stored === undefined && existing !== null && existing !== markdown) {
      // Unknown provenance: keep it, park the export, and treat the file as
      // an edit made against this export.
      written.push(await parkBeside({ localDir, boxRoot, relPath: rel, markdown }));
      recordParked(state, remote);
      dirty.add(rel);
    } else if (existing !== markdown) {
      await fs.writeFile(abs, markdown);
      written.push(path.relative(boxRoot, abs));
    }
    // Only after the write: a failed write must not leave a hash claiming it.
    state.contentHashes[rel] = contentHash(markdown);
    forgetParkedTabFiles(state, [rel]);
  }

  return { written, skipped };
}

/** Delete the files the plan leaves behind; their box-relative paths. */
async function removeObsolete(opts: {
  input: TabPullInput;
  plan: TabPlan;
  dirty: ReadonlySet<string>;
  singleFile: string;
}): Promise<string[]> {
  const { input, plan, dirty, singleFile } = opts;
  const { state, localDir, boxRoot } = input;
  const written: string[] = [];
  // Old paths to delete: moved-from files, removed tabs' files, and the
  // single-file copy the tab files replace. Never a path another tab now
  // uses (two tabs swapping titles), never one holding an edit.
  const destinations = plan.assignments.map((a) => a.file);
  const obsolete = [
    ...plan.assignments.flatMap((a) => (a.movedFrom === undefined ? [] : [a.movedFrom])),
    ...plan.removed,
    ...(state.contentHashes[singleFile] === undefined ? [] : [singleFile]),
  ];
  for (const rel of obsolete) {
    if (await isDestination({ localDir, relPath: rel, destinations })) {
      // The same file under the new spelling: only its old hash key goes.
      if (!destinations.includes(rel)) delete state.contentHashes[rel];
      continue;
    }
    if (dirty.has(rel) || (await isDirty({ state, localDir, relPath: rel }))) continue;
    if (await removeClean({ state, localDir, relPath: rel })) written.push(path.relative(boxRoot, path.join(localDir, rel)));
  }

  return written;
}

/**
 * Whether an old path is one of the files the plan just wrote. Compared as
 * files, not strings: on a case-insensitive filesystem (macOS) a case-only
 * rename's old and new paths are one file and must not be deleted; on a
 * case-sensitive one (Linux) they are two, and the old one goes.
 */
async function isDestination(opts: { localDir: string; relPath: string; destinations: string[] }): Promise<boolean> {
  if (opts.destinations.includes(opts.relPath)) return true;
  const sameName = opts.destinations.filter((d) => d.toLowerCase() === opts.relPath.toLowerCase());
  if (sameName.length === 0) return false;
  let old: { ino: number; dev: number };
  try {
    old = await fs.stat(path.join(opts.localDir, opts.relPath));
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return false;
    throw e;
  }
  for (const destination of sameName) {
    const written = await fs.stat(path.join(opts.localDir, destination));
    if (written.ino === old.ino && written.dev === old.dev) return true;
  }
  return false;
}

/** Write `markdown` as the `.remote.md` beside a connector file; its box-relative path. */
export async function parkBeside(opts: { localDir: string; boxRoot: string; relPath: string; markdown: string }): Promise<string> {
  const parked = path.join(opts.localDir, `${opts.relPath.slice(0, -".md".length)}.remote.md`);
  await fs.writeFile(parked, opts.markdown);
  return path.relative(opts.boxRoot, parked);
}

/** Delete a clean connector file and forget its hash; whether a file was there. */
export async function removeClean(opts: { state: FileState; localDir: string; relPath: string }): Promise<boolean> {
  delete opts.state.contentHashes[opts.relPath];
  try {
    await fs.unlink(path.join(opts.localDir, opts.relPath));
    return true;
  } catch (e) {
    if (errnoCode(e) !== "ENOENT") throw e;
    return false;
  }
}
