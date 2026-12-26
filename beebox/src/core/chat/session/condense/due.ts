/** When a quiet chat is worth condensing (Track 3 of plan:fast-cheap-box). */

import { isThirdPartyModel } from "../../../../shared/agent-models.js";

/** The state of a chat's prompt cache, as its last model call left it. */
export interface QuietChat {
  /** When the chat last called the model, which is when its cache was last read or written. */
  lastCallAt: number;
  contextTokens: number;
  /** The cache was written for five minutes, not an hour. */
  shortCache: boolean;
  /** The model its run was started on. The cache belongs to that model. */
  model: string | null;
}

const MINUTE_MS = 60_000;

/** Late, so a chat the person comes back to within the hour is rarely condensed for nothing. */
export const CONDENSE_AFTER_MS = 50 * MINUTE_MS;
/** The cache lives 60 minutes. This leaves time for the call to start before then. */
export const CONDENSE_BEFORE_MS = 55 * MINUTE_MS;

/**
 * The smallest context worth condensing. For each 100,000 tokens on Opus,
 * condensing costs about $0.02 to read them from the warm cache, plus about
 * $0.02 for the summary. If the chat goes on after the hour, not condensing
 * costs $0.80 to write them to the cache again. The next turn writes about
 * 22,000 tokens ($0.18) in either case, so a small chat has little to save.
 */
export const CONDENSE_MIN_TOKENS = 100_000;

export type NotDue =
  /** Too small to pay for itself. */
  | "small"
  /** Another provider answers for this model, with a cache of its own rules. */
  | "other-provider"
  | "short-cache"
  | "cache-expired"
  /** These two can change with no new turn; the others cannot. */
  | "recent"
  | "in-use";

export function condenseDue(chat: QuietChat, { now, inUse }: { now: number; inUse: boolean }): { due: true } | { due: false; reason: NotDue } {
  const quietMs = now - chat.lastCallAt;
  if (chat.contextTokens < CONDENSE_MIN_TOKENS) return { due: false, reason: "small" };
  if (isThirdPartyModel(chat.model)) return { due: false, reason: "other-provider" };
  if (chat.shortCache) return { due: false, reason: "short-cache" };
  if (quietMs < CONDENSE_AFTER_MS) return { due: false, reason: "recent" };
  if (quietMs > CONDENSE_BEFORE_MS) return { due: false, reason: "cache-expired" };
  if (inUse) return { due: false, reason: "in-use" };
  return { due: true };
}
