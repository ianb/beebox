/**
 * The limit on what a watch passes at once. A site that renumbers its items,
 * or a recipe whose filter broke, makes hundreds of changes in one run; one
 * notice each would bury the person. Over the limit nothing is passed, the
 * person is told once, and the watch stays held until the command on its
 * schedule card changes. See plan:source-runs-and-readers (Track F).
 */

import type { WatchProgress } from "../../../core/sources/progress.js";
import type { SendNotice } from "../../../core/sources/respond/deliver.js";

/** One command, often one notice, per change. */
const EACH_MAX = 50;
/** One command for all of them. */
const TOGETHER_MAX = 500;

export function watchLimit({ max, each }: { max: number | undefined; each: boolean }): number {
  return max ?? (each ? EACH_MAX : TOGETHER_MAX);
}

/**
 * Whether the watch passes nothing. Once held, a smaller number waiting does
 * not release it: old changes are pruned, and the rest would go out as if
 * nothing had happened. A new limit that covers what waits does, and so does
 * a new `--after`, for which the caller drops `held`.
 */
export function isOverLimit({ waiting, limit, held }: { waiting: number; limit: number; held: WatchProgress["held"] }): boolean {
  return waiting > limit || (held !== undefined && held.max === limit);
}

export interface HoldInput {
  source: string;
  cardRel: string;
  schedule: string | undefined;
  waiting: number;
  limit: number;
  held: WatchProgress["held"];
  send: SendNotice;
}

/** Tell the person, unless they have been told. Returns what to remember. */
export async function holdWatch({ source, cardRel, schedule, waiting, limit, held, send }: HoldInput): Promise<NonNullable<WatchProgress["held"]>> {
  const told = held?.told === true || (await send({
    title: `${source} has ${String(waiting)} changes at once`,
    body: `That is more than its watch passes (${String(limit)}), so nothing was sent. Ask the box to look: they may be real, or the site may have changed.`,
    tag: `source-watch:${schedule ?? source}`,
    cardRel,
  }));
  return { max: limit, ...(told ? { told: true as const } : {}) };
}

/** What to do about it, for whoever reads the run's output. */
export function heldText({ source, waiting, limit, end }: { source: string; waiting: number; limit: number; end: string }): string {
  return `source ${source}: ${String(waiting)} changes wait, and this watch passes at most ${String(limit)}; nothing was passed. Look at them with bbx source changes ${source}, then edit the command on the schedule card: --max <n> to pass them, or --after ${end} to skip them`;
}
