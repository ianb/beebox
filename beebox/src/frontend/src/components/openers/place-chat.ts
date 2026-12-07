/**
 * Whether the place page offers the place's openers ("Start something"), and
 * whether it offers a link to the place's own chat instead.
 *
 * The page is a card; it can sit beside a chat in this place, beside a chat
 * bound to another place, or outside any chat. A click on an opener sends it as
 * the person's message into the chat beside the page, so the page offers them
 * only where that chat is this place's chat (plan:landmark-arrival,
 * Track C, boxholder decisions a and b):
 *
 * - outside a chat there is nowhere to send, so nothing is offered;
 * - beside an unstarted chat in this place the chat already shows the same
 *   openers, so the page does not repeat them;
 * - beside a chat in another place, an opener would start this place's work in
 *   the other place's conversation, so the page offers a link to this place's
 *   chat instead.
 */

import type { ActivityReport, RecordOutcome } from "../../lib/activity/page-queue";
import { createContext } from "react";
import type { CardPress, CardSendOutcome } from "./card-send";

/**
 * The chat a card is shown beside, provided by the chat around its workspace
 * (the workspace panes and the transcript). A place page reads it for its
 * openers; any card's `{% button %}` reads it to send (plan:card-action-buttons).
 */
export interface PlaceChat {
  /** The chat's bound place: a logical landmark dir (`""` for the root), or null when it has none. */
  contextDir: string | null;
  /** The chat is showing its own openers now (unstarted, nothing sent yet). */
  showsOwnOpeners: boolean;
  /** The chat is working on a turn; the page's openers wait for it. */
  busy: boolean;
  /** Send a press from a card (a button, an opener) as the person's message, marked with its card. */
  sendFromCard: (press: CardPress) => Promise<CardSendOutcome>;
  /**
   * Record a card's log-button press in this chat's activity log and report
   * the box's answer (Track G). `no-chat` while the chat cannot send, the same
   * readiness a send checks, so a press during a conversation switch never
   * lands in the conversation being left.
   */
  logFromCard: (report: ActivityReport) => Promise<RecordOutcome | "no-chat">;
}

/** Null outside a chat (a standalone page such as the box screen). */
export const PlaceChatContext = createContext<PlaceChat | null>(null);

export interface StartSomething {
  /** The openers to show as "Start something"; empty hides the group. */
  openers: string[];
  /** Offer a link to this place's chat: the page sits beside another place's chat. */
  goToPlace: boolean;
}

/** `payloadDir` is the place's logical dir, the same form as the chat's `contextDir`. */
export function startSomething(input: { payloadDir: string; openers: string[]; chat: PlaceChat | null }): StartSomething {
  const { payloadDir, openers, chat } = input;
  if (chat === null) return { openers: [], goToPlace: false };
  if (chat.contextDir !== payloadDir) return { openers: [], goToPlace: true };
  if (chat.showsOwnOpeners) return { openers: [], goToPlace: false };
  return { openers, goToPlace: false };
}
