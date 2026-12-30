/**
 * The `runTrick` view helper: a view's button runs a box trick on the server
 * (`src/webapp/routes/view-trick/`). The server decides who may; this side only
 * keeps a view from running a trick on load, and turns refusals into words.
 */

import { z } from "zod";

export type RunTrick = (trick: string, input?: unknown) => Promise<unknown>;

const answerSchema = z.object({ value: z.unknown() });
const errorSchema = z.object({ error: z.string() });

const NOT_SENT = {
  card: "This works only when the view shows a card.",
  https: "This button needs a secure (HTTPS) connection to the box.",
  press: "A script runs only from a press on a button.",
} as const;

/** The request was not sent. Its message can be shown to the person. */
class ViewTrickNotSentError extends Error {
  constructor({ missing }: { missing: keyof typeof NOT_SENT }) {
    super(NOT_SENT[missing]);
    this.name = "ViewTrickNotSentError";
  }
}

/** The box refused, or the trick failed. Its message can be shown to the person. */
class ViewTrickError extends Error {
  constructor(answer: { status: number; body: unknown }) {
    const failure = errorSchema.safeParse(answer.body);
    super(failure.success ? failure.data.error : `The box did not answer (HTTP ${String(answer.status)}).`);
    this.name = "ViewTrickError";
  }
}

/** A press or key inside a view, and where it was. */
export interface ViewPress { view: string; card: string | undefined; at: number }

/** Remembers the last press inside one mounted view. */
export interface PressTracker { note: (press: ViewPress) => void; last: () => ViewPress | null }

export function createPressTracker(): PressTracker {
  let latest: ViewPress | null = null;
  return { note: (press) => { latest = press; }, last: () => latest };
}

const PRESS_MS = 5000;

/**
 * `presses` is needed beside the browser's own flag: that flag covers the whole
 * page, so the click that opened a card would let its view run a trick on load.
 */
export function makeRunTrick({ apiBase, view, card, presses }: { apiBase: string; view: string; card: string | undefined; presses: PressTracker }): RunTrick {
  return async (trick, input) => {
    if (card === undefined) throw new ViewTrickNotSentError({ missing: "card" });
    if (!window.isSecureContext) throw new ViewTrickNotSentError({ missing: "https" });
    const press = presses.last();
    const pressedHere = press !== null && press.view === view && press.card === card && performance.now() - press.at < PRESS_MS;
    if (!pressedHere || !navigator.userActivation.isActive) throw new ViewTrickNotSentError({ missing: "press" });
    // A plain fetch: the server refuses a token, so the cookie is the sign-in.
    const response = await fetch(`${apiBase}/view-trick`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ trick, view, card, input }),
    });
    // A body that is not JSON (a proxy's error page) reads as none: the status still reaches the error.
    const body: unknown = await response.json().catch(() => null);
    if (response.ok) return answerSchema.parse(body).value;
    throw new ViewTrickError({ status: response.status, body });
  };
}
