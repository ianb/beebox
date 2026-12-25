/**
 * Condenses large chats that have gone quiet, while their prompt cache is still
 * warm (Track 3 of plan:fast-cheap-box). Only the model's working copy gets
 * shorter; the transcript keeps every message.
 *
 * The registry owns one of these, outside its entries, which it drops after ten
 * idle minutes. It is held in memory: after a restart a chat is condensed again
 * only once it has had another turn. At most one condense runs at a time.
 *
 * A condense and a chat's own run must never hold one engine session together:
 * each would write its own continuation. So a run first calls `end`, which
 * settles when the condense's process has exited. Stopped at any point, a
 * condense leaves the session either as it was or fully condensed: Claude Code
 * writes the marker and the summary in one append (checked on 2.1.357).
 */

import type { ChatBackend } from "../../../../services/claude-chat-types.js";
import { errorMessage } from "../../../../shared/error-guards.js";
import { makeLog } from "../log.js";
import type { ChatSessionOptions } from "../options.js";
import type { ContextSize } from "../context-size.js";
import { condenseDue, type QuietChat } from "./due.js";
import { condenseChat } from "./run.js";

const log = makeLog("ChatCondense");

interface Running {
  sessionId: string;
  stop: AbortController;
  /** Settles when the process is gone. Never rejects. */
  ended: Promise<void>;
}

export class QuietChatCondenser {
  private readonly chats = new Map<string, QuietChat>();
  private running: Running | null = null;
  private readonly opts: {
    boxRoot: string;
    backend: ChatBackend;
    now: () => number;
    sessionOptions: (sessionId: string) => ChatSessionOptions;
    /** Something runs, waits on, or is deleting this chat. */
    inUse: (sessionId: string) => boolean;
  };

  constructor(opts: QuietChatCondenser["opts"]) {
    this.opts = opts;
  }

  /** The chat called its model, or was compacted, just now. */
  note(sessionId: string, { size, model }: { size: ContextSize; model: string | null }): void {
    this.chats.set(sessionId, { ...size, model, lastCallAt: this.opts.now() });
  }

  /** Start condensing the chat that has waited longest, if one is due. */
  sweep(): void {
    const due: [string, QuietChat][] = [];
    for (const [sessionId, chat] of this.chats) {
      const verdict = condenseDue(chat, { now: this.opts.now(), inUse: this.opts.inUse(sessionId) });
      if (verdict.due) {
        due.push([sessionId, chat]);
      } else if (verdict.reason !== "recent" && verdict.reason !== "in-use") {
        this.chats.delete(sessionId);
        if (verdict.reason === "cache-expired") log("skip", `${sessionId} was not condensed before its cache expired`);
      }
    }
    const [next] = due.toSorted(([, a], [, b]) => a.lastCallAt - b.lastCallAt);
    if (next !== undefined && this.running === null && this.opts.backend.compact !== undefined) this.start(...next);
  }

  private start(sessionId: string, { model }: QuietChat): void {
    // One attempt for each quiet spell; the chat's next turn notes it again.
    this.chats.delete(sessionId);
    const { boxRoot, backend, sessionOptions } = this.opts;
    const stop = new AbortController();
    const ended = condenseChat({ boxRoot, backend, sessionOptions: sessionOptions(sessionId), sessionId, model, signal: stop.signal }).then(
      (outcome) => {
        if (outcome.kind === "compacted") log("done", `${sessionId}: ${String(outcome.beforeTokens)} tokens, now ${String(outcome.afterTokens ?? "unknown")}`);
        else if (stop.signal.aborted) log("stopped", `${sessionId} was needed or the server is stopping; it keeps its full memory`);
        else console.warn(`[ChatCondense] ${sessionId} was not condensed and keeps its full memory: ${outcome.detail}`);
      },
      (e: unknown) => { console.warn(`[ChatCondense] ${sessionId} was not condensed and keeps its full memory: ${errorMessage(e)}`); },
    ).finally(() => { this.running = null; });
    this.running = { sessionId, stop, ended };
  }

  /** End this chat's condense, if one is running, and wait until its process has exited. */
  async end(sessionId: string): Promise<void> {
    if (this.running?.sessionId === sessionId) await this.endAll();
  }

  /** The chat is being deleted. */
  async forget(sessionId: string): Promise<void> {
    this.chats.delete(sessionId);
    await this.end(sessionId);
  }

  async endAll(): Promise<void> {
    this.running?.stop.abort();
    await this.running?.ended;
  }
}
