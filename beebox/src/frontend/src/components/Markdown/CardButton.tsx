/**
 * `{% button %}` in a card body (plan:card-action-buttons).
 *
 * A press sends the button's text to the chat beside the card, marked as
 * coming from that card (`openers/card-send.ts`). The button shows how that
 * went, inside itself: a spinner while the send waits on the box, a check mark
 * once the box has accepted or queued it, a warning mark when the box did not
 * take it (the message then waits in the chat's failed-sends list with Retry).
 * A second press does nothing: pressed buttons are remembered for this page
 * load, keyed by box, card, the button's place in the card, and its text. A
 * `repeat` button sends again on each press once the last one has settled,
 * keeping its last mark until then.
 *
 * The label is plain text from the transform (`shared/markdoc-config/tags/
 * button.ts`). When the button sends more than its label says, its hover text
 * is the message, the same words the transcript and the agent will see.
 *
 * Where there is nothing to send to, the button still renders, disabled, with
 * a title saying why: Markdown that is not a card's body (`sendsFrom` null)
 * and a card with no chat beside it (`PlaceChatContext` null).
 */

import { useContext, useSyncExternalStore, type ReactNode } from "react";
import { Button } from "../ui/Button";
import { Spinner } from "../ui/Spinner";
import { VisuallyHidden } from "../ui/VisuallyHidden";
import { PlaceChatContext } from "../openers/place-chat";
import type { CardSendOutcome } from "../openers/card-send";
import { useMarkdownRender } from "../../lib/markdown-render";

/** A press's progress, remembered for this page load. */
export type PressState = "pending" | "sent" | "failed";

export type CardButtonState = "ready" | PressState | "no-card" | "no-chat" | "empty";

/** Whether a press is allowed now: a ready button, or a repeat button whose last press has settled. */
export function canPress(state: CardButtonState, repeat: boolean): boolean {
  return state === "ready" || (repeat && (state === "sent" || state === "failed"));
}

/** What the button is now, from where it is and what happened to its press. */
export function cardButtonState(input: { sendsFrom: string | null; hasChat: boolean; text: string; press: PressState | undefined }): CardButtonState {
  if (input.press !== undefined) return input.press;
  if (input.text.trim() === "") return "empty";
  if (input.sendsFrom === null) return "no-card";
  if (!input.hasChat) return "no-chat";
  return "ready";
}

/** The state after a send settles: a send that dispatched nothing forgets the press. */
export function pressAfterSend(outcome: CardSendOutcome): PressState | undefined {
  if (outcome === "refused") return undefined;
  return outcome;
}

const DISABLED_REASON: Record<Exclude<CardButtonState, "ready">, string> = {
  "pending": "Sending",
  "sent": "Sent",
  "failed": "Not sent: use Retry in the chat",
  "no-card": "Buttons send from cards",
  "no-chat": "Open this card beside a chat to use its buttons",
  "empty": "This button has no label",
};

/** The pressed set: module memory, cleared by a reload (boxholder decision, no persistence). */
const presses = new Map<string, PressState>();
const listeners = new Set<() => void>();

function setPress(key: string, state: PressState | undefined): void {
  if (state === undefined) presses.delete(key);
  else presses.set(key, state);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function pressKey(input: { boxSlug: string | undefined; sendsFrom: string; index: number; text: string }): string {
  return [input.boxSlug ?? "", input.sendsFrom, String(input.index), input.text].join("\n");
}

function StatusMark({ state }: { state: CardButtonState }): ReactNode {
  if (state === "pending") return <Spinner />;
  if (state === "sent") return <span aria-hidden="true" className="text-success-dark">✓</span>;
  if (state === "failed") return <span aria-hidden="true" className="text-danger">!</span>;
  return null;
}

interface CardButtonProps {
  label?: string;
  text?: string;
  index?: number;
  block?: boolean;
  repeat?: boolean;
}

export function CardButton({ label, text, index, block, repeat }: CardButtonProps): ReactNode {
  const { sendsFrom, boxSlug } = useMarkdownRender();
  const chat = useContext(PlaceChatContext);
  const shown = label ?? "";
  const sends = text ?? shown;
  const key = sendsFrom === null ? null : pressKey({ boxSlug, sendsFrom, index: index ?? 0, text: sends });
  const read = () => (key === null ? undefined : presses.get(key));
  const press = useSyncExternalStore(subscribe, read, read);
  const state = cardButtonState({ sendsFrom, hasChat: chat !== null, text: sends, press });
  const pressable = canPress(state, repeat === true);
  const title = state === "ready" ? (sends === shown ? undefined : sends) : DISABLED_REASON[state];
  const onClick = () => {
    if (key === null || chat === null || sendsFrom === null) return;
    if (!canPress(cardButtonState({ sendsFrom, hasChat: true, text: sends, press: presses.get(key) }), repeat === true)) return;
    setPress(key, "pending");
    void chat.sendFromCard({ text: sends, cardRef: sendsFrom }).then(
      (outcome) => { setPress(key, pressAfterSend(outcome)); },
      () => { setPress(key, "failed"); },
    );
  };
  const button = (
    <Button
      intent="secondary"
      size="sm"
      disabled={!pressable}
      title={title}
      onClick={onClick}
      className="bbx-card-button align-baseline"
      data-card-button={state}
    >
      <span className="inline-flex items-center gap-1.5">
        {shown}
        <StatusMark state={state} />
        {state === "pending" || state === "sent" || state === "failed" ? <VisuallyHidden>{`(${DISABLED_REASON[state]})`}</VisuallyHidden> : null}
      </span>
    </Button>
  );
  return block === true ? <div className="my-2">{button}</div> : button;
}
