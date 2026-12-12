/**
 * Leave the page reader with nothing running, so the next read starts a
 * browser of its own (plan:web-data-sources, Track F).
 *
 * `agent-browser close` answers before its daemon and Chrome have exited. A
 * read that starts in that gap reaches the closing daemon ("no response came
 * back"), and the read after that finds Chrome still holding the profile
 * ("SingletonLock: File exists"). So after every read the host waits for the
 * daemon to exit, kills what is left, and removes the files they would have
 * removed themselves.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { errnoCode } from "../../../shared/error-guards.js";
import { BOX_BROWSER_SESSION, READER_SESSION, type BrowserPaths } from "../paths.js";
import { pidsNaming, processTable, signalPids } from "./processes.js";

/** How long a closing daemon and its Chrome get to exit by themselves. */
const EXIT_GRACE_MS = 3000;
const POLL_MS = 50;
/** Chrome's profile lock: left behind by a killed Chrome. */
const PROFILE_LOCKS = ["SingletonLock", "SingletonCookie", "SingletonSocket"];

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return errnoCode(e) !== "ESRCH";
  }
}

/** The reader could not be left with nothing running: the next read must not start. */
export class ReaderStuckError extends Error {
  override name = "ReaderStuckError";
  constructor(readonly pids: readonly number[]) {
    super(`the page reader's browser did not exit (pids ${pids.join(", ")})`);
  }
}

/**
 * The daemon's pid from its pid file; null when there is no file or it names
 * no running agent-browser. The command is checked because a pid file left
 * by a crash can name a pid the system has since given to another process.
 */
async function daemonPid(pidFile: string, notPid: number | null): Promise<number | null> {
  let text: string;
  try {
    text = await fs.readFile(pidFile, "utf8");
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return null;
    throw e;
  }
  const pid = Number(text.trim());
  if (!Number.isInteger(pid) || pid <= 1 || pid === notPid || !isAlive(pid)) return null;
  return (await processTable()).some((row) => row.pid === pid && row.command.includes("agent-browser")) ? pid : null;
}

async function waitUntil(done: () => Promise<boolean>, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await done()) return true;
    if (Date.now() >= deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

/** Resolves once no reader daemon and no reader Chrome is running and the profile is unlocked. Throws `ReaderStuckError` when one outlives a kill. */
export async function settleReader(paths: BrowserPaths): Promise<void> {
  const pidFile = path.join(paths.readerSocketDir, `${READER_SESSION}.pid`);
  // Never the box browser's own daemon, whatever a stale reader pid file says.
  const boxDaemon = await daemonPid(path.join(paths.socketDir, `${BOX_BROWSER_SESSION}.pid`), null);
  const holders = async (): Promise<number[]> => pidsNaming(await processTable(), paths.readerProfile);
  const exited = await waitUntil(async () => (await daemonPid(pidFile, boxDaemon)) === null && (await holders()).length === 0, EXIT_GRACE_MS);
  const running = async (): Promise<number[]> => {
    const daemon = await daemonPid(pidFile, boxDaemon);
    return [...(daemon === null ? [] : [daemon]), ...(await holders())];
  };
  if (!exited) {
    signalPids(await running(), "SIGKILL");
    // Still running: its lock and socket are true, and are left for it.
    if (!(await waitUntil(async () => (await running()).length === 0, EXIT_GRACE_MS))) throw new ReaderStuckError(await running());
  }
  // A daemon that was killed leaves its pid file and socket: the next command would try to reach it.
  for (const file of [pidFile, path.join(paths.readerSocketDir, `${READER_SESSION}.sock`)]) await fs.rm(file, { force: true });
  for (const name of PROFILE_LOCKS) await fs.rm(path.join(paths.readerProfile, name), { force: true });
}
