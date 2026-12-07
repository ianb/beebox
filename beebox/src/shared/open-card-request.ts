/**
 * Wire shapes for `bbx chat open` (`plan:agent-open-card`): the chat agent
 * asks the person's live chat client to open an existing card beside the chat.
 *
 * The CLI posts a request to `/api/chat/open/request`; the server broadcasts a
 * transient `open-card-request` bus event; the visible tab holding that chat
 * session acks, opens the card, and answers on `/api/chat/open/:requestId`.
 */

import { z } from "zod";
import { CHAT_CHANNELS } from "./chat-channel.js";

/** Longest reason shown above an opened card. One line in a pane. */
export const OPEN_REASON_MAX_CHARS = 200;

/**
 * Where the card landed. `beside-chat`: the workspace's desktop layout, the
 * card in a pane next to the conversation. `foreground`: the phone layout,
 * the card in front of the conversation.
 */
export const OPEN_PLACEMENTS = ["beside-chat", "foreground"] as const;
export type OpenPlacement = (typeof OPEN_PLACEMENTS)[number];

/** A reason as shown: one line, trimmed. Empty means none was given. */
export function normalizeOpenReason(raw: string): string {
  return raw.replaceAll(/\s+/g, " ").trim();
}

export const openCardShownSchema = z
  .object({
    shown: z.literal(true),
    placement: z.enum(OPEN_PLACEMENTS),
    channel: z.enum(CHAT_CHANNELS),
  })
  .strict();

export const openCardAnswerSchema = z.union([
  z.object({ ack: z.literal(true) }).strict(),
  openCardShownSchema,
  z.object({ failed: z.string().min(1).max(500) }).strict(),
]);

export type OpenCardAnswer = z.infer<typeof openCardAnswerSchema>;
export type OpenCardShown = z.infer<typeof openCardShownSchema>;
