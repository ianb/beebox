/**
 * Handing a record or a change to a watch's command: the JSON on stdin and
 * its parts in the environment, so the command needs no JSON tool. The
 * command never gets `BBX_CARRY_OUT`: the watch alone writes its position.
 * See plan:web-data-sources (Track C).
 */

import { spawn } from "node:child_process";
import * as fs from "node:fs/promises";
import { CHECK_SKIP_CODE } from "../../../core/procedure/shell.js";
import { MEMORY_ENV, writeDeferMarker } from "../../../core/schedule/memory.js";
import { toJsonl } from "../../../core/sources/store/core.js";
import { isRecord } from "../../../shared/is-record.js";

/** `BBX_RECORD_<FIELD>` for each top-level text or number field of a record's data. */
export function recordEnv(data: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!isRecord(data)) return out;
  for (const [key, value] of Object.entries(data)) {
    if (typeof value === "string" || typeof value === "number") out[`BBX_RECORD_${key.toUpperCase().replaceAll(/\W/g, "_")}`] = String(value);
  }
  return out;
}

export interface Handoff {
  /** JSON values written to the command's stdin, one per line. */
  lines: readonly unknown[];
  env: NodeJS.ProcessEnv;
  /** Added to the command's environment. */
  extraEnv?: Record<string, string>;
}

/** Run the command with the lines on stdin and its output passed through; resolves to its exit code. */
export function handTo(command: string[], { lines, env, extraEnv }: Handoff): Promise<number> {
  const [file, ...args] = command;
  if (file === undefined) return Promise.resolve(2);
  const { [MEMORY_ENV.carryOut]: _carryOut, ...childEnv } = env;
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { env: { ...childEnv, ...extraEnv }, stdio: ["pipe", "inherit", "inherit"] });
    child.on("error", reject);
    child.on("close", (code) => { resolve(code ?? 1); });
    // The command may exit without reading its stdin; that is its choice, not an error here.
    child.stdin.on("error", () => { /* ignore: EPIPE when the command closed stdin early */ });
    child.stdin.end(toJsonl(lines));
  });
}

/** Write what the next run of this schedule gets as `BBX_CARRY_IN`. Outside a schedule there is nowhere to write it. */
export async function saveCarry(env: NodeJS.ProcessEnv, value: string): Promise<void> {
  const file = env[MEMORY_ENV.carryOut];
  if (file === undefined || file === "") return;
  await fs.writeFile(file, value);
}

/** Nothing to hand over: exit 0, or under `--or-skip` exit 75 with the `no-change` marker. */
export async function nothingToDo(env: NodeJS.ProcessEnv, orSkip: boolean): Promise<number> {
  if (!orSkip) return 0;
  const deferFile = env[MEMORY_ENV.deferFile];
  if (deferFile !== undefined && deferFile !== "") await writeDeferMarker(deferFile, "no-change");
  return CHECK_SKIP_CODE;
}
