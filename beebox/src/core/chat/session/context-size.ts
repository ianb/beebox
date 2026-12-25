/**
 * How much of a chat its model holds, read from a run's raw messages: the
 * prompt of the main agent's last call, cached parts included. A turn's totals
 * (`.beebox/turns.jsonl`) add up every call, so they say what it cost instead.
 */

import type { ChatBackendMessage } from "../../../services/claude-chat-types.js";
import { claudeCallTokens, claudeUsageSchema, SYNTHETIC_MODEL } from "../../claude-usage.js";

export interface ContextSize {
  contextTokens: number;
  shortCache: boolean;
}

/** What a run reports each time the model was called, or its session compacted. */
export interface ContextReport {
  size: ContextSize;
  model: string | null;
  /** False once the run's process has ended. */
  isOpen: () => boolean;
}

/** The context as this message leaves it, or null when the message does not say. Only Claude's messages do. */
export function contextAfter(msg: ChatBackendMessage): ContextSize | null {
  if ("provider" in msg) return null;
  if (msg.type === "system" && msg.subtype === "compact_boundary") {
    return { contextTokens: msg.compact_metadata.post_tokens ?? 0, shortCache: false };
  }
  if (msg.type !== "assistant" || msg.parent_tool_use_id !== null || msg.message.model === SYNTHETIC_MODEL) return null;
  const usage = claudeUsageSchema.safeParse(msg.message.usage);
  if (!usage.success) return null;
  const { input, cacheRead, cacheWrite5m, cacheWrite1h } = claudeCallTokens(usage.data);
  return { contextTokens: input + cacheRead + cacheWrite5m + cacheWrite1h, shortCache: cacheWrite5m > 0 && cacheWrite1h === 0 };
}
