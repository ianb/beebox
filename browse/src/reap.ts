/**
 * Reap this worktree's superseded agent-browser daemons, but only after a
 * command that started a new one (or `close`). Upstream's daemon stops serving
 * its socket on idle and is replaced on the next command; the old process can
 * linger, one per generation. A sweep spawns `ps` and loads
 * `bin/process-cleanup.ts` through tsx, which costs more than the rest of a
 * warm command, so it runs only when there can be something new to reap
 * (plan:browse-per-command-cost).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as ProcessCleanup from "../../bin/process-cleanup.ts";

/** The pid `<session>.pid` names, alive or not; null when there is no usable file. */
export function daemonPid(socketDir: string, session: string): number | null {
  let text: string;
  try {
    text = readFileSync(join(socketDir, `${session}.pid`), "utf8");
  } catch (_e) {
    return null; // No pid file: no daemon has started, or `close` removed it.
  }
  const pid = Number.parseInt(text.trim(), 10);
  return Number.isInteger(pid) && pid > 0 ? pid : null;
}

/** Pure: whether the command started a new daemon generation. */
export function daemonGenerationChanged(before: number | null, after: number | null): boolean {
  return after !== null && after !== before;
}

/**
 * Best-effort by construction: a cleanup that cannot run must never fail the
 * command the user asked for. `BROWSE_TRACE=1` shows a failure.
 */
async function reapSupersededDaemons(worktree: string): Promise<void> {
  try {
    const { tsImport } = await import("tsx/esm/api");
    // tsImport returns any; the specifier names exactly the module the type describes.
    const cleanup = (await tsImport("../../bin/process-cleanup.ts", import.meta.url)) as typeof ProcessCleanup;
    await cleanup.reclaimWorktreeBrowsers({ worktree });
  } catch (e) {
    if (process.env["BROWSE_TRACE"] === "1") {
      process.stderr.write(`browse-trace: reap failed: ${e instanceof Error ? e.message : String(e)}\n`);
    }
  }
}

export interface ReapCheck {
  socketDir: string;
  session: string;
  /** `daemonPid` read before the command's first upstream call. */
  before: number | null;
  closed: boolean;
}

/** Reap when this command started a new daemon, or closed one. */
export async function reapIfNewDaemon({ socketDir, session, before, closed }: ReapCheck): Promise<void> {
  const worktree = process.env["BROWSE_WORKTREE"];
  if (worktree === undefined || worktree === "") return;
  if (!closed && !daemonGenerationChanged(before, daemonPid(socketDir, session))) return;
  if (process.env["BROWSE_TRACE"] === "1") process.stderr.write("browse-trace: reap\n");
  await reapSupersededDaemons(worktree);
}
