/**
 * The tab layout's bookkeeping in `FileState.extra`: which file mirrors which
 * tab (`docTabs`), and the Docs revision of the last complete per-tab export
 * (`tabsExportedRevision`; for a read-only share, which has no revision, the
 * Drive `modifiedTime`), and the files that export skipped because they held
 * an edit (`staleTabFiles`). A card is in tab layout exactly while `docTabs`
 * has an entry.
 *
 * Tab layout tracks change by Docs revision, never by Drive's `modifiedTime`:
 * after a Docs API write, Drive's `modifiedTime` lags by about two seconds
 * (measured 2026-11-27), so a read right after a push sees the old time and
 * a later one a new time nobody else caused.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { contentHash } from "../../../../lib/content-hash.js";
import { errnoCode } from "../../../../shared/error-guards.js";
import { isRecord } from "../../../../shared/is-record.js";
import type { FileState } from "../../types.js";
import type { TabFileMap } from "./tab-layout.js";

const DOC_TABS = "docTabs";
const STALE_TAB_FILES = "staleTabFiles";
export const TABS_EXPORTED_REVISION = "tabsExportedRevision";

/** The stored tab files; `{}` for a single-layout card. */
export function readTabFiles(state: FileState): TabFileMap {
  const raw = state.extra[DOC_TABS];
  const map: TabFileMap = {};
  if (!isRecord(raw)) return map;
  for (const [file, value] of Object.entries(raw)) {
    if (!isRecord(value) || typeof value["tabId"] !== "string" || typeof value["title"] !== "string") continue;
    const parentId = value["parentId"];
    map[file] = { tabId: value["tabId"], title: value["title"], ...(typeof parentId === "string" && { parentId }) };
  }
  return map;
}

export function writeTabFiles(state: FileState, map: TabFileMap): void {
  if (Object.keys(map).length === 0) {
    delete state.extra[DOC_TABS];
    delete state.extra[TABS_EXPORTED_REVISION];
    delete state.extra[STALE_TAB_FILES];
  } else {
    state.extra[DOC_TABS] = map;
  }
}

/** Tab files the last export skipped because they held an edit. */
export function readStaleTabFiles(state: FileState): string[] {
  const raw = state.extra[STALE_TAB_FILES];
  return Array.isArray(raw) ? raw.filter((file): file is string => typeof file === "string") : [];
}

export function writeStaleTabFiles(state: FileState, files: string[]): void {
  if (files.length === 0) delete state.extra[STALE_TAB_FILES];
  else state.extra[STALE_TAB_FILES] = files;
}

/** Whether a connector file holds an unpushed edit: present, and not what was last synced. */
export async function isDirty(opts: { state: FileState; localDir: string; relPath: string }): Promise<boolean> {
  const stored = opts.state.contentHashes[opts.relPath];
  if (stored === undefined) return false;
  try {
    return contentHash(await fs.readFile(path.join(opts.localDir, opts.relPath), "utf-8")) !== stored;
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return false;
    throw e;
  }
}
