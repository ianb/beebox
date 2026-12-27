// The router's idle stop: what happens when a ready generation's idle timer
// fires.
//
// The router sees only HTTP. A chat turn whose tab is closed, or a background
// task that outlives its turn, sends none, so a timer alone stopped worktrees
// with agent work running. Before it stops one, the router now asks the
// backend (`GET /healthz/work`, answered by the worktree's hub, which asks each
// running box: beebox/src/hub/supervisor/work-hold-probe.ts). Work running →
// keep and check again one idle period later. No usable answer (a build without
// the route, a wedged backend) → stop as before. Work that holds a worktree
// past `maxWorkHoldMs` since its last request → stop anyway, and say so.

import { readyLifecycle, type WorktreeHandle, type TimerHandle } from "../lifecycle.js";
import { errMessage, type RouterWorkHold } from "../effects.js";
import { stopWorktree, type CoreState } from "./worktree-teardown.js";

/** How long after an idle stop Vite's restart ping goes unanswered. A hidden
 *  tab pings once, within milliseconds of its socket closing, then waits to be
 *  shown. A visible tab pings every second, so it is only delayed this long. */
export const IDLE_STOP_PING_QUIET_MS = 10_000;

/** `at` is when the request arrived: authorizing it can outlast the quiet period. */
export function recentlyIdleStopped(state: CoreState, { name, at }: { name: string; at: number }): boolean {
  if (state.worktrees.has(name)) return false;
  const stoppedAt = state.idleStoppedAt.get(name);
  return stoppedAt !== undefined && at - stoppedAt < IDLE_STOP_PING_QUIET_MS;
}

export type IdleStopVerdict = "stop" | "keep" | "stop-capped";

/** The one rule, pure so a test can drive it. */
export function decideIdleStop(params: {
  hold: RouterWorkHold | null;
  lastActivity: number;
  now: number;
  maxHoldMs: number;
}): IdleStopVerdict {
  if (params.hold === null || !params.hold.held) return "stop";
  return params.now - params.lastActivity >= params.maxHoldMs ? "stop-capped" : "keep";
}

// Record activity and (re)arm the idle timer. Only a `ready` handle has an
// idle timer; other phases are a no-op. Mutates the ready variant's idle
// bookkeeping in place — a within-phase field update, not a transition.
export function touch(state: CoreState, handle: WorktreeHandle): void {
  const ready = readyLifecycle(handle);
  if (!ready) return;
  ready.lastActivity = state.effects.now();
  armIdleTimer(state, { handle });
  state.config.onStateChange?.();
}

/** Arm (or re-arm) the idle timer without recording activity; `delayMs` defaults to the idle period. */
export function armIdleTimer(state: CoreState, { handle, delayMs }: { handle: WorktreeHandle; delayMs?: number }): void {
  const { effects, config } = state;
  const ready = readyLifecycle(handle);
  if (!ready) return;
  if (ready.idleTimer) effects.clearTimer(ready.idleTimer);
  const timer: TimerHandle = effects.setTimer(delayMs ?? config.idleTimeoutMs, () => {
    onIdleTimer(state, { handle, timer }).catch((err: unknown) =>
      state.log(`[${handle.name}] idle shutdown error: ${errMessage(err)}`),
    );
  });
  ready.idleTimer = timer;
}

/**
 * The timer fired. Ask, then act only if nothing changed while asking: a
 * request re-arms the timer (so `ready.idleTimer` is no longer this one), and
 * a stop or replacement unlinks the handle or moves its lifecycle.
 */
export async function onIdleTimer(state: CoreState, { handle, timer }: { handle: WorktreeHandle; timer: TimerHandle }): Promise<void> {
  const { effects, config, worktrees, log } = state;
  const ready = readyLifecycle(handle);
  if (!ready) return;
  const hold = await effects.workHold(ready.backendPort, config.workProbeKey);
  if (worktrees.get(handle.name) !== handle || handle.lifecycle !== ready || ready.idleTimer !== timer) return;
  const now = effects.now();
  const idleFor = now - ready.lastActivity;
  const verdict = decideIdleStop({ hold, lastActivity: ready.lastActivity, now, maxHoldMs: config.maxWorkHoldMs });
  const reasons = hold?.reasons.join(", ") ?? "";
  if (verdict === "keep") {
    // Never past the cap: the last check lands on it, not up to a period beyond.
    const next = Math.min(config.idleTimeoutMs, config.maxWorkHoldMs - idleFor);
    log(`[${handle.name}] idle for ${idleFor}ms but agent work is running (${reasons}); checking again in ${next}ms`);
    armIdleTimer(state, { handle, delayMs: next });
    config.onStateChange?.();
    return;
  }
  if (verdict === "stop-capped") {
    log(`[${handle.name}] agent work has held this worktree ${idleFor}ms past its last request, over the ${config.maxWorkHoldMs}ms cap; shutting down anyway (${reasons})`);
  } else {
    const unanswered = hold === null ? " (the backend gave no work answer)"
      : hold.unanswered.length > 0 ? ` (no work answer from: ${hold.unanswered.join(", ")})` : "";
    log(`[${handle.name}] idle for ${idleFor}ms, shutting down${unanswered}`);
  }
  // Before the stop: the page's ping arrives while the children are still being torn down.
  state.idleStoppedAt.set(handle.name, now);
  await stopWorktree(state, handle.name);
}
