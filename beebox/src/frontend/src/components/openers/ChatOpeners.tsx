/**
 * Suggested openers on an empty chat.
 *
 * A fresh box's chat used to open on a bare "start a conversation" line: the
 * first move sat entirely on the person at the moment they knew least. These
 * buttons carry the place's openers, and clicking one sends it as the person's
 * message, marked as coming from the place's landmark card — the same send as
 * a card's `{% button %}` (plan:card-action-buttons, `card-send.ts`).
 *
 * The list is the box agent's to curate, so rendering nothing is the ordinary
 * case for a box in regular use — the caller keeps its plain empty-state line
 * either way.
 *
 * One accepted click disables the whole set, so an impatient double-click (or
 * a second opener clicked while the first send is still in flight) can't queue
 * two turns. On an empty chat that is all there is: the list unmounts a moment
 * later, once the first message lands. A place page keeps its openers beside a
 * started chat as standing shortcuts (`standing`), so there the set re-arms
 * when the chat beside it changes state, and stays disabled while that chat is
 * busy with a turn. A click latches the set before the send settles; a click
 * that dispatched nothing (the chat could not send yet) re-arms it.
 */

import { useRef, useState, type ReactNode } from "react";
import { Button } from "../ui/Button";
import type { CardSendOutcome } from "./card-send";

/**
 * What a click on an opener does, as a plain function so the once-only rule is
 * testable without a DOM (the frontend tests run under plain Node). The set is
 * latched before the send settles, so a double click cannot send twice; a send
 * that dispatched nothing (`refused`) re-arms it. Resolves to the outcome, or
 * null when the set was already latched.
 */
export async function clickOpener(
  deps: { alreadySent: () => boolean; setSent: (sent: boolean) => void; onSendOpener: (text: string) => Promise<CardSendOutcome> },
  text: string,
): Promise<CardSendOutcome | null> {
  if (deps.alreadySent()) return null;
  deps.setSent(true);
  const outcome = await deps.onSendOpener(text);
  if (outcome === "refused") deps.setSent(false);
  return outcome;
}

/**
 * The sent latch after the chat beside the openers changes between busy and
 * idle. A standing set re-arms: the change means the send was picked up (busy)
 * or its turn ended (idle), and `busy` covers the turn itself. A once-only set
 * stays sent.
 */
export function latchAfterChatChange(input: { sent: boolean; standing: boolean; inFlight: boolean }): boolean {
  // A send still waiting on its receipt keeps the set latched through the
  // change, so a turn ending cannot unlock a click that has not settled.
  return input.standing && !input.inFlight ? false : input.sent;
}

/**
 * The sent latch once a click's send settles. A standing set re-arms (it is
 * the repeat case; `busy` keeps it disabled through the turn); a once-only set
 * keeps what the click left. Without this, a turn that went busy and idle
 * while the send was still in flight left the standing set disabled for good.
 */
export function latchAfterSettle(input: { sent: boolean; standing: boolean }): boolean {
  return input.standing ? false : input.sent;
}

/** Whether the opener buttons are disabled: after a send, and while the chat beside a standing set is busy. */
export function openersDisabled(input: { sent: boolean; busy: boolean }): boolean {
  return input.sent || input.busy;
}

export function ChatOpeners({
  openers,
  onSendOpener,
  standing,
}: {
  openers: string[];
  /** Send one opener as the person's message, marked with the place's landmark; "refused" re-arms the set. */
  onSendOpener: (text: string) => Promise<CardSendOutcome>;
  /** Standing shortcuts beside a started chat (the place page); absent, one send disables the set for good. */
  standing?: { busy: boolean };
}): ReactNode {
  const [sent, setSent] = useState(false);
  const [inFlight, setInFlight] = useState(false);
  // Read by a second click that lands before React re-renders with `sent`.
  const clickedRef = useRef(false);
  const busy = standing?.busy ?? false;
  const [seenBusy, setSeenBusy] = useState(busy);
  if (busy !== seenBusy) {
    setSeenBusy(busy);
    setSent(latchAfterChatChange({ sent, standing: standing !== undefined, inFlight }));
  }
  if (openers.length === 0) return null;
  const disabled = openersDisabled({ sent, busy });
  return (
    <div className="flex flex-col items-stretch gap-2 w-full max-w-md" data-testid="chat-openers">
      {openers.map((opener) => (
        <Button
          key={opener}
          intent="secondary"
          size="sm"
          className="text-left"
          disabled={disabled}
          onClick={() => {
            if (clickedRef.current) return;
            clickedRef.current = true;
            setInFlight(true);
            void clickOpener({ alreadySent: () => sent, setSent, onSendOpener }, opener)
              .finally(() => {
                clickedRef.current = false;
                setInFlight(false);
                setSent((current) => latchAfterSettle({ sent: current, standing: standing !== undefined }));
              });
          }}
        >
          {opener}
        </Button>
      ))}
    </div>
  );
}
