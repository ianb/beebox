/**
 * Per-thread token usage for a Codex chat run (plan:codex-chat-app-server,
 * Track 3).
 *
 * App-server reports usage only in `thread/tokenUsage/updated`, as a
 * thread-cumulative `total` after each model call. At the end of a thread's
 * turn the backend records the last total's delta against that thread's own
 * ledger rows: the parent under the parent thread id, each sub-agent under
 * its own thread id. A child's rows under the parent id would corrupt the
 * parent's next delta, since `totalCodexSessionUsage` sums by session id.
 */

import { randomUUID } from "node:crypto";
import {
  appendCodexTurnUsage,
  codexUsageDelta,
  codexUsageModel,
  totalCodexSessionUsage,
  type CodexTokenUsage,
} from "../../../core/codex-usage.js";
import { errorMessage } from "../../../shared/error-guards.js";

/** The ledger's `task` for a chat's own turns and for its sub-agents' turns. */
export type ChatUsageTask = "web-chat" | "web-chat-subagent";

export interface ThreadUsage {
  /** The latest cumulative total a thread reported. */
  note(threadId: string, total: CodexTokenUsage): void;
  /** Write the thread's turn since its last ledger row; nothing when it reported no usage. */
  record(threadId: string, task: ChatUsageTask): Promise<void>;
}

export function createThreadUsage(options: {
  boxRoot: string | null;
  /** The model the chat asked for; the ledger prefers the one Codex's rollout names. */
  requested: string | undefined;
  env: Record<string, string | undefined>;
}): ThreadUsage {
  const totals = new Map<string, CodexTokenUsage>();
  const warn = (text: string): void => { console.warn(`[codex-app-chat:usage] ${text}`); };
  return {
    note(threadId, total) {
      totals.set(threadId, total);
    },
    async record(threadId, task) {
      const total = totals.get(threadId);
      totals.delete(threadId);
      if (total === undefined || options.boxRoot === null) return;
      try {
        const previous = await totalCodexSessionUsage(options.boxRoot, threadId);
        await appendCodexTurnUsage(options.boxRoot, {
          sessionId: threadId,
          turnId: randomUUID(),
          task,
          timestamp: new Date().toISOString(),
          model: await codexUsageModel({ threadId, requested: options.requested, env: options.env, warn }),
          usage: codexUsageDelta(total, previous),
        });
      } catch (error) {
        warn(`Could not record token usage for thread ${threadId}: ${errorMessage(error)}`);
      }
    },
  };
}
