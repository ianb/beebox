/**
 * Which job type a recorded turn counts as. The rule reads only what the
 * record shows, never what the message seems to mean, and the first line that
 * fits wins:
 *
 * 1. Spoken, and the box showed no words back: `voice-memo`.
 * 2. Spoken: `voice-chat`.
 * 3. The chat had been quiet for an hour or more: `chat-resume`. The model's
 *    cache lasts an hour, so this is the turn that pays for a cold chat.
 * 4. The box committed a change: `chat-save`.
 * 5. The box changed nothing and used one to five tools: `chat-lookup`.
 * 6. Anything else, answered from the conversation alone or after a long look: `chat-reason`.
 */

import type { JobType } from "../../types.js";

const CACHE_LIFE_MS = 60 * 60_000;
const LOOKUP_TOOLS = 5;

export interface JobEvidence {
  message: string;
  reply: string;
  toolCount: number;
  changedFiles: number;
  /** Milliseconds since the chat's previous turn ended; null for a first turn. */
  quietMs: number | null;
}

export function jobTypeOf({ message, reply, toolCount, changedFiles, quietMs }: JobEvidence): JobType {
  if (message.startsWith("<speech")) return reply === "" ? "voice-memo" : "voice-chat";
  if (quietMs !== null && quietMs >= CACHE_LIFE_MS) return "chat-resume";
  if (changedFiles > 0) return "chat-save";
  return toolCount >= 1 && toolCount <= LOOKUP_TOOLS ? "chat-lookup" : "chat-reason";
}
