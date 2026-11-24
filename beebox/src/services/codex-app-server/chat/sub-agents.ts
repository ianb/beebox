/**
 * Codex sub-agent tracker (Track 2 of plan:codex-chat-app-server).
 *
 * A pure state machine over app-server notifications: it derives which child
 * threads of one parent thread are live and yields beebox `task` and
 * `task-level` messages for them. App-server sends no "has running
 * sub-agents" signal, so this is where beebox learns it.
 *
 * - A parent `item/completed` whose item is a `spawnAgent` collab call sent by
 *   the parent registers each receiver as a *direct* child. Multi-agent v2
 *   models report the spawn instead as a `subAgentActivity` item of kind
 *   `started` naming the child (its prompt is encrypted, so the strip shows
 *   the agent's path name); that registers a direct child the same way.
 * - A `turn/started` on an unknown thread whose `rootTurnId` is a parent turn
 *   registers that thread as a *descendant* (a grandchild also matches, since
 *   `rootTurnId` is the first turn of the chain). A descendant is live but
 *   not wake-eligible; it becomes direct only when a parent spawn names it.
 * - A child's native end is its own `turn/completed` for the turn it is
 *   running. The tracker reports it and does not settle: the owner (the chat
 *   backend) validates the turn and then calls `settle`, which emits the one
 *   terminal edge. `thread/status/changed` is ignored: the probe shows a
 *   child going `idle` before its `turn/completed`.
 *
 * No I/O: the clock and the message id generator are injected.
 */

import type { ChatMessageTask, ChatMessageTaskLevel, LiveTaskEntry, TaskEvent } from "../../../core/chat/message-types.js";
import { assertNever, invariant } from "../../../shared/invariant.js";

/** `TurnStatus` of the pinned app-server protocol. */
export type AppServerTurnStatus = "completed" | "interrupted" | "failed" | "inProgress";

/** The `Turn` fields the tracker reads. */
export interface TrackedTurn {
  id: string;
  /** First turn of the chain of work that led to this turn; null in older history. */
  rootTurnId: string | null;
  status: AppServerTurnStatus;
}

/** A `collabAgentToolCall` thread item, reduced to the fields the tracker reads. */
export interface CollabAgentToolCallItem {
  type: "collabAgentToolCall";
  /** `CollabAgentTool`; only `spawnAgent` registers children. */
  tool: string;
  senderThreadId: string;
  receiverThreadIds: readonly string[];
  prompt: string | null;
}

/** A `subAgentActivity` thread item (multi-agent v2), reduced to the fields the tracker reads. */
export interface SubAgentActivityItem {
  type: "subAgentActivity";
  kind: "started" | "interacted" | "interrupted" | "completed";
  agentThreadId: string;
  /** The agent's path, such as `/root/build_view`. */
  agentPath: string;
}

/** Any other thread item: only its completion matters (as child progress). */
export interface OtherThreadItem {
  type: string;
}

export type SubAgentItem = CollabAgentToolCallItem | SubAgentActivityItem | OtherThreadItem;

/**
 * The notifications the tracker accepts, as `{ method, params }` after parsing.
 * `thread/status/changed` is accepted so the owner can forward every child
 * notification, and always yields nothing.
 */
export type SubAgentNotification =
  | { method: "thread/status/changed"; params: { threadId: string; status: { type: string } } }
  | { method: "turn/started"; params: { threadId: string; turn: TrackedTurn } }
  | { method: "turn/completed"; params: { threadId: string; turn: TrackedTurn } }
  | {
      method: "item/completed";
      params: { threadId: string; turnId: string; item: SubAgentItem };
    };

/** Terminal task status a child settles with. */
export type SubAgentFinalStatus = "completed" | "failed" | "stopped";

/** A child turn's native end, reported to the owner, which later calls `settle`. */
export interface SubAgentNativeEnd {
  threadId: string;
  turnId: string;
  status: SubAgentFinalStatus;
  /** True for a direct child of the parent; only these may wake the parent. */
  direct: boolean;
}

export type SubAgentMessage = ChatMessageTask | ChatMessageTaskLevel;

/** What one notification produced. */
export interface SubAgentStep {
  messages: SubAgentMessage[];
  /** Set when this notification ended the child's current turn. */
  nativeEnd: SubAgentNativeEnd | null;
}

