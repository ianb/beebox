/**
 * bbx source mark <Name> <id> <mark>: the person's state on a record.
 * Appends to `marks.jsonl` beside the store and commits it. See
 * plan:web-data-sources (Track C).
 */

import * as path from "node:path";
import { loadSource, SourceNotFoundError } from "../../../core/sources/declare.js";
import { appendMark } from "../../../core/sources/marks.js";
import { loadStore } from "../../../core/sources/store/core.js";
import { stageAndCommitPaths } from "../../../lib/git/core/operations.js";
import { getBoxTimeISO } from "../../../lib/time.js";
import { SOURCE_MARKS, type SourceMark } from "../../../shared/source-records.js";

const MARK_NAMES: ReadonlySet<string> = new Set(SOURCE_MARKS);

function isMark(value: string): value is SourceMark {
  return MARK_NAMES.has(value);
}

export interface SourceMarkInput {
  name: string;
  id: string;
  mark: string;
  clear: boolean;
}

export async function runSourceMark(boxRoot: string, { name, id, mark, clear }: SourceMarkInput): Promise<number> {
  if (!isMark(mark)) {
    console.error(`Error: a mark is one of ${SOURCE_MARKS.join(", ")} (got "${mark}")`);
    return 2;
  }
  try {
    const source = await loadSource(boxRoot, name);
    const { records } = await loadStore(source.paths.storeDir);
    if (!records.some((record) => record.id === id)) {
      console.error(`Error: source "${name}" holds no record with id "${id}"; bbx source records ${name} lists them`);
      return 1;
    }
    await appendMark(source.paths.marks, { id, mark, at: getBoxTimeISO(boxRoot), ...(clear ? { clear: true as const } : {}) });
    await stageAndCommitPaths(boxRoot, {
      paths: [path.relative(boxRoot, source.paths.marks)],
      message: `Source ${name}: ${clear ? "cleared" : "marked"} ${mark}`,
      trailers: { "Created-By": "bbx source mark" },
    });
    return 0;
  } catch (e) {
    if (!(e instanceof SourceNotFoundError)) throw e;
    console.error(`Error: ${e.message}`);
    return 1;
  }
}
