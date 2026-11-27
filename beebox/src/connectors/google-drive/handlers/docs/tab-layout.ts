/**
 * Which file in a gdoc card's attach scope mirrors which Google Docs tab.
 *
 * A tabbed doc syncs as one Markdown file per tab under `tabs/`: a top-level
 * tab at `tabs/<title>.md`, a child tab under its parent's stem,
 * `tabs/<parent>/<title>.md`. The rules (plan:gdoc-tabs, Track 3):
 * - A file stays bound to one tab id for as long as it exists. A push writes
 *   by tab id, so a pending edit reaches its tab even after a rename.
 * - A clean file follows its tab's title: a rename moves it.
 * - A dirty file (an unpushed edit) never moves. If its tab was deleted it is
 *   an orphan: kept, still bound to the deleted id, and its path reserved, so
 *   a new tab with the same title gets `_2` and never inherits the edit.
 * - Duplicate titles at one level get `_2`, `_3` in document order. Names go
 *   through `safeFilename`, which also turns spaces into underscores.
 */

import { safeFilename } from "../../../../lib/safe-filename.js";

export interface TabInfo {
  id: string;
  title: string;
  parentId?: string | undefined;
}

/** What a tab file is bound to, as stored between syncs. */
export interface TabFileRecord {
  tabId: string;
  title: string;
  parentId?: string | undefined;
}

/** Tab files by path relative to the attach scope (`tabs/Menu.md`). */
export type TabFileMap = Record<string, TabFileRecord>;

export interface TabAssignment {
  tab: TabInfo;
  file: string;
  /** The clean file this tab used before, when it moves (rename or reparent). */
  movedFrom?: string;
}

export interface TabPlan {
  /** Every current tab, in document order, with its file. */
  assignments: TabAssignment[];
  /** Dirty files whose tab no longer exists. */
  orphans: Array<{ file: string; record: TabFileRecord }>;
  /** Clean files whose tab no longer exists: delete them. */
  removed: string[];
}

const TABS_DIR = "tabs";

function stem(file: string): string {
  return file.endsWith(".md") ? file.slice(0, -".md".length) : file;
}

/**
 * The collision key of a path. Box filesystems can be case-insensitive
 * (macOS by default), where `Menu.md` and `menu.md` are one file; two tabs
 * must never share one, or an edit would push into both.
 */
function pathKey(file: string): string {
  return file.toLowerCase();
}

/** The first of `<dir>/<name>.md`, `<dir>/<name>_2.md`, … whose key is not in `taken`. */
function freePath(dir: string, opts: { name: string; taken: ReadonlySet<string> }): string {
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? `${dir}/${opts.name}.md` : `${dir}/${opts.name}_${String(n)}.md`;
    if (!opts.taken.has(pathKey(candidate))) return candidate;
  }
}

/** Assign every tab a file. `tabs` is in document order, parents before children. */
export function planTabFiles(input: {
  tabs: TabInfo[];
  previous: TabFileMap;
  dirty: ReadonlySet<string>;
}): TabPlan {
  const { tabs, previous, dirty } = input;
  const currentIds = new Set(tabs.map((tab) => tab.id));
  const previousFileOf = new Map<string, string>();
  for (const [file, record] of Object.entries(previous)) previousFileOf.set(record.tabId, file);

  // Files that keep their path: every dirty file, and every clean file whose
  // tab kept its title and parent. Reserved before any new path is chosen, so
  // a renamed or new tab cannot take one.
  const kept = new Set<string>();
  for (const [file, record] of Object.entries(previous)) {
    if (dirty.has(file)) {
      kept.add(file);
      continue;
    }
    const tab = tabs.find((t) => t.id === record.tabId);
    if (tab !== undefined && tab.title === record.title && tab.parentId === record.parentId) kept.add(file);
  }

  const taken = new Set([...kept].map(pathKey));
  const fileOf = new Map<string, string>();
  const assignments: TabAssignment[] = [];
  for (const tab of tabs) {
    const previousFile = previousFileOf.get(tab.id);
    let file: string;
    if (previousFile !== undefined && kept.has(previousFile)) {
      file = previousFile;
    } else {
      const parentFile = tab.parentId === undefined ? undefined : fileOf.get(tab.parentId);
      const dir = parentFile === undefined ? TABS_DIR : stem(parentFile);
      file = freePath(dir, { name: safeFilename(tab.title, "tab"), taken });
      taken.add(pathKey(file));
    }
    fileOf.set(tab.id, file);
    assignments.push({
      tab,
      file,
      ...(previousFile !== undefined && previousFile !== file && { movedFrom: previousFile }),
    });
  }

  const orphans: TabPlan["orphans"] = [];
  const removed: string[] = [];
  for (const [file, record] of Object.entries(previous)) {
    if (currentIds.has(record.tabId)) continue;
    if (dirty.has(file)) orphans.push({ file, record });
    else removed.push(file);
  }
  return { assignments, orphans, removed };
}

/** The stored map after a plan: current tabs plus orphans. */
export function tabFileMap(plan: TabPlan): TabFileMap {
  const map: TabFileMap = {};
  for (const { tab, file } of plan.assignments) {
    map[file] = { tabId: tab.id, title: tab.title, ...(tab.parentId !== undefined && { parentId: tab.parentId }) };
  }
  for (const { file, record } of plan.orphans) map[file] = record;
  return map;
}
