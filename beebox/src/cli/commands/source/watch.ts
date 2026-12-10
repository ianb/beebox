/**
 * bbx source watch <Name> -- <command>: the form a scheduled watch uses.
 *
 * It reads its position (the last change `seq` it handled) from
 * `$BBX_CARRY_IN`, pipes the later change lines to the command's stdin, and
 * writes the new position to `$BBX_CARRY_OUT` only when the command exits 0.
 * So a command that fails sees the same lines on the next run: delivery is at
 * least once. The scheduler keeps any carry a run wrote whatever the run's
 * outcome, so `watch` alone writes the position, and the command's
 * environment does not contain `BBX_CARRY_OUT`.
 *
 * A watch's first run (no position) sets the position to the end of the log
 * and passes nothing: a new watch does not replay history. When retention
 * pruned changes the watch had not read, it starts at the oldest kept change
 * and says so on stderr and in the run summary.
 *
 * Exit codes: the command's own; 75 under `--or-skip` when there was nothing
 * to pass; 2 a usage error; 1 a malformed position or an unknown source.
 * See plan:web-data-sources (Track C).
 */

import { spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import { CHECK_SKIP_CODE } from "../../../core/procedure/shell.js";
import { MEMORY_ENV, writeDeferMarker } from "../../../core/schedule/memory.js";
import { reportRunSummary } from "../../../core/schedule/summary.js";
import { loadSource, SourceNotFoundError } from "../../../core/sources/declare.js";
import type { Change } from "../../../core/sources/state.js";
import { loadStore, readChanges, toJsonl } from "../../../core/sources/store/core.js";
import { parseKinds, parsePosition } from "./changes.js";

export interface SourceWatchOptions {
  kind: string[];
  orSkip?: boolean | undefined;
}

export interface SourceWatchInput {
  name: string;
  command: string[];
  options: SourceWatchOptions;
  env: NodeJS.ProcessEnv;
}

/** Run the command with the lines on stdin and its output passed through; resolves to its exit code. */
function pipeTo(command: string[], { lines, env }: { lines: Change[]; env: NodeJS.ProcessEnv }): Promise<number> {
  const [file, ...args] = command;
  if (file === undefined) return Promise.resolve(2);
  const { [MEMORY_ENV.carryOut]: _carryOut, ...childEnv } = env;
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { env: childEnv, stdio: ["pipe", "inherit", "inherit"] });
    child.on("error", reject);
    child.on("close", (code) => { resolve(code ?? 1); });
    // The command may exit without reading its stdin; that is its choice, not an error here.
    child.stdin.on("error", () => { /* ignore: EPIPE when the command closed stdin early */ });
    child.stdin.end(toJsonl(lines));
  });
}

async function savePosition(env: NodeJS.ProcessEnv, position: number): Promise<void> {
  const file = env[MEMORY_ENV.carryOut];
  if (file === undefined || file === "") return;
  await fs.writeFile(file, String(position));
}

async function skipOrDone(env: NodeJS.ProcessEnv, orSkip: boolean): Promise<number> {
  if (!orSkip) return 0;
  const deferFile = env[MEMORY_ENV.deferFile];
  if (deferFile !== undefined && deferFile !== "") await writeDeferMarker(deferFile, "no-change");
  return CHECK_SKIP_CODE;
}

export async function runSourceWatch(boxRoot: string, { name, command, options, env }: SourceWatchInput): Promise<number> {
  const kinds = parseKinds(options.kind);
  if (typeof kinds === "string" || command.length === 0) {
    console.error(`Error: ${typeof kinds === "string" ? kinds : "give the command to run after --"}`);
    return 2;
  }
  const carryIn = (env[MEMORY_ENV.carryIn] ?? "").trim();
  const position = carryIn === "" ? null : parsePosition(carryIn);
  if (carryIn !== "" && position === null) {
    console.error(`Error: this watch's stored position is not a sequence number ("${carryIn}"); nothing was read`);
    return 1;
  }
  let storeDir: string;
  try {
    storeDir = (await loadSource(boxRoot, name)).paths.storeDir;
  } catch (e) {
    if (!(e instanceof SourceNotFoundError)) throw e;
    console.error(`Error: ${e.message}`);
    return 1;
  }
  const end = (await loadStore(storeDir)).meta.nextSeq - 1;
  const orSkip = options.orSkip === true;
  if (position === null) {
    await savePosition(env, end);
    return skipOrDone(env, orSkip);
  }
  const { changes, oldestSeq } = await readChanges(storeDir, { after: position });
  const firstKept = oldestSeq ?? end + 1;
  if (firstKept > position + 1) {
    const gap = `source ${name}: changes ${position + 1} to ${firstKept - 1} were pruned before this watch read them`;
    console.error(gap);
    await reportRunSummary(env, { headline: gap, priority: "attention" });
  }
  const lines = kinds.length === 0 ? changes : changes.filter((c) => kinds.includes(c.kind));
  const last = Math.max(position, end, ...changes.map((c) => c.seq));
  if (lines.length === 0) {
    await savePosition(env, last);
    return skipOrDone(env, orSkip);
  }
  const code = await pipeTo(command, { lines, env });
  if (code === 0) await savePosition(env, last);
  return code;
}
