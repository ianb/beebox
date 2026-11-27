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
import { isDirty, readTabFiles, TABS_EXPORTED_REVISION, writeTabFiles } from "./tab-state.js";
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
  const needExport =
    doc.revisionId !== state.extra[TABS_EXPORTED_REVISION] ||
    missing.some(Boolean) ||
    plan.removed.length > 0 ||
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
  let removedAny = false;
  const remote = { modifiedTime: file.modifiedTime, revisionId: doc.revisionId };
  for (const { tab, file: rel, movedFrom } of plan.assignments) {
    if (dirty.has(rel)) continue;
    const markdown = exported.exports.get(tab.id) ?? "";
    const abs = path.join(localDir, rel);
    const existing = await readOptional(abs);
    await fs.mkdir(path.dirname(abs), { recursive: true });
    if (state.contentHashes[rel] === undefined && existing !== null && existing !== markdown) {
      // Unknown provenance: keep it, park the export, and treat the file as
      // an edit made against this export.
      const parked = path.join(localDir, `${rel.slice(0, -".md".length)}.remote.md`);
      await fs.writeFile(parked, markdown);
      recordParked(state, remote);
      dirty.add(rel);
      written.push(path.relative(boxRoot, parked));
    } else if (existing !== markdown) {
      await fs.writeFile(abs, markdown);
      written.push(path.relative(boxRoot, abs));
    }
    state.contentHashes[rel] = contentHash(markdown);
    if (movedFrom !== undefined) removedAny = (await removeClean({ state, localDir, relPath: movedFrom })) || removedAny;
  }
  for (const rel of plan.removed) removedAny = (await removeClean({ state, localDir, relPath: rel })) || removedAny;
  // The old single-file copy is replaced by the tab files unless it holds an edit.
  if (!dirty.has(singleFile) && state.contentHashes[singleFile] !== undefined) {
    removedAny = (await removeClean({ state, localDir, relPath: singleFile })) || removedAny;
  }

  writeTabFiles(state, tabFileMap(plan));
  state.extra[TABS_EXPORTED_REVISION] = doc.revisionId;
  return { written, changed: written.length > 0 || removedAny, tabs, problem: null, dirty: dirty.size > 0 };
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
