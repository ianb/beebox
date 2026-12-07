/**
 * Which card buttons were pressed this page load, and how each press went
 * (plan:card-action-buttons; boxholder decision: client memory, no
 * persistence). `Markdown/CardButton.tsx` reads and writes it; the chat's
 * failed-sends Retry settles a press it re-sent (`markRetriedSent`).
 *
 * A press is keyed by box, card, the button's place in the card, and the words
 * it sends, so two same-worded buttons in one card are two buttons.
 */

/** A press's progress. */
export type PressState = "pending" | "sent" | "failed";

interface Press { box: string; card: string; text: string; log: boolean; state: PressState }

/** Keyed by `pressKey`; each entry keeps its parts, since the words may hold any character. */
const presses = new Map<string, Press>();
const listeners = new Set<() => void>();

/** The card path without leading slashes: buttons know it bare, messages carry it as `/path`. */
function bare(cardPath: string): string {
  return cardPath.replace(/^\/+/, "");
}

/** `action: "log"` for a log button (Track G); its presses never match a chat Retry. */
export interface PressWhere { boxSlug: string | undefined; sendsFrom: string; index: number; text: string; action?: "log" | undefined }

export function pressKey(input: PressWhere): string {
  return JSON.stringify([input.boxSlug ?? "", bare(input.sendsFrom), input.index, input.action ?? "send", input.text]);
}

export function readPress(key: string): PressState | undefined {
  return presses.get(key)?.state;
}

export function setPress(where: PressWhere, state: PressState | undefined): void {
  const key = pressKey(where);
  if (state === undefined) presses.delete(key);
  else presses.set(key, { box: where.boxSlug ?? "", card: bare(where.sendsFrom), text: where.text, log: where.action === "log", state });
  for (const listener of listeners) listener();
}

export function subscribePresses(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * A Retry from the failed-sends list went through: the failed press that sent
 * these words from this card is now sent. The retry does not know which
 * same-worded button it came from, so every failed one matching is settled:
 * they sent the same words from the same card, and the person sees the
 * message arrive once (accepted after review; tying the retry to its message
 * id would need the press to carry the id through the chat's send list).
 */
export function markRetriedSent(input: { boxSlug: string | undefined; cardRef: string; text: string }): void {
  const [box, card, text] = [input.boxSlug ?? "", bare(input.cardRef), input.text];
  let changed = false;
  for (const press of presses.values()) {
    if (!press.log && press.state === "failed" && press.box === box && press.card === card && press.text === text) {
      press.state = "sent";
      changed = true;
    }
  }
  if (changed) for (const listener of listeners) listener();
}