export interface SubAgentSettleOptions {
  threadId: string;
  /** The turn the native end reported. */
  turnId: string;
  /** Final status; may differ from the native one (validation failure → `failed`). */
  status: SubAgentFinalStatus;
  summary?: string;
}

export interface SubAgentSettleResult {
  /** False when the child started a newer turn since the native end; it stays live. */
  settled: boolean;
  messages: SubAgentMessage[];
}

export interface SubAgentTracker {
  handle(notification: SubAgentNotification): SubAgentStep;
  settle(options: SubAgentSettleOptions): SubAgentSettleResult;
  /** Children not yet settled: running, or ended and awaiting their settle. */
  liveCount(): number;
}

export interface SubAgentTrackerOptions {
  parentThreadId: string;
  /** Milliseconds clock for progress throttling. */
  now: () => number;
  /** Message `uuid` generator. */
  newId: () => string;
}

/** Fallback label when no spawn prompt is known. */
const SUB_AGENT_FALLBACK_LABEL = "Codex sub-agent";
/** At most one `progress` event per child per this many milliseconds. */
const SUB_AGENT_PROGRESS_INTERVAL_MS = 30_000;
const LABEL_MAX_CHARS = 80;

/** A `turn/completed` reported a turn still in progress. */
class UnexpectedTurnStatusError extends Error {
  readonly threadId: string;
  readonly turnId: string;

  constructor(options: { threadId: string; turnId: string }) {
    super(`Codex app-server reported turn ${options.turnId} of thread ${options.threadId} completed while inProgress`);
    this.name = "UnexpectedTurnStatusError";
    this.threadId = options.threadId;
    this.turnId = options.turnId;
  }
}

/**
 * `running`: live, current turn not ended. `ended`: native end reported, still
 * live until `settle`. `settled`: not live; a new turn reopens it.
 */
type ChildPhase = "running" | "ended" | "settled";

interface ChildState {
  direct: boolean;
  description: string;
  /** Turn the child is running or last ran; null before its first `turn/started`. */
  turnId: string | null;
  phase: ChildPhase;
  lastProgressAt: number | null;
}

/** The strip label: first non-blank line of the spawn prompt, cut to 80 characters. */
function subAgentLabel(prompt: string | null): string {
  const line = (prompt ?? "")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l !== "");
  if (line === undefined) return SUB_AGENT_FALLBACK_LABEL;
  return Array.from(line).slice(0, LABEL_MAX_CHARS).join("");
}

/** The label for a v2 spawn: the last segment of the agent's path (`/root/build_view` → `build view`). */
function agentPathLabel(agentPath: string): string {
  const name = agentPath.split("/").findLast((segment) => segment !== "")?.replaceAll("_", " ").trim();
  return name === undefined || name === "" ? SUB_AGENT_FALLBACK_LABEL : subAgentLabel(name);
}

function finalStatus(params: { threadId: string; turn: TrackedTurn }): SubAgentFinalStatus {
  const { status } = params.turn;
  switch (status) {
    case "completed":
      return "completed";
    case "failed":
      return "failed";
    case "interrupted":
      return "stopped";
    case "inProgress":
      throw new UnexpectedTurnStatusError({ threadId: params.threadId, turnId: params.turn.id });
    default:
      return assertNever(status);
  }
}

