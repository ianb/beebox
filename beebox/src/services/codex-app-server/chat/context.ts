/**
 * The state one Codex app-server chat run shares between its modules
 * (plan:codex-chat-app-server, Track 3): the connection, the parent thread,
 * the parent turn in flight, and the notes waiting for the next parent turn.
 */

import type { ChatBackendStartOptions } from "../../claude-chat-types.js";
import type { ChatMessage } from "../../../core/chat/message-types.js";
import type { AppServerConnection } from "../transport.js";
import type { ChatTurn } from "./protocol.js";
import type { ThreadUsage } from "./thread-usage.js";

/**
 * How a parent turn ended: Codex completed it (its usage row was reserved
 * then, and `usageWritten` settles when it is written), or it was lost first.
 */
export type ParentTurnOutcome = { kind: "completed"; turn: ChatTurn; usageWritten: Promise<void> } | { kind: "lost" };

/**
 * One accepted message's parent turn. `send` creates it at once, so the run
 * owes it exactly one result from then on; turns run one at a time, chained.
 */
export interface ParentTurn {
  /** Known once `turn/start` answers. */
  turnId: string | null;
  /** The turn's result frame (its own or the loss path's) has gone out. */
  resultPublished: boolean;
  /** Stop was pressed after `turn/start` went out but before its answer; interrupt as soon as the id is known. */
  interruptRequested: boolean;
  /** Set while the input is being prepared (an image download): Stop then ends the turn at once, unstarted. */
  stopPreparing: (() => void) | null;
  /** Paths the parent's completed `fileChange` items touched, validated at the end. */
  changedPaths: Set<string>;
  ended: Promise<ParentTurnOutcome>;
  end(outcome: ParentTurnOutcome): void;
}

export function createParentTurn(): ParentTurn {
  let resolve: (outcome: ParentTurnOutcome) => void = () => {};
  const ended = new Promise<ParentTurnOutcome>((r) => { resolve = r; });
  return { turnId: null, resultPublished: false, interruptRequested: false, stopPreparing: null, changedPaths: new Set(), ended, end: (outcome) => { resolve(outcome); } };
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
  /** Accepted turns still owed their one result, in order (the running one first). */
  accepted: ParentTurn[];
  /** Sub-agents not yet settled; 0 before the thread starts. */
  liveChildren(): number;
  /**
   * Stop ended a turn and no sub-agent is live: close admission now, before
   * the turn's result goes out, so nothing more is sent into a run that is
   * about to close (`run.ts`, `afterStop`).
   */
  closeForStop(): void;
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

/** Publish a turn's one result; a turn that already has one gets nothing more. */
export function publishTurnResult(run: ChatRunContext, { turn, message }: { turn: ParentTurn; message: ChatMessage }): void {
  if (turn.resultPublished) return;
  turn.resultPublished = true;
  run.accepted = run.accepted.filter((accepted) => accepted !== turn);
  run.publish(message);
}
