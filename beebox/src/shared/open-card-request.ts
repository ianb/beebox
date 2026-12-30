/**
 * Wire shapes for `bbx chat open` (`plan:agent-open-card`): the chat agent
 * asks the person's live chat client to open an existing card beside the chat.
 *
 * The CLI posts a request to `/api/chat/open/request`; the server broadcasts a
 * transient `open-card-request` bus event; the tab holding that chat
 * session acks, opens the card, and answers on `/api/chat/open/:requestId`.
 */

import { z } from "zod";
import { CHAT_CHANNELS } from "./chat-channel.js";

/** Longest reason shown under an opened card. One line in a pane. */
export const OPEN_REASON_MAX_CHARS = 200;

/**
 * Where the card landed. `beside-chat`: the workspace's desktop layout, the
 * card in a pane next to the conversation. `foreground`: the phone layout,
 * the card in front of the conversation. `full-screen`: the desktop layout with
 * the card alone, because the target asked for it (`?full=1`) or a card already
 * filled the screen.
 */
const OPEN_PLACEMENTS = ["beside-chat", "foreground", "full-screen"] as const;
const placementSchema = z.enum(OPEN_PLACEMENTS);
export type OpenPlacement = (typeof OPEN_PLACEMENTS)[number];

export function isOpenPlacement(value: unknown): value is OpenPlacement {
  return placementSchema.safeParse(value).success;
}

const PLACEMENT_TEXT: Record<OpenPlacement, string> = {
  "beside-chat": "beside the chat",
  foreground: "in front of the chat",
  "full-screen": "full screen",
};

/** A reason as shown: one line, trimmed. Empty means none was given. */
export function normalizeOpenReason(raw: string): string {
  return raw.replaceAll(/\s+/g, " ").trim();
}

const openCardShownSchema = z
  .object({
    shown: z.literal(true),
    placement: placementSchema,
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

/**
 * What `bbx chat open` prints when a client confirmed the open. The chat
 * reads these lines back out of the tool result (`parseCardOpenResult`) to show
 * the open as its own row in the reply, so the two must agree.
 */
export function formatCardOpenResult(shown: { target: string; placement: OpenPlacement; channel: string; why: string }): string {
  return `shown ${PLACEMENT_TEXT[shown.placement]}: ${shown.target} (${shown.channel})\nwhy: ${shown.why}`;
}

/** A confirmed open, read from a tool result; null when the text is not one. */
export function parseCardOpenResult(text: string): { target: string; why: string } | null {
  const shown = /^shown (?:beside the chat|in front of the chat|full screen): (.+) \([\w-]+\)$/m.exec(text);
  const why = /^why: (.+)$/m.exec(text);
  if (shown?.[1] === undefined || why?.[1] === undefined) return null;
  return { target: shown[1], why: why[1].trim() };
}