export function trackSubAgents(options: SubAgentTrackerOptions): SubAgentTracker {
  const { parentThreadId, now, newId } = options;
  /** Insertion order is registration order, which is the level's order. */
  const children = new Map<string, ChildState>();
  const parentTurnIds = new Set<string>();

  const task = (event: TaskEvent): ChatMessageTask => ({
    type: "task",
    session_id: parentThreadId,
    uuid: newId(),
    task: event,
  });
  const level = (): ChatMessageTaskLevel => {
    const tasks: LiveTaskEntry[] = [];
    for (const [taskId, child] of children) {
      if (child.phase !== "settled") tasks.push({ taskId, description: child.description });
    }
    return { type: "task-level", session_id: parentThreadId, uuid: newId(), tasks };
  };
  const step = (messages: SubAgentMessage[]): SubAgentStep => ({ messages, nativeEnd: null });

  function register(threadId: string, child: ChildState): SubAgentMessage[] {
    children.set(threadId, child);
    return [task({ phase: "started", taskId: threadId, description: child.description, status: "running" }), level()];
  }

  function onSpawn(item: CollabAgentToolCallItem): SubAgentMessage[] {
    if (item.tool !== "spawnAgent" || item.senderThreadId !== parentThreadId) return [];
    return registerDirect(item.receiverThreadIds, subAgentLabel(item.prompt));
  }

  function registerDirect(threadIds: readonly string[], description: string): SubAgentMessage[] {
    const messages: SubAgentMessage[] = [];
    let relabeled = false;
    for (const threadId of threadIds) {
      const known = children.get(threadId);
      if (known === undefined) {
        messages.push(...register(threadId, { direct: true, description, turnId: null, phase: "running", lastProgressAt: null }));
      } else if (!known.direct) {
        // A descendant seen first (its turn/started raced the spawn item) is
        // now known to be the parent's own child.
        known.direct = true;
        known.description = description;
        relabeled ||= known.phase !== "settled";
      }
    }
    if (relabeled) messages.push(level());
    return messages;
  }

  function onTurnStarted(threadId: string, turn: TrackedTurn): SubAgentMessage[] {
    if (threadId === parentThreadId) {
      parentTurnIds.add(turn.id);
      return [];
    }
    const child = children.get(threadId);
    if (child === undefined) {
      if (turn.rootTurnId === null || !parentTurnIds.has(turn.rootTurnId)) return [];
      return register(threadId, {
        direct: false,
        description: SUB_AGENT_FALLBACK_LABEL,
        turnId: turn.id,
        phase: "running",
        lastProgressAt: null,
      });
    }
    const wasSettled = child.phase === "settled";
    child.turnId = turn.id;
    child.phase = "running";
    if (!wasSettled) return [];
    return [task({ phase: "started", taskId: threadId, description: child.description, status: "running" }), level()];
  }

  function onTurnCompleted(params: { threadId: string; turn: TrackedTurn }): SubAgentStep {
    const child = children.get(params.threadId);
    // The parent's own turns, unknown threads, and a late completion for an
    // earlier turn of a child that has moved on are not native ends.
    if (child === undefined || child.phase !== "running" || child.turnId !== params.turn.id) return step([]);
    const status = finalStatus(params);
    child.phase = "ended";
    return {
      messages: [],
      nativeEnd: { threadId: params.threadId, turnId: params.turn.id, status, direct: child.direct },
    };
  }

  function onParentItem(item: SubAgentItem): SubAgentMessage[] {
    if ("receiverThreadIds" in item) return onSpawn(item);
    if ("agentThreadId" in item && item.kind === "started") return registerDirect([item.agentThreadId], agentPathLabel(item.agentPath));
    return [];
  }

  function onItemCompleted(threadId: string, item: SubAgentItem): SubAgentMessage[] {
    if (threadId === parentThreadId) return onParentItem(item);
    const child = children.get(threadId);
    if (child === undefined || child.phase === "settled") return [];
    const at = now();
    if (child.lastProgressAt !== null && at - child.lastProgressAt < SUB_AGENT_PROGRESS_INTERVAL_MS) return [];
    child.lastProgressAt = at;
    return [task({ phase: "progress", taskId: threadId, description: child.description })];
  }

  return {
    handle(notification: SubAgentNotification): SubAgentStep {
      switch (notification.method) {
        case "thread/status/changed":
          // Not a settle signal: a child reports `idle` before its turn/completed.
          return step([]);
        case "turn/started":
          return step(onTurnStarted(notification.params.threadId, notification.params.turn));
        case "turn/completed":
          return onTurnCompleted(notification.params);
        case "item/completed":
          return step(onItemCompleted(notification.params.threadId, notification.params.item));
        default:
          return assertNever(notification);
      }
    },

    liveCount(): number {
      let live = 0;
      for (const child of children.values()) if (child.phase !== "settled") live += 1;
      return live;
    },

    settle({ threadId, turnId, status, summary }: SubAgentSettleOptions): SubAgentSettleResult {
      const child = children.get(threadId);
      invariant(child !== undefined, `settle for an unknown sub-agent ${threadId}`);
      if (child.turnId !== turnId) return { settled: false, messages: [] };
      invariant(child.phase === "ended", `settle for sub-agent ${threadId} turn ${turnId} in phase ${child.phase}`);
      child.phase = "settled";
      const event: TaskEvent = { phase: "settled", taskId: threadId, description: child.description, status };
      if (summary !== undefined) event.summary = summary;
      return { settled: true, messages: [task(event), level()] };
    },
  };
}
