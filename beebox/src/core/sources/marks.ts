/**
 * Marks: the person's state on a record (`seen`, `dismissed`, `starred`).
 * They live in `<Name>.attach/marks.jsonl`, in git, beside the store and not
 * in it: a mark is something the person did, so it has history and survives
 * a rebuilt store. A run never writes a mark. See plan:web-data-sources
 * (Ontology, "Mark").
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { z } from "zod";
import { errnoCode } from "../../shared/error-guards.js";
import { SOURCE_MARKS, type SourceMark } from "../../shared/source-records.js";

const MarkLineSchema = z.object({
  id: z.string(),
  mark: z.enum(SOURCE_MARKS),
  at: z.string(),
  /** The line removes the mark. */
  clear: z.literal(true).optional(),
});
export type MarkLine = z.infer<typeof MarkLineSchema>;

/** Parse `marks.jsonl` text and fold it: the marks each record id has now. A line that does not parse is skipped. */
function foldMarks(text: string): Map<string, SourceMark[]> {
  const sets = new Map<string, Set<SourceMark>>();
  for (const raw of text.split("\n")) {
    if (raw.trim() === "") continue;
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch (_e) {
      // A hand-edited or merge-damaged line: the other lines still count.
      continue;
    }
    const line = MarkLineSchema.safeParse(json);
    if (!line.success) continue;
    const set = sets.get(line.data.id) ?? new Set<SourceMark>();
    if (line.data.clear === true) set.delete(line.data.mark);
    else set.add(line.data.mark);
    sets.set(line.data.id, set);
  }
  const out = new Map<string, SourceMark[]>();
  for (const [id, set] of sets) if (set.size > 0) out.set(id, SOURCE_MARKS.filter((mark) => set.has(mark)));
  return out;
}

export async function readMarks(marksFile: string): Promise<Map<string, SourceMark[]>> {
  try {
    return foldMarks(await fs.readFile(marksFile, "utf8"));
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return new Map();
    throw e;
  }
}

export async function appendMark(marksFile: string, line: MarkLine): Promise<void> {
  await fs.mkdir(path.dirname(marksFile), { recursive: true });
  await fs.appendFile(marksFile, `${JSON.stringify(line)}\n`);
}
