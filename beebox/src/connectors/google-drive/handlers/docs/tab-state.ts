/**
 * The tab layout's bookkeeping in `FileState.extra`: which file mirrors which
 * tab (`docTabs`), and the Drive `modifiedTime` of the last complete per-tab
 * export (`tabsExportedAt`). A card is in tab layout exactly while `docTabs`
 * has an entry.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { contentHash } from "../../../../lib/content-hash.js";
import { errnoCode } from "../../../../shared/error-guards.js";
import { isRecord } from "../../../../shared/is-record.js";
import type { FileState } from "../../types.js";
import type { TabFileMap } from "./tab-layout.js";

const DOC_TABS = "docTabs";
export const TABS_EXPORTED_AT = "tabsExportedAt";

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
    delete state.extra[TABS_EXPORTED_AT];
  } else {
    state.extra[DOC_TABS] = map;
  }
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
