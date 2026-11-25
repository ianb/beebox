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
  /** Take the thread's latest total at the end of its turn; null when it reported none since. */
  take(threadId: string): CodexTokenUsage | null;
  /**
   * Write the turn's row: `total` against the thread's ledger rows so far.
   * Rows of one thread are written one at a time, so two turns ending close
   * together cannot both read the same previous total.
   */
  record(row: { threadId: string; task: ChatUsageTask; total: CodexTokenUsage | null }): Promise<void>;
  /** Settles once every row reserved so far is written; a run's teardown waits on it before the thread can resume. */
  idle(): Promise<void>;
}

export function createThreadUsage(options: {
  boxRoot: string | null;
  /** The model the chat asked for; the ledger prefers the one Codex's rollout names. */
  requested: string | undefined;
  env: Record<string, string | undefined>;
}): ThreadUsage {
  const totals = new Map<string, CodexTokenUsage>();
  const writes = new Map<string, Promise<void>>();
  const warn = (text: string): void => { console.warn(`[codex-app-chat:usage] ${text}`); };
  const write = async ({ threadId, task, total }: { threadId: string; task: ChatUsageTask; total: CodexTokenUsage }): Promise<void> => {
    if (options.boxRoot === null) return;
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
  };
  return {
    note(threadId, total) {
      totals.set(threadId, total);
    },
    take(threadId) {
      const total = totals.get(threadId) ?? null;
      totals.delete(threadId);
      return total;
    },
    record({ threadId, task, total }) {
      if (total === null) return Promise.resolve();
      const next = (writes.get(threadId) ?? Promise.resolve()).then(() => write({ threadId, task, total }));
      writes.set(threadId, next);
      return next;
    },
    async idle() {
      await Promise.allSettled([...writes.values()]);
    },
  };
}
