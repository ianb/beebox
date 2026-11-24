/**
 * The work hold: whether agent work is running in this box server now.
 *
 * An idle stop asks this before it kills a process that looks idle by HTTP:
 * the lazy hub before it stops a box child (`hub/supervisor/core.ts`
 * `evaluateIdle`), and the dev router before it stops a worktree (through the
 * hub's `/healthz/work`). A chat turn with its tab closed, or a background
 * task after the turn, sends no HTTP, so without this both were killed.
 *
 * It counts work only: a turn in flight, a background task still reporting, a
 * local backup, a wakeup child. It does not count open sockets, warm idle chat
 * processes, or pending schedules; an open tab must not hold a worktree up.
 * Production's socket-activated boxes decide their own exit in `./idle-exit.ts`,
 * which counts more.
 */

import type { FastifyInstance } from "fastify";
import { getChatRuntime } from "../chat-runtime.js";
import { localBackupCommandActive } from "../../core/box-backup/local-runner.js";
import { liveWakeups } from "../../core/commands/wakeup.js";
import { verifyHubSecret } from "../auth.js";
import { WORK_HOLD_PATH, verifyWorkProbeKey, type WorkHold } from "../../lib/work-hold-contract.js";

export interface WorkSignals {
  busyChats: number;
  workingChats: number;
  backup: boolean;
  wakeups: number;
}

/** The one rule, pure so a test can drive it. */
export function decideWorkHold(signals: WorkSignals): WorkHold {
  const reasons = [
    ...(signals.busyChats > 0 ? ["chat-turn"] : []),
    ...(signals.workingChats > 0 ? ["background-task"] : []),
    ...(signals.backup ? ["backup"] : []),
    ...(signals.wakeups > 0 ? ["wakeup"] : []),
  ];
  return { held: reasons.length > 0, reasons, unanswered: [] };
}

/** Read the signals for the boxes this process serves. In-memory reads only. */
export function boxWorkHold(boxRoots: readonly string[]): WorkHold {
  let busyChats = 0;
  let workingChats = 0;
  for (const boxRoot of boxRoots) {
    const sessions = getChatRuntime(boxRoot)?.registry.snapshotAll() ?? [];
    // An opening send (a queued follow-up being admitted) is a turn too.
    busyChats += sessions.filter((session) => session.busy || session.opening).length;
    workingChats += sessions.filter((session) => session.working).length;
  }
  return decideWorkHold({ busyChats, workingChats, backup: localBackupCommandActive(), wakeups: liveWakeups() });
}

/**
 * `GET /healthz/work` on a box server. The hub asks with its hub secret; the
 * router asks with its probe key only when it runs the box server directly
 * (`BBX_DEV_NO_HUB=1`).
 */
export function registerWorkHoldRoute(server: FastifyInstance, boxRoots: readonly string[]): void {
  server.get(WORK_HOLD_PATH, async (request, reply) => {
    if (!verifyHubSecret(request) && !verifyWorkProbeKey(request)) {
      return reply.status(401).send({ status: "unauthorized" });
    }
    return boxWorkHold(boxRoots);
  });
}
