/**
 * The process table, for finding and stopping the browsers a host started:
 * a daemon and its Chrome are detached, so they are found by the profile
 * directory their command line names.
 */

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { errnoCode } from "../../../shared/error-guards.js";

const execFileAsync = promisify(execFile);

export async function processTable(): Promise<{ pid: number; command: string }[]> {
  const { stdout } = await execFileAsync("ps", ["-axww", "-o", "pid=,command="], { maxBuffer: 16 * 1024 * 1024 });
  return stdout.split("\n").flatMap((line) => {
    const match = /^\s*(\d+)\s+(.*)$/.exec(line);
    return match?.[1] === undefined || match[2] === undefined ? [] : [{ pid: Number(match[1]), command: match[2] }];
  });
}

/** Pids whose command line names `dir` as a whole path (followed by `/`, a space, or the end). */
export function pidsNaming(rows: readonly { pid: number; command: string }[], dir: string): number[] {
  return rows.filter((row) => row.command.split(dir).slice(1).some((after) => after === "" || /^[\s/]/.test(after))).map((row) => row.pid);
}

export function signalPids(pids: readonly number[], sig: NodeJS.Signals): void {
  for (const pid of pids) {
    try {
      process.kill(pid, sig);
    } catch (e) {
      // ESRCH: it exited between the process table and here, which is the goal.
      if (errnoCode(e) !== "ESRCH") throw e;
    }
  }
}
