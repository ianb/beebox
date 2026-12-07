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
import { pressKey, readPress, setPress, subscribePresses, type PressState } from "../openers/card-presses";
import { useMarkdownRender } from "../../lib/markdown-render";

export type CardButtonState = "ready" | PressState | "no-card" | "no-chat" | "empty";

/** Whether a press is allowed now: a ready button, or a repeat button whose last press has settled. */
export function canPress(state: CardButtonState, repeat: boolean): boolean {
  return state === "ready" || (repeat && (state === "sent" || state === "failed"));
}

/**
 * What the button is now, from where it is and what happened to its press. A
 * button with no visible label stays inert even when `message=` has words: a
 * press must never send something the person could not see on the button.
 */
export function cardButtonState(input: { sendsFrom: string | null; hasChat: boolean; label: string; text: string; press: PressState | undefined }): CardButtonState {
  // Checked before a remembered press: a card edited since the press must not
  // let a repeat button send words its label no longer shows.
  if (input.label.trim() === "" || input.text.trim() === "") return "empty";
  if (input.sendsFrom === null) return "no-card";
  if (input.press !== undefined) return input.press;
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
  // The failed-sends row with Retry may be gone (discarded), so no instruction.
  "failed": "Not sent",
  "no-card": "Buttons send from cards",
  "no-chat": "Open this card beside a chat to use its buttons",
  "empty": "This button has no label",
};

/**
 * The hover text: the message when it differs from the label, while the button
 * can still send it (a `repeat` button keeps showing it after a press);
 * otherwise why the button is inert or how its press went.
 */
export function cardButtonTitle(input: { state: CardButtonState; pressable: boolean; label: string; text: string }): string | undefined {
  if (input.pressable) return input.text === input.label ? undefined : input.text;
  if (input.state === "ready") return undefined;
  return DISABLED_REASON[input.state];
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
  const read = () => (key === null ? undefined : readPress(key));
  const press = useSyncExternalStore(subscribePresses, read, read);
  const state = cardButtonState({ sendsFrom, hasChat: chat !== null, label: shown, text: sends, press });
  const pressable = chat !== null && canPress(state, repeat === true);
  const title = cardButtonTitle({ state, pressable, label: shown, text: sends });
  const onClick = () => {
    if (key === null || chat === null || sendsFrom === null) return;
    if (!canPress(cardButtonState({ sendsFrom, hasChat: true, label: shown, text: sends, press: readPress(key) }), repeat === true)) return;
    const where = { boxSlug, sendsFrom, index: index ?? 0, text: sends };
    setPress(where, "pending");
    void chat.sendFromCard({ text: sends, cardRef: sendsFrom }).then(
      (outcome) => { setPress(where, pressAfterSend(outcome)); },
      () => { setPress(where, "failed"); },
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
