/**
 * The state one Codex app-server chat run shares between its modules
 * (plan:codex-chat-app-server, Track 3): the connection, the parent thread,
 * the parent turn in flight, and the notes waiting for the next parent turn.
 */

import type { ChatBackendStartOptions } from "../../claude-chat-types.js";
import type { ChatMessage } from "../../../core/chat/message-types.js";
import type { AppServerConnection } from "../transport.js";
import type { ChatTurn } from "./protocol.js";
import type { CodexTokenUsage } from "../../../core/codex-usage.js";
import type { ThreadUsage } from "./thread-usage.js";

/** How a parent turn ended: Codex completed it (with the usage total taken then), or it was lost or stopped first. */
export type ParentTurnOutcome = { kind: "completed"; turn: ChatTurn; total: CodexTokenUsage | null } | { kind: "lost" };

/** The parent turn in flight. Only one runs at a time: `send` chains turns. */
export interface ParentTurn {
  /** Known once `turn/start` answers. */
  turnId: string | null;
  /** The turn's result frame (its own or the loss path's) has gone out. */
  resultPublished: boolean;
  /** Stop was pressed before the turn id was known; interrupt as soon as it is. */
  interruptRequested: boolean;
  /** Paths the parent's completed `fileChange` items touched, validated at the end. */
  changedPaths: Set<string>;
  ended: Promise<ParentTurnOutcome>;
  end(outcome: ParentTurnOutcome): void;
}

export function createParentTurn(): ParentTurn {
  let resolve: (outcome: ParentTurnOutcome) => void = () => {};
  const ended = new Promise<ParentTurnOutcome>((r) => { resolve = r; });
  return { turnId: null, resultPublished: false, interruptRequested: false, changedPaths: new Set(), ended, end: (outcome) => { resolve(outcome); } };
}

export interface ChatRunContext {
  readonly opts: ChatBackendStartOptions;
  /** Publish to the run's messages; dropped once the run has ended. */
  publish(message: ChatMessage): void;
  connection: AppServerConnection | null;
  /** The parent thread id: the chat's session id. Empty until the thread starts. */
  threadId: string;
  boxRoot: string | null;
  usage: ThreadUsage | null;
  activeTurn: ParentTurn | null;
  /**
   * Text prepended to the next parent `turn/start` input (the wake turn's or
   * the person's next message's). In memory: an eviction before that turn
   * loses it, and the turn then sees only Codex's own sub-agent notification.
   */
  pendingNotes: string[];
  /** The last non-retried `error` notification per thread, for a turn that fails without one. */
  lastErrors: Map<string, string>;
  /**
   * The last parent turn Codex ended `interrupted`. A command that turn
   * started can still finish afterwards; its item is expected, not a stray.
   */
  interruptedTurnId: string | null;
  /** The run is ending or has ended; nothing more is published or started. */
  terminated: boolean;
  /** How long `turn/start` or `turn/interrupt` may go unanswered before the connection counts as lost. */
  readonly controlTimeoutMs: number;
}
