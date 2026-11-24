/**
 * The hub's side of the work hold (`../../webapp/server/work-hold.ts`): ask one
 * box child whether agent work is running, and merge the answers of every
 * running child for the dev router's `/healthz/work`.
 *
 * An unanswered probe is `none`, never `held`: a child that cannot answer (an
 * engine without the route, a wedged process) falls back to the idle stop it
 * always had. The relay names such children so the router's stop log can.
 */

import { HUB_SECRET_HEADER } from "../../webapp/auth.js";
import { WORK_HOLD_PATH, workHoldSchema, type WorkHold } from "../../lib/work-hold-contract.js";
import { fetchEndpoint } from "../endpoint-fetch.js";
import type { Endpoint } from "../endpoints.js";
import { errorMessage } from "../../shared/error-guards.js";

/** Per-child budget. The router allows 3 s for the whole relay. */
export const CHILD_PROBE_DEADLINE_MS = 2_000;

export type ChildWorkAnswer = { kind: "answer"; hold: WorkHold } | { kind: "none"; why: string };

/** Ask one child. Never throws. */
export async function probeChildWorkHold(endpoint: Endpoint, hubSecret: string): Promise<ChildWorkAnswer> {
  try {
    const response = await fetchEndpoint(endpoint, {
      path: WORK_HOLD_PATH,
      headers: { [HUB_SECRET_HEADER]: hubSecret },
      timeoutMs: CHILD_PROBE_DEADLINE_MS,
      deadlineMs: CHILD_PROBE_DEADLINE_MS,
    });
    if (response.status !== 200) return { kind: "none", why: `HTTP ${String(response.status)}` };
    const parsed = workHoldSchema.safeParse(JSON.parse(response.body));
    return parsed.success ? { kind: "answer", hold: parsed.data } : { kind: "none", why: "malformed answer" };
  } catch (error) {
    return { kind: "none", why: errorMessage(error) };
  }
}

/**
 * Ask every running child at once. Resolves as soon as one is held, so a
 * stalled sibling cannot use up the router's budget; otherwise waits for all
 * (each bounded by its deadline) and merges.
 */
export function relayWorkHold(asks: ReadonlyArray<{ slug: string; answer: Promise<ChildWorkAnswer> }>): Promise<WorkHold> {
  return new Promise((resolve) => {
    const reasons: string[] = [];
    const unanswered: string[] = [];
    let pending = asks.length;
    if (pending === 0) { resolve({ held: false, reasons, unanswered }); return; }
    for (const { slug, answer } of asks) {
      void answer.then((result) => {
        if (result.kind === "none") unanswered.push(slug);
        else if (result.hold.held) {
          resolve({ held: true, reasons: result.hold.reasons.map((reason) => `${slug}: ${reason}`), unanswered: [] });
        }
        pending -= 1;
        if (pending === 0) resolve({ held: false, reasons, unanswered: unanswered.toSorted() });
      });
    }
  });
}
