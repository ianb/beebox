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
import { recordParked } from "./sync-state.js";
import { checkTabExports, tabText } from "./tab-export-check.js";
import { planTabFiles, tabFileMap, type TabPlan } from "./tab-layout.js";
import {
  isDirty,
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
  const { file, doc, state, localDir, boxRoot } = input;
  const flat = flattenTabs(doc.tabs);
  const byId = new Map(flat.map((tab) => [tab.tabProperties.tabId, tab]));
  const previous = readTabFiles(state);
  const singleFile = `${input.cardBasename}.md`;
  const dirty = new Set<string>();
  for (const relPath of [...Object.keys(previous), singleFile]) {
    if (await isDirty({ state, localDir, relPath })) dirty.add(relPath);
  }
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

  const written: string[] = [];
  const skipped: string[] = [];
  const remote = { modifiedTime: file.modifiedTime, revisionId: doc.revisionId ?? null };
  for (const { tab, file: rel } of plan.assignments) {
    // Checked again here, not only before the exports: an edit made while
    // the paced exports ran must not be overwritten.
    if (dirty.has(rel) || (await isDirty({ state, localDir, relPath: rel }))) {
      dirty.add(rel);
      skipped.push(rel);
      continue;
    }
    const markdown = exported.exports.get(tab.id) ?? "";
    const abs = path.join(localDir, rel);
    const existing = await readOptional(abs);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    if (state.contentHashes[rel] === undefined && existing !== null && existing !== markdown) {
      // Unknown provenance: keep it, park the export, and treat the file as
      // an edit made against this export.
      written.push(await parkBeside({ localDir, boxRoot, relPath: rel, markdown }));
      recordParked(state, remote);
      dirty.add(rel);
    } else if (existing !== markdown) {
      await fs.writeFile(abs, markdown);
      written.push(path.relative(boxRoot, abs));
    }
    state.contentHashes[rel] = contentHash(markdown);
  }

  // Old paths to delete: moved-from files, removed tabs' files, and the
  // single-file copy the tab files replace. Never a path another tab now
  // uses (two tabs swapping titles), never one holding an edit.
  const destinations = new Set(plan.assignments.map((a) => a.file));
  const obsolete = [
    ...plan.assignments.flatMap((a) => (a.movedFrom === undefined ? [] : [a.movedFrom])),
    ...plan.removed,
    ...(state.contentHashes[singleFile] === undefined ? [] : [singleFile]),
  ];
  for (const rel of obsolete) {
    if (destinations.has(rel) || dirty.has(rel) || (await isDirty({ state, localDir, relPath: rel }))) continue;
    if (await removeClean({ state, localDir, relPath: rel })) written.push(path.relative(boxRoot, path.join(localDir, rel)));
  }

  writeTabFiles(state, tabFileMap(plan));
  writeStaleTabFiles(state, skipped);
  state.extra[TABS_EXPORTED_REVISION] = exportKey;
  return { written, changed: written.length > 0, tabs, problem: null, dirty: dirty.size > 0 };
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
