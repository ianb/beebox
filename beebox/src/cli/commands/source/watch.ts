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
 * `--match <text>` passes only record changes whose data contains the text
 * (case ignored; `field=text` tests one top-level field; repeat it for any
 * of several). `--each` runs the
 * command once per change, with the line on stdin and its parts in the
 * environment (`BBX_CHANGE_KIND`, `BBX_CHANGE_ID`, `BBX_CHANGE_TARGET`, and
 * `BBX_RECORD_<FIELD>` for each top-level text or number field), so a watch
 * needs no JSON tool. Under `--each` the position moves past each change the
 * command handled, and stops at the first one it failed on.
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
import { isRecord } from "../../../shared/is-record.js";
import { parseKinds, parsePosition } from "./changes.js";

export interface SourceWatchOptions {
  kind: string[];
  match: string[];
  each?: boolean | undefined;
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
  if (lines.length === 1 && lines[0] !== undefined) Object.assign(childEnv, changeEnv(lines[0]));
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { env: childEnv, stdio: ["pipe", "inherit", "inherit"] });
    child.on("error", reject);
    child.on("close", (code) => { resolve(code ?? 1); });
    // The command may exit without reading its stdin; that is its choice, not an error here.
    child.stdin.on("error", () => { /* ignore: EPIPE when the command closed stdin early */ });
    child.stdin.end(toJsonl(lines));
  });
}

/** The data a record change carries: the record as it is after the change. */
function changeData(change: Change): unknown {
  if (change.kind === "status") return undefined;
  return change.kind === "changed" ? change.after : change.data;
}

/** A change's parts as environment variables, for a command run under `--each`. */
function changeEnv(change: Change): Record<string, string> {
  const out: Record<string, string> = { BBX_CHANGE_KIND: change.kind, BBX_CHANGE_SEQ: String(change.seq) };
  if (change.target !== undefined) out["BBX_CHANGE_TARGET"] = change.target;
  if (change.kind === "status") return { ...out, BBX_CHANGE_STATUS: change.status };
  out["BBX_CHANGE_ID"] = change.id;
  const data = changeData(change);
  if (!isRecord(data)) return out;
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === "string" || typeof value === "number") out[`BBX_RECORD_${key.toUpperCase().replaceAll(/\W/g, "_")}`] = String(value);
  }
  return out;
}

/** A test for `--match`: text found anywhere in the data, or `field=text` in one top-level field. Case is ignored. */
function matcher(match: string): (change: Change) => boolean {
  const fielded = /^([\w-]+)=(.*)$/s.exec(match);
  const needle = (fielded?.[2] ?? match).toLowerCase();
  const field = fielded?.[1];
  return (change) => {
    const data = changeData(change);
    if (data === undefined) return false;
    const value = field === undefined ? data : isRecord(data) ? data[field] : undefined;
    if (value === undefined) return false;
    return (typeof value === "string" ? value : JSON.stringify(value)).toLowerCase().includes(needle);
  };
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

interface Delivery {
  command: string[];
  lines: Change[];
  env: NodeJS.ProcessEnv;
  /** The position when every line is handled. */
  last: number;
}

/** One command run per line. The position moves past each handled line and stops before the first failure. */
async function deliverEach({ command, lines, env, last }: Delivery): Promise<number> {
  for (const line of lines) {
    const code = await pipeTo(command, { lines: [line], env });
    if (code !== 0) {
      await savePosition(env, line.seq - 1);
      return code;
    }
  }
  await savePosition(env, last);
  return 0;
}

async function deliverAll({ command, lines, env, last }: Delivery): Promise<number> {
  const code = await pipeTo(command, { lines, env });
  if (code === 0) await savePosition(env, last);
  return code;
}

/** The validated filter, or a usage message. */
function filterOf(options: SourceWatchOptions): ((change: Change) => boolean) | string {
  const kinds = parseKinds(options.kind);
  if (typeof kinds === "string") return kinds;
  const matchers = options.match.map(matcher);
  return (change) => (kinds.length === 0 || kinds.includes(change.kind)) && (matchers.length === 0 || matchers.some((matches) => matches(change)));
}

export async function runSourceWatch(boxRoot: string, { name, command, options, env }: SourceWatchInput): Promise<number> {
  const filter = filterOf(options);
  if (typeof filter === "string" || command.length === 0) {
    console.error(`Error: ${typeof filter === "string" ? filter : "give the command to run after --"}`);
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
  const lines = changes.filter(filter);
  const last = Math.max(position, end, ...changes.map((c) => c.seq));
  if (lines.length === 0) {
    await savePosition(env, last);
    return skipOrDone(env, orSkip);
  }
  const delivery = { command, lines, env, last };
  return options.each === true ? deliverEach(delivery) : deliverAll(delivery);
}
