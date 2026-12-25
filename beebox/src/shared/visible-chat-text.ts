/**
 * The words the chat page shows for a piece of the agent's text, whole or still
 * arriving. It follows `groupIntoParts` in
 * `src/frontend/src/components/chat/assistant-parts.ts`: prose, speech and
 * callouts show; an `<ack>` is a chip and not words. The chat's own setting to
 * hide prose is not considered.
 */

import { stripChatAppTags } from "./chat-tags.js";
import { stripPersonaShells } from "./persona-tags.js";

const HIDDEN = [
  /<ack\b[^>]*?(?:\/\s*>|>[\S\s]*?(?:<\/ack\s*>|$))/gi,
  // The chat page also reads an ack written with its kind as the tag name.
  /<(created|appended|edited|todo-added|todo-completed|no-response)(?=[\s/>])[^>]*?(?:\/\s*>|>[\S\s]*?(?:<\/\1\s*>|$))/gi,
  /<(instructions|schedule)\b[^>]*>[\S\s]*?(?:<\/\1\s*>|$)/gi,
];
const SHELLS = /<\/?(?:speech|callout|cancel-schedule)\b[^>]*>/gi;
/** A tag still arriving: `<spee` with no `>` yet. */
const UNFINISHED_TAG = /<\/?[a-z][^<>]*$|<$/i;

export function visibleText(raw: string): string {
  let text = stripPersonaShells(stripChatAppTags(raw));
  for (const hidden of HIDDEN) text = text.replace(hidden, "");
  return text.replace(SHELLS, "").replace(UNFINISHED_TAG, "").trim();
}
