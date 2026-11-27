/**
 * The content half of a gdoc pull: which layout the card is in, and pulling
 * it. A doc the Docs API reports with more than one tab is in tab layout; one
 * with a single tab is in single layout. When the Docs API cannot be read the
 * card keeps the layout it had, and a tab-layout card is left untouched: no
 * tab can be exported without the tab tree.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { errnoCode } from "../../../../shared/error-guards.js";
import type { DocumentStructure, DriveFile, GoogleDriveService } from "../../../../services/google-drive/core.js";
import type { GdocTabEntry } from "../../../../schemas/gdoc.js";
import { preserveAgentFields } from "../../../../preserve-agent-fields.js";
import type { FileState } from "../../types.js";
import { countTabs } from "./lossy.js";
import { pullSingleLayout } from "./single-pull.js";
import { pullTabLayout, removeClean } from "./tab-pull.js";
import { isDirty, readTabFiles, writeTabFiles } from "./tab-state.js";
import type { TabFileMap } from "./tab-layout.js";

export interface ContentPull {
  written: string[];
  changed: boolean;
  layout: { contentFile: string } | { tabs: GdocTabEntry[] };
  /** Some content file still holds an unpushed edit. */
  dirty: boolean;
  /** Why the content could not be read; shown on the card. */
  problem: string | null;
  /** False when nothing was read, so the remote baseline must stay where it is. */
  baselineMayMove: boolean;
}

/** The card's tab entries from the stored map, when the tab tree is unavailable. */
function storedTabEntries(map: TabFileMap): GdocTabEntry[] {
  return Object.entries(map).map(([file, record]) => ({
    id: record.tabId,
    title: record.title,
    ref: `attach/${file}`,
    ...(record.parentId !== undefined && { parent: record.parentId }),
  }));
}

/**
 * Leaving tab layout: delete the clean tab files. Dirty ones stay, still
 * bound to their tabs, so the push refuses them by name.
 */
async function dropCleanTabFiles(opts: {
  state: FileState;
  localDir: string;
  boxRoot: string;
}): Promise<{ removed: string[]; keptDirty: boolean }> {
  const kept: TabFileMap = {};
  const removed: string[] = [];
  for (const [file, record] of Object.entries(readTabFiles(opts.state))) {
    if (await isDirty({ state: opts.state, localDir: opts.localDir, relPath: file })) kept[file] = record;
    else if (await removeClean({ state: opts.state, localDir: opts.localDir, relPath: file })) {
      removed.push(path.relative(opts.boxRoot, path.join(opts.localDir, file)));
    }
  }
  writeTabFiles(opts.state, kept);
  return { removed, keptDirty: Object.keys(kept).length > 0 };
}

export async function pullContent(input: {
  file: DriveFile;
  doc: DocumentStructure | null;
  service: GoogleDriveService;
  state: FileState;
  boxRoot: string;
  localDir: string;
  cardBasename: string;
}): Promise<ContentPull> {
  const { doc, state, localDir } = input;
  const stored = readTabFiles(state);
  const inTabLayout = Object.keys(stored).length > 0;
  if (doc === null && inTabLayout) {
    return { written: [], changed: false, layout: { tabs: storedTabEntries(stored) }, dirty: false, problem: null, baselineMayMove: false };
  }
  if (doc !== null && countTabs(doc) > 1) {
    const result = await pullTabLayout({ ...input, doc });
    return {
      written: result.written,
      changed: result.changed,
      layout: { tabs: result.tabs },
      dirty: result.dirty,
      problem: result.problem,
      baselineMayMove: result.problem === null,
    };
  }
  // The single file first: if its export fails, the tab files and their
  // mappings are still there for the retry.
  const single = await pullSingleLayout({
    ...input,
    remote: { modifiedTime: input.file.modifiedTime, revisionId: doc?.revisionId ?? null },
  });
  const dropped = inTabLayout
    ? await dropCleanTabFiles({ state, localDir, boxRoot: input.boxRoot })
    : { removed: [], keptDirty: false };
  const written = [...single.written, ...dropped.removed];
  return {
    written,
    changed: written.length > 0,
    layout: { contentFile: `${input.cardBasename}.md` },
    // A kept tab file with an edit is still pending: the baseline must hold.
    dirty: single.dirty || dropped.keptDirty,
    problem: null,
    baselineMayMove: true,
  };
}

/** Whether a `.remote.md` from a refused push sits anywhere in the attach scope. */
export async function hasParkedCopy(localDir: string): Promise<boolean> {
  let entries: string[];
  try {
    entries = await fs.readdir(localDir, { recursive: true });
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return false;
    throw e;
  }
  return entries.some((entry) => entry.endsWith(".remote.md"));
}

/** Write the card if it changed; agent-owned fields carry over. Whether it was written. */
export async function writeCard(cardPath: string, cardContent: string): Promise<boolean> {
  let existingCard = "";
  try {
    existingCard = await fs.readFile(cardPath, "utf-8");
  } catch (e) {
    // New card — no existing file to diff against.
    if (errnoCode(e) !== "ENOENT") throw e;
  }
  // Re-inject agent-owned fields (contains) before the comparison, so a card
  // that only differs by preserved fields counts as unchanged.
  const preserved = await preserveAgentFields(cardContent, { existingPath: cardPath });
  if (preserved === existingCard) return false;
  await fs.mkdir(path.dirname(cardPath), { recursive: true });
  await fs.writeFile(cardPath, preserved);
  return true;
}
