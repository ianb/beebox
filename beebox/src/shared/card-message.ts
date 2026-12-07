/**
 * Reading `<card-message ref="…">text</card-message>`, the marker a card
 * button's press or an opener puts inside a `<typed>` message
 * (plan:card-action-buttons; written by the frontend's `chat-assemble.ts`).
 * The text and the ref are XML-escaped on the wire; these readers decode them.
 *
 * Shared by the transcript (which shows the words and a link back to the
 * card), the Resend of an undelivered press (which sends it again as a card
 * message), and the plain-text readers that title chats and print transcripts.
 */

import { decodeXmlAttr } from "./self-note.js";

/**
 * One marker anywhere in a text: group 1 is the attribute text, group 2 the
 * escaped words. The words are XML-escaped, so they hold no `<`: a body that
 * does is not one marker.
 */
export const CARD_MESSAGE_PATTERN = /<card-message\b([^>]*)>([^<]*)<\/card-message>/g;

const REF_ATTR = /\bref="([^"]*)"/;

export interface CardMessage {
  /** The card's box path, as sent (a leading `/`). */
  ref: string;
  /** The words, decoded. */
  text: string;
}

/** A marker's parts from its attribute text and escaped body (the two groups of `CARD_MESSAGE_PATTERN`). */
export function cardMessageParts(attrs: string, body: string): CardMessage {
  return { ref: decodeXmlAttr(REF_ATTR.exec(attrs)?.[1] ?? ""), text: decodeXmlAttr(body) };
}

/**
 * The marker when it is the whole of `body` (surrounding whitespace aside), or
 * null. A message that mentions a marker inside other words is not a press.
 */
export function wholeCardMessage(body: string): CardMessage | null {
  const match = /^\s*<card-message\b([^>]*)>([^<]*)<\/card-message>\s*$/.exec(body);
  if (match === null) return null;
  return cardMessageParts(match[1] ?? "", match[2] ?? "");
}

/** Replace each marker with its decoded words, for a reader that wants plain human text. */
export function unwrapCardMessages(text: string): string {
  return text.replace(CARD_MESSAGE_PATTERN, (whole) => wholeCardMessage(whole)?.text ?? whole);
}
