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

const presses = new Map<string, PressState>();
const listeners = new Set<() => void>();

/** The card path without leading slashes: buttons know it bare, messages carry it as `/path`. */
function bare(cardPath: string): string {
  return cardPath.replace(/^\/+/, "");
}

export function pressKey(input: { boxSlug: string | undefined; sendsFrom: string; index: number; text: string }): string {
  return [input.boxSlug ?? "", bare(input.sendsFrom), String(input.index), input.text].join("\n");
}

export function readPress(key: string): PressState | undefined {
  return presses.get(key);
}

export function setPress(key: string, state: PressState | undefined): void {
  if (state === undefined) presses.delete(key);
  else presses.set(key, state);
  for (const listener of listeners) listener();
}

export function subscribePresses(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/**
 * A Retry from the failed-sends list went through: the failed press that sent
 * these words from this card is now sent. The retry does not know which
 * same-worded button it came from, so every failed one matching is settled;
 * they sent the same message.
 */
export function markRetriedSent(input: { boxSlug: string | undefined; cardRef: string; text: string }): void {
  const [box, card, text] = [input.boxSlug ?? "", bare(input.cardRef), input.text];
  let changed = false;
  for (const [key, state] of presses) {
    const [kBox, kCard, , kText] = key.split("\n");
    if (state === "failed" && kBox === box && kCard === card && kText === text) {
      presses.set(key, "sent");
      changed = true;
    }
  }
  if (changed) for (const listener of listeners) listener();
}
