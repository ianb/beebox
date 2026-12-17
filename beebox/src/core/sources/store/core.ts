/**
 * A source's store on disk: the directory `<Name>.attach/data/` beside the
 * source card. It holds its own `.gitignore`, so it stays out of git wherever
 * the attach folder moves. `records.jsonl` is replaced whole; the change log
 * and run log are appended. See plan:web-data-sources (Track A).
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import type { z } from "zod";
import { writeFileAtomic } from "../../../lib/atomic-write.js";
import { errnoCode } from "../../../shared/error-guards.js";
import {
  ChangeSchema,
  emptyState,
  RunEntrySchema,
  StoredRecordSchema,
  StoreMetaSchema,
  type Change,
  type ChangeKind,
  type RunEntry,
  type StoreState,
} from "../state.js";

export const STORE_FILES = {
  records: "records.jsonl",
  changes: "changes.jsonl",
  runs: "runs.jsonl",
  state: "state.json",
  files: "files",
  ignore: ".gitignore",
} as const;

export class StoreCorruptError extends Error {
  constructor(file: string, detail: string) {
    super(`source store file ${file} is not readable: ${detail}`);
    this.name = "StoreCorruptError";
  }
}

async function readIfPresent(file: string): Promise<string | null> {
  try {
    return await fs.readFile(file, "utf8");
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return null;
    throw e;
  }
}

function parseJson(file: string, text: string): unknown {
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new StoreCorruptError(file, String(e));
  }
}

/** Read a JSONL file through a schema. A missing file is no lines. */
export async function readJsonl<T>(file: string, schema: z.ZodType<T>): Promise<T[]> {
  const text = await readIfPresent(file);
  if (text === null) return [];
  const out: T[] = [];
  for (const [i, line] of text.split("\n").entries()) {
    if (line.trim() === "") continue;
    const parsed = schema.safeParse(parseJson(file, line));
    if (!parsed.success) throw new StoreCorruptError(file, `line ${i + 1}: ${parsed.error.message}`);
    out.push(parsed.data);
  }
  return out;
}

export function toJsonl(lines: readonly unknown[]): string {
  return lines.map((line) => `${JSON.stringify(line)}\n`).join("");
}

/** Create the store directory with its ignore file, before anything else is written into it. */
export async function ensureStoreDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  const ignore = path.join(dir, STORE_FILES.ignore);
  if ((await readIfPresent(ignore)) === null) await fs.writeFile(ignore, "*\n");
}

export async function loadStore(dir: string): Promise<StoreState> {
  const stateFile = path.join(dir, STORE_FILES.state);
  const text = await readIfPresent(stateFile);
  // The state file is written last, so after a crash the log can be ahead of it (or exist without it): never reuse a sequence number.
  const logged = (await readJsonl(path.join(dir, STORE_FILES.changes), ChangeSchema)).at(-1)?.seq ?? 0;
  if (text === null) {
    const empty = emptyState();
    return { meta: { ...empty.meta, nextSeq: logged + 1 }, records: [] };
  }
  const meta = StoreMetaSchema.safeParse(parseJson(stateFile, text));
  if (!meta.success) throw new StoreCorruptError(stateFile, meta.error.message);
  const records = await readJsonl(path.join(dir, STORE_FILES.records), StoredRecordSchema);
  return { meta: { ...meta.data, nextSeq: Math.max(meta.data.nextSeq, logged + 1) }, records };
}

export interface StoreWrite {
  state: StoreState;
  changes: Change[];
  runEntry: RunEntry;
}

/**
 * Write one run's outcome: records, then the change log and run log, then the
 * state file last. The state file holds the next sequence number, and a watch
 * reads it before the log, so a watch that sees "the log ends at N" finds
 * every change up to N already appended. A crash between the records and the
 * log loses that run's changes and keeps the records right; it is accepted
 * (plan:web-data-sources, Failure modes).
 */
export async function saveStore(dir: string, { state, changes, runEntry }: StoreWrite): Promise<void> {
  await ensureStoreDir(dir);
  await writeFileAtomic(path.join(dir, STORE_FILES.records), { content: toJsonl(state.records) });
  if (changes.length > 0) await fs.appendFile(path.join(dir, STORE_FILES.changes), toJsonl(changes));
  await fs.appendFile(path.join(dir, STORE_FILES.runs), toJsonl([runEntry]));
  await writeFileAtomic(path.join(dir, STORE_FILES.state), { content: `${JSON.stringify(state.meta, null, 2)}\n` });
}

/** Record a run that did not reach the recipe (for example, waiting for a login). */
export async function appendRunEntry(dir: string, runEntry: RunEntry): Promise<void> {
  await ensureStoreDir(dir);
  await fs.appendFile(path.join(dir, STORE_FILES.runs), toJsonl([runEntry]));
}

export interface ChangesRead {
  changes: Change[];
  /** The oldest sequence number still in the log; null when the log is empty. */
  oldestSeq: number | null;
}

/** Changes with `seq` greater than `after`, optionally of the named kinds only. */
export async function readChanges(dir: string, opts: { after?: number; kinds?: readonly ChangeKind[] }): Promise<ChangesRead> {
  const all = await readJsonl(path.join(dir, STORE_FILES.changes), ChangeSchema);
  const after = opts.after ?? 0;
  const { kinds } = opts;
  const changes = all.filter((c) => c.seq > after && (kinds === undefined || kinds.length === 0 || kinds.includes(c.kind)));
  return { changes, oldestSeq: all[0]?.seq ?? null };
}

/** The run log, oldest first. */
export async function readRuns(dir: string): Promise<RunEntry[]> {
  return readJsonl(path.join(dir, STORE_FILES.runs), RunEntrySchema);
}

/**
 * Start the store again: move its records and logs into `archive-<date>/`
 * and leave an empty state that keeps the next sequence number, so a watch's
 * position is never ahead of the new log. The next successful run is a
 * baseline. Returns the archive directory.
 */
export async function archiveStore(dir: string, now: string): Promise<string> {
  const { meta } = await loadStore(dir);
  const day = now.slice(0, 10);
  let archive = path.join(dir, `archive-${day}`);
  for (let n = 2; (await readdirIfPresent(archive)) !== null; n += 1) archive = path.join(dir, `archive-${day}-${n}`);
  await fs.mkdir(archive, { recursive: true });
  for (const file of [STORE_FILES.records, STORE_FILES.changes, STORE_FILES.runs, STORE_FILES.state]) {
    try {
      await fs.rename(path.join(dir, file), path.join(archive, file));
    } catch (e) {
      if (errnoCode(e) !== "ENOENT") throw e;
    }
  }
  const fresh = emptyState();
  await writeFileAtomic(path.join(dir, STORE_FILES.state), { content: `${JSON.stringify({ ...fresh.meta, nextSeq: meta.nextSeq, storeId: meta.storeId }, null, 2)}\n` });
  return archive;
}

async function readdirIfPresent(dir: string): Promise<string[] | null> {
  try {
    return await fs.readdir(dir);
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return null;
    throw e;
  }
}
