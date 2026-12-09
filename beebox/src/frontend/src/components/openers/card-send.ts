/**
 * Sending a message from a card: a `{% button %}` press or a place's opener
 * (plan:card-action-buttons). Both send exactly their own words, marked with
 * the card they came from (`Emission.fromCard`, assembled as
 * `<card-message ref="…">` inside `<typed>`), and leave the composer alone: a
 * half-typed draft is neither sent nor cleared.
 *
 * The outcome is the receipt's, not the click's:
 *
 * - `refused`: nothing was dispatched (the chat cannot send yet, or the
 *   dispatcher refused to stage). Pressing again is safe.
 * - `failed`: the message was dispatched and the box did not accept it (a 409
 *   while another send took the turn, a network failure). It is in the chat's
 *   failed-sends list with Retry, which reuses its message id. Pressing again
 *   would mint a new id the box cannot deduplicate, so the button stays
 *   latched.
 * - `sent`: the box accepted or queued it.
 */

import { createTypedEmission } from "../../input/emission";
import type { Receipt } from "../../input/targets/receipts";
import type { EmissionDispatch } from "../chat/conversation/use-bound-emission/hook";

export type CardSendOutcome = "sent" | "failed" | "refused";

/** One press: the words it sends and the box path of the card it came from. */
export interface CardPress {
  text: string;
  cardRef: string;
}

/** The ref as the agent reads it everywhere else: a box path with one leading `/`. */
export function cardMessageRef(cardPath: string): string {
  return `/${cardPath.replace(/^\/+/, "")}`;
}

function failureReason(cause: unknown): string {
  return cause instanceof Error ? cause.message : "Not sent";
}

export async function sendCardMessage(
  deps: {
    /** Why the chat cannot send now (`sendDisabledReason`), or undefined. */
    disabledReason: string | undefined;
    capture: () => EmissionDispatch;
    notify: (message: string) => void;
  },
  press: CardPress,
): Promise<CardSendOutcome> {
  if (deps.disabledReason !== undefined) {
    deps.notify(deps.disabledReason);
    return "refused";
  }
  let dispatch: EmissionDispatch;
  try {
    // Throws while the conversation is still resolving.
    dispatch = deps.capture();
  } catch (cause) {
    deps.notify(failureReason(cause));
    return "refused";
  }
  const emission = createTypedEmission({
    text: press.text, images: [], files: [], selections: [],
    fromCard: { ref: cardMessageRef(press.cardRef) },
  });
  let receipt: Promise<Receipt>;
  try {
    // Stages synchronously and may throw; then nothing was sent.
    receipt = dispatch(emission);
  } catch (cause) {
    dispatch.release();
    deps.notify(failureReason(cause));
    return "refused";
  }
  const settled = await receipt;
  if (settled.disposition === "rejected") {
    deps.notify(`Not sent: ${settled.reason}`);
    return "failed";
  }
  return "sent";
}
