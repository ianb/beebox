/**
 * The process table, for finding and stopping the browsers a host started:
 * a daemon and its Chrome are detached, so they are found by the profile
 * directory their command line names.
 */

import { execFile } from "node:child_process";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { promisify } from "node:util";
import { errnoCode } from "../../../shared/error-guards.js";
import { BOX_BROWSER_SESSION, READER_SESSION, type BrowserPaths } from "../paths.js";

const execFileAsync = promisify(execFile);

const LEFT_BROWSER_GRACE_MS = 2000;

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

/** The pid in `pidFile`; null when there is no file or no number in it. */
async function pidIn(pidFile: string): Promise<number | null> {
  try {
    const pid = Number((await fs.readFile(pidFile, "utf8")).trim());
    return Number.isInteger(pid) && pid > 1 ? pid : null;
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return null;
    throw e;
  }
}

/**
 * Stop what a host that was itself killed left running: its dashboard, its two
 * daemons, and the Chromes on its profiles. They are detached, so killing the
 * host's group does not reach them, and no later host may come to clear them.
 * A pid file's process is checked by name: the system may have reused the pid.
 */
export async function stopLeftBrowsers(paths: BrowserPaths): Promise<void> {
  const files = [
    path.join(paths.socketDir, "dashboard.pid"),
    path.join(paths.socketDir, `${BOX_BROWSER_SESSION}.pid`),
    path.join(paths.readerSocketDir, `${READER_SESSION}.pid`),
  ];
  const recorded = new Set(await Promise.all(files.map((file) => pidIn(file))));
  const left = async (): Promise<number[]> => {
    const rows = await processTable();
    const named = rows.filter((row) => recorded.has(row.pid) && row.command.includes("agent-browser")).map((row) => row.pid);
    // Only a Chrome that runs on a profile: a backup reading the directory names it too.
    const chromes = [paths.profile, paths.readerProfile].flatMap((profile) => pidsNaming(rows, `--user-data-dir=${profile}`));
    return [...named, ...chromes];
  };
  // Asked first: a Chrome that is killed outright can lose a login it has not saved yet.
  signalPids(await left(), "SIGTERM");
  const deadline = Date.now() + LEFT_BROWSER_GRACE_MS;
  while (Date.now() < deadline) {
    if ((await left()).length === 0) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  signalPids(await left(), "SIGKILL");
}
