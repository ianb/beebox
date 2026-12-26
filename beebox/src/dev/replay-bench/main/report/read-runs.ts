/** Reads the bench's run files: one `RunRecord` per line, checked before anything is counted. */

import { readdir, readFile, stat } from "node:fs/promises";
import { basename, join, resolve } from "node:path";
import { z } from "zod";
import { JOB_TYPES, type RunRecord } from "../../types.js";

const count = z.number().int().nonnegative();
const milliseconds = z.number().nonnegative().nullable();

const runSchema: z.ZodType<RunRecord> = z.object({
  runId: z.string().min(1),
  startedAt: z.iso.datetime({ offset: true }),
  caseId: z.string().min(1),
  caseTitle: z.string(),
  jobType: z.enum(JOB_TYPES),
  origin: z.enum(["synthetic", "recorded"]),
  armId: z.string().min(1),
  engine: z.enum(["claude", "codex", "pi"]),
  model: z.string().min(1),
  timed: z.boolean(),
  silenceExpected: z.boolean(),
  history: z.array(z.object({ from: z.enum(["person", "box"]), text: z.string() })),
  loadAverage: z.number().nonnegative(),
  turns: z.array(
    z.object({
      message: z.string(),
      reply: z.string(),
      modelCalls: count.nullable(),
      tools: z.array(z.string()),
      firstVisibleMs: milliseconds,
      answerMs: milliseconds,
      settledMs: milliseconds,
    }),
  ),
  tokens: z.object({ input: count, output: count, cacheWrite5m: count, cacheWrite1h: count, cacheRead: count }),
  costUsd: z.number().nonnegative().nullable(),
  diff: z.string(),
  checks: z.array(z.object({ name: z.string(), pass: z.boolean(), critical: z.boolean(), detail: z.string() })),
  error: z.string().nullable(),
});

class InvalidRunLineError extends Error {
  constructor(where: string, cause: unknown) {
    super(`${where}: not a valid run record`, { cause });
    this.name = "InvalidRunLineError";
  }
}

class NoRunsFoundError extends Error {
  constructor(paths: string[]) {
    super(`No runs found in: ${paths.join(", ")}`);
    this.name = "NoRunsFoundError";
  }
}

class DuplicateRunError extends Error {
  constructor(runId: string) {
    super(`Run ${runId} appears more than once; it would be counted twice`);
    this.name = "DuplicateRunError";
  }
}

async function runFilesIn(path: string): Promise<string[]> {
  if (!(await stat(path)).isDirectory()) return [path];
  const names = await readdir(path, { recursive: true });
  return names.filter((name) => name.endsWith(".jsonl") && basename(name) !== "judgments.jsonl").toSorted().map((name) => join(path, name));
}

/** One line of a run file. `where` names the file and line in the error. */
export function parseRunLine(line: string, where: string): RunRecord {
  try {
    return runSchema.parse(JSON.parse(line));
  } catch (e) {
    throw new InvalidRunLineError(where, e);
  }
}

/** Every run in the given files, and in the `.jsonl` files (the judge's own excepted) under the given directories. */
export async function readRuns(paths: string[]): Promise<RunRecord[]> {
  const files = new Set<string>();
  for (const path of paths) {
    for (const file of await runFilesIn(resolve(path))) files.add(file);
  }
  const runs = new Map<string, RunRecord>();
  for (const file of files) {
    const lines = (await readFile(file, "utf8")).split("\n");
    for (const [index, line] of lines.entries()) {
      if (line.trim() === "") continue;
      const run = parseRunLine(line, `${file}:${index + 1}`);
      if (runs.has(run.runId)) throw new DuplicateRunError(run.runId);
      runs.set(run.runId, run);
    }
  }
  if (runs.size === 0) throw new NoRunsFoundError(paths);
  return [...runs.values()];
}
