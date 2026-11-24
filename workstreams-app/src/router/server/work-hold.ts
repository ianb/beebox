// The real `workHold` effect (../effects.ts): ask a worktree's backend whether
// agent work is running before an idle stop (../core/idle-stop.ts). Split from
// real-effects.ts for its line budget.

import type { RouterWorkHold } from "../effects.js";

/** How long the router waits for a backend's work-hold answer. The hub bounds
 *  each box child at 2 s, so a relay that answers at all answers inside this. */
const WORK_HOLD_TIMEOUT_MS = 3_000;

function stringArray(value: unknown): string[] | null {
  return Array.isArray(value) && value.every((item) => typeof item === "string") ? value : null;
}

/** Parse a work-hold answer by hand: the router loads little of beebox. */
export function parseWorkHold(body: unknown): RouterWorkHold | null {
  if (typeof body !== "object" || body === null) return null;
  const held: unknown = Reflect.get(body, "held");
  const reasons = stringArray(Reflect.get(body, "reasons"));
  const unanswered = stringArray(Reflect.get(body, "unanswered"));
  if (typeof held !== "boolean" || reasons === null || unanswered === null) return null;
  return { held, reasons, unanswered };
}

export async function workHold(backendPort: number, probeKey: string): Promise<RouterWorkHold | null> {
  try {
    const response = await fetch(`http://127.0.0.1:${backendPort}/healthz/work`, {
      headers: { authorization: `Bearer ${probeKey}` },
      // Covers the body as well as the headers.
      signal: AbortSignal.timeout(WORK_HOLD_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    return parseWorkHold(await response.json());
  } catch (_err) {
    // Refused, reset, timed out, or not JSON: no answer, so the idle stop proceeds.
    return null;
  }
}
