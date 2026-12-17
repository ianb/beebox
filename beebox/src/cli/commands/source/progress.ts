/**
 * Reading and writing this schedule run's progress (`core/sources/progress.ts`)
 * through the carry the scheduler hands over. Commands of one `runs:` line
 * see the same `BBX_CARRY_IN` and write the same `BBX_CARRY_OUT`, so a write
 * starts from what an earlier command of this run left there and replaces
 * only its own entry. See plan:source-runs-and-readers (Track A).
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { readCardFrontmatter } from "../../../core/card-io.js";
import { CARRY_MAX_BYTES, MEMORY_ENV } from "../../../core/schedule/memory.js";
import { parseCarry, sourceCommands, withWatch, type ParsedCarry, type Progress, type SourceCommand } from "../../../core/sources/progress.js";
import { BOX_DIRS } from "../../../lib/paths/core.js";
import { errnoCode } from "../../../shared/error-guards.js";

export interface RunContext {
  boxRoot: string;
  env: NodeJS.ProcessEnv;
}

/** The progress this run started with. */
export function carryIn(env: NodeJS.ProcessEnv): ParsedCarry {
  return parseCarry(env[MEMORY_ENV.carryIn] ?? "");
}

function carryOutFile(env: NodeJS.ProcessEnv): string | null {
  const file = env[MEMORY_ENV.carryOut];
  return file === undefined || file === "" ? null : file;
}

/** The source commands in this schedule's `runs:`; null outside a schedule, or when its card cannot be found. */
async function scheduleCommands({ boxRoot, env }: RunContext): Promise<SourceCommand[] | null> {
  const schedule = env[MEMORY_ENV.scheduleName];
  if (schedule === undefined || schedule === "") return null;
  let text: string;
  try {
    text = await fs.readFile(path.join(boxRoot, BOX_DIRS.schedules, `${schedule}.scheduled-script.card`), "utf8");
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return null;
    throw e;
  }
  const runs = readCardFrontmatter(text)?.["runs"];
  return typeof runs === "string" ? sourceCommands(runs).filter((command) => command.verb !== "run") : null;
}

/**
 * Whether an old unnamed carry can only be this command's: the schedule has
 * one `watch` or `due` command. With several, nobody can say which wrote it.
 * Outside a schedule the caller gave it, so it is the caller's.
 */
export async function ownsUnnamedCarry(context: RunContext): Promise<boolean> {
  const schedule = context.env[MEMORY_ENV.scheduleName];
  if (schedule === undefined || schedule === "") return true;
  return (await scheduleCommands(context))?.length === 1;
}

/**
 * What replaces an unnamed carry nobody can claim: every watch of the
 * schedule starts again from the beginning. Written with the first entry
 * saved, so a watch whose command fails this run does not look new next time.
 */
async function fromUnnamed(context: RunContext): Promise<Progress> {
  if (await ownsUnnamedCarry(context)) return {};
  const watches = ((await scheduleCommands(context)) ?? []).filter((command) => command.verb === "watch");
  return watches.reduce<Progress>((progress, { source }) => withWatch(progress, { source, entry: { at: "0" } }), {});
}

/** What a write starts from: an earlier command's write in this run, else what the run started with. */
async function latest(context: RunContext): Promise<Progress> {
  const file = carryOutFile(context.env);
  let written = "";
  try {
    written = file === null ? "" : await fs.readFile(file, "utf8");
  } catch (e) {
    if (errnoCode(e) !== "ENOENT") throw e;
  }
  const parsed = written.trim() === "" ? carryIn(context.env) : parseCarry(written);
  switch (parsed.kind) {
    case "progress":
      return parsed.progress;
    case "unnamed":
      return fromUnnamed(context);
    case "malformed":
      return {};
  }
}

/** Progress is over the carry's size. Cut short by the scheduler, it would lose every entry. */
class ProgressTooLargeError extends Error {
  constructor(bytes: number) {
    super(`this schedule's progress would take ${String(bytes)} bytes, over the ${String(CARRY_MAX_BYTES)} a schedule keeps; split its commands over two schedules`);
    this.name = "ProgressTooLargeError";
  }
}

const sizeOf = (progress: Progress): number => Buffer.byteLength(JSON.stringify(progress));

/** Whether the progress after `change` fits the carry. Asked before a command runs: afterward is too late to refuse. */
export async function progressFits(context: RunContext, change: (progress: Progress) => Progress): Promise<boolean> {
  return sizeOf(change(await latest(context))) <= CARRY_MAX_BYTES;
}

/** Save one command's progress. Outside a schedule there is nowhere to save it. */
export async function saveProgress(context: RunContext, change: (progress: Progress) => Progress): Promise<void> {
  const file = carryOutFile(context.env);
  if (file === null) return;
  const progress = change(await latest(context));
  const size = sizeOf(progress);
  if (size > CARRY_MAX_BYTES) throw new ProgressTooLargeError(size);
  await fs.writeFile(file, JSON.stringify(progress));
}

/**
 * Take an entry for this run. False when another command of the same run took
 * it: two commands on one entry would lose changes, because the second moves
 * the position past what the first failed on.
 */
export async function claimEntry(env: NodeJS.ProcessEnv, key: string): Promise<boolean> {
  const file = carryOutFile(env);
  if (file === null) return true;
  try {
    // Beside the carry file, in the directory the scheduler makes for one run and removes after it.
    await fs.writeFile(`${file}.${encodeURIComponent(key)}`, "", { flag: "wx" });
    return true;
  } catch (e) {
    if (errnoCode(e) !== "EEXIST") throw e;
    return false;
  }
}
