/**
 * A lazy hub's idle decision for one box, split from `./core.ts` for that
 * file's line budget. The supervisor's idle timer calls `Supervisor.evaluateIdle`,
 * which hands its state to {@link evaluateLazyIdle}.
 *
 * Order: a keep-set box stays (`kept`). A box with pending chat schedules stays
 * (`kept-schedule`): its timers live in the child and a missed alarm is
 * unacceptable. A box whose child reports agent work stays (`kept-work`,
 * `./work-hold-probe.ts`). Otherwise it stops. Every await is followed by a
 * check that the box is still the one sampled: a request that re-armed the
 * timer, or a restart that replaced the child, owns the decision from then on
 * (`superseded`).
 */

import { boxHasPendingSchedules } from "./pending-schedules.js";
import type { ChildWorkAnswer } from "./work-hold-probe.js";

export type IdleOutcome = "stopped" | "kept" | "kept-schedule" | "kept-work" | "superseded" | "not-running";

/** The fields of a managed box the decision reads. */
export interface IdleBoxView {
  slug: string;
  status: string;
  idleTimer: unknown;
  generation: number;
  lastActivity: number | undefined;
  entry: { path: string };
}

export interface LazyIdleHooks {
  keepSet(): string[];
  armIdleTimer(): void;
  stopBox(): Promise<void>;
  askWork(): Promise<ChildWorkAnswer>;
}

export async function evaluateLazyIdle(box: IdleBoxView, hooks: LazyIdleHooks): Promise<IdleOutcome> {
  if (box.status !== "running") return "not-running";
  if (hooks.keepSet().includes(box.slug)) {
    hooks.armIdleTimer();
    return "kept";
  }
  const sampled = { timer: box.idleTimer, generation: box.generation };
  const current = (): boolean => box.status === "running" && box.idleTimer === sampled.timer && box.generation === sampled.generation;
  const pendingSchedules = await boxHasPendingSchedules({ slug: box.slug, entryPath: box.entry.path });
  if (!current()) return "superseded";
  if (pendingSchedules) {
    console.debug(`[hub] keeping box "${box.slug}" alive: it has pending chat schedule(s)`);
    hooks.armIdleTimer();
    return "kept-schedule";
  }
  const answer = await hooks.askWork();
  if (!current()) return "superseded";
  if (answer.kind === "answer" && answer.hold.held) {
    console.log(`[hub] keeping box "${box.slug}" alive: agent work running (${answer.hold.reasons.join(", ")})`);
    hooks.armIdleTimer();
    return "kept-work";
  }
  // Another box may have left the keep-set while this one was asked.
  if (hooks.keepSet().includes(box.slug)) {
    hooks.armIdleTimer();
    return "kept";
  }
  if (answer.kind === "none") console.log(`[hub] box "${box.slug}" gave no work answer (${answer.why}); stopping as idle`);
  await hooks.stopBox();
  return "stopped";
}

/** The `keepRecent` most-recently-active running boxes, by in-memory `lastActivity`. Empty when `keepRecent` is 0. */
export function keepSetSlugs(boxes: Iterable<IdleBoxView>, keepRecent: number): string[] {
  if (keepRecent <= 0) return [];
  return Array.from(boxes)
    .filter((box) => box.status === "running")
    .toSorted((a, b) => (b.lastActivity ?? 0) - (a.lastActivity ?? 0))
    .slice(0, keepRecent)
    .map((box) => box.slug);
}
