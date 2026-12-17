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
import { parseCarry, sourceCommands, type ParsedCarry, type Progress } from "../../../core/sources/progress.js";
import { BOX_DIRS } from "../../../lib/paths/core.js";
import { errnoCode } from "../../../shared/error-guards.js";

/** The progress this run started with. */
export function carryIn(env: NodeJS.ProcessEnv): ParsedCarry {
  return parseCarry(env[MEMORY_ENV.carryIn] ?? "");
}

function carryOutFile(env: NodeJS.ProcessEnv): string | null {
  const file = env[MEMORY_ENV.carryOut];
  return file === undefined || file === "" ? null : file;
}

/** What a write starts from: an earlier command's write in this run, else what the run started with. */
async function latest(env: NodeJS.ProcessEnv): Promise<Progress> {
  const file = carryOutFile(env);
  let written = "";
  try {
    written = file === null ? "" : await fs.readFile(file, "utf8");
  } catch (e) {
    if (errnoCode(e) !== "ENOENT") throw e;
  }
  const parsed = written.trim() === "" ? carryIn(env) : parseCarry(written);
  return parsed.kind === "progress" ? parsed.progress : {};
}

/** Whether the progress after `change` fits the carry. The scheduler cuts a longer one, which would lose all of it. */
export async function progressFits(env: NodeJS.ProcessEnv, change: (progress: Progress) => Progress): Promise<boolean> {
  return Buffer.byteLength(JSON.stringify(change(await latest(env)))) <= CARRY_MAX_BYTES;
}

/** Save one command's progress. Outside a schedule there is nowhere to save it. */
export async function saveProgress(env: NodeJS.ProcessEnv, change: (progress: Progress) => Progress): Promise<void> {
  const file = carryOutFile(env);
  if (file === null) return;
  await fs.writeFile(file, JSON.stringify(change(await latest(env))));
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

/**
 * Whether an old unnamed carry can only be this command's: the schedule has
 * one `watch` or `due` command. With several, nobody can say which wrote it.
 * Outside a schedule the caller gave it, so it is the caller's.
 */
export async function ownsUnnamedCarry(boxRoot: string, env: NodeJS.ProcessEnv): Promise<boolean> {
  const schedule = env[MEMORY_ENV.scheduleName];
  if (schedule === undefined || schedule === "") return true;
  let text: string;
  try {
    text = await fs.readFile(path.join(boxRoot, BOX_DIRS.schedules, `${schedule}.scheduled-script.card`), "utf8");
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return false;
    throw e;
  }
  const runs = readCardFrontmatter(text)?.["runs"];
  return typeof runs === "string" && sourceCommands(runs).filter((command) => command.verb !== "run").length === 1;
}
