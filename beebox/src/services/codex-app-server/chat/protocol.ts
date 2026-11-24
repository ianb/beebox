/**
 * Narrow parsers for the app-server frames the chat backend reads
 * (plan:codex-chat-app-server, Track 1), and the shapes it writes.
 *
 * Field names and types follow the definitions `codex app-server
 * generate-ts` emits for the pinned binary (`v2/ThreadStartParams.ts`,
 * `v2/TurnStartParams.ts`, `v2/UserInput.ts`, `v2/Turn.ts`, `v2/ThreadItem.ts`,
 * `v2/ThreadTokenUsage.ts`, `v2/ErrorNotification.ts`). Only the fields the
 * backend uses are parsed. A consumed frame that does not parse is a protocol
 * break: the caller treats it as transport loss.
 */

import { z } from "zod";
import type { CodexTokenUsage } from "../../../core/codex-usage.js";
import { assertNever } from "../../../shared/invariant.js";
import type { CollabAgentToolCallItem, SubAgentActivityItem, SubAgentItem, SubAgentNotification, TrackedTurn } from "./sub-agents.js";

/** `UserInput` entries the backend sends: text and local images. */
export type AppServerUserInput =
  | { type: "text"; text: string; text_elements: never[] }
  | { type: "localImage"; path: string };

/** The `thread/start` params the backend sets (`v2/ThreadStartParams.ts`). */
export interface AppServerThreadParams {
  model?: string;
  cwd: string;
  approvalPolicy: "never";
  sandbox: "danger-full-access";
  developerInstructions: string;
  config: Record<string, unknown>;
}

const turnStatusSchema = z.enum(["completed", "interrupted", "failed", "inProgress"]);

const turnSchema = z.looseObject({
  id: z.string().min(1),
  rootTurnId: z.string().nullable(),
  status: turnStatusSchema,
  error: z.looseObject({ message: z.string() }).nullable(),
  durationMs: z.number().nullable(),
});

/** A `Turn` as the backend reads it: the tracker's fields plus the outcome. */
export interface ChatTurn extends TrackedTurn {
  error: { message: string } | null;
  durationMs: number | null;
}

const threadResponseSchema = z.looseObject({ thread: z.looseObject({ id: z.string().min(1) }) });
const turnStartResponseSchema = z.looseObject({ turn: z.looseObject({ id: z.string().min(1) }) });

/** A `thread/start` or `thread/resume` response failed to parse. */
export class AppServerResponseError extends Error {
  readonly operation: string;

  constructor(options: { operation: string; issues: string }) {
    super(`Codex app-server sent an unreadable ${options.operation} response: ${options.issues}`);
    this.name = "AppServerResponseError";
    this.operation = options.operation;
  }
}

/** A notification the backend consumes failed to parse. */
export class AppServerFrameError extends Error {
  readonly method: string;

  constructor(options: { method: string; issues: string }) {
    super(`Codex app-server sent an unreadable ${options.method} notification: ${options.issues}`);
    this.name = "AppServerFrameError";
    this.method = options.method;
  }
}

function parsed<T>(schema: z.ZodType<T>, { raw, fail }: { raw: unknown; fail: (issues: string) => Error }): T {
  const result = schema.safeParse(raw);
  if (!result.success) throw fail(result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`).join("; "));
  return result.data;
}

export function threadIdOf(operation: "thread/start" | "thread/resume", raw: unknown): string {
  return parsed(threadResponseSchema, { raw, fail: (issues) => new AppServerResponseError({ operation, issues }) }).thread.id;
}

export function turnIdOf(raw: unknown): string {
  return parsed(turnStartResponseSchema, { raw, fail: (issues) => new AppServerResponseError({ operation: "turn/start", issues }) }).turn.id;
}

/** A completed thread item, reduced to what the backend does with it. */
export type ThreadItemView =
  | { kind: "spawn"; item: CollabAgentToolCallItem }
  | { kind: "subAgentActivity"; item: SubAgentActivityItem }
  | { kind: "agentMessage"; id: string; text: string }
  | { kind: "fileChange"; id: string; status: string; paths: string[] }
  | { kind: "other"; type: string };

const itemTypeSchema = z.looseObject({ type: z.string() });
const collabItemSchema = z.looseObject({
  type: z.literal("collabAgentToolCall"),
  tool: z.string(),
  senderThreadId: z.string(),
  receiverThreadIds: z.array(z.string()),
  prompt: z.string().nullable(),
});
const agentMessageSchema = z.looseObject({ type: z.literal("agentMessage"), id: z.string().min(1), text: z.string() });
const fileChangeSchema = z.looseObject({
  type: z.literal("fileChange"),
  id: z.string().min(1),
  status: z.string(),
  // `PatchChangeKind`: a rename is the old `path` plus `kind.move_path`.
  changes: z.array(z.looseObject({ path: z.string(), kind: z.looseObject({ move_path: z.string().nullable().optional() }) })),
});
const subAgentActivitySchema = z.looseObject({
  type: z.literal("subAgentActivity"),
  kind: z.enum(["started", "interacted", "interrupted", "completed"]),
  agentThreadId: z.string().min(1),
  agentPath: z.string(),
});

function itemView(raw: unknown, fail: (issues: string) => Error): ThreadItemView {
  const { type } = parsed(itemTypeSchema, { raw, fail });
  switch (type) {
    case "collabAgentToolCall": {
      const { tool, senderThreadId, receiverThreadIds, prompt } = parsed(collabItemSchema, { raw, fail });
      return { kind: "spawn", item: { type, tool, senderThreadId, receiverThreadIds, prompt } };
    }
    case "agentMessage": {
      const { id, text } = parsed(agentMessageSchema, { raw, fail });
      return { kind: "agentMessage", id, text };
    }
    case "fileChange": {
      const { id, status, changes } = parsed(fileChangeSchema, { raw, fail });
      // A moved file is validated at its destination, where it now is.
      const paths = changes.flatMap((change) => [change.path, ...(change.kind.move_path ? [change.kind.move_path] : [])]);
      return { kind: "fileChange", id, status, paths };
    }
    case "subAgentActivity": {
      const { kind, agentThreadId, agentPath } = parsed(subAgentActivitySchema, { raw, fail });
      return { kind: "subAgentActivity", item: { type, kind, agentThreadId, agentPath } };
    }
    default:
      return { kind: "other", type };
  }
}

const threadIdSchema = z.string().min(1);
const turnNotificationSchema = z.looseObject({ threadId: threadIdSchema, turn: turnSchema });
const itemNotificationSchema = z.looseObject({ threadId: threadIdSchema, turnId: z.string().min(1), item: z.unknown() });
/** `ThreadStatus` types of the pinned protocol; an unknown one is a protocol change, not a skip. */
const statusNotificationSchema = z.looseObject({
  threadId: threadIdSchema,
  status: z.looseObject({ type: z.enum(["notLoaded", "idle", "systemError", "active"]) }),
});
const usageBreakdownSchema = z.looseObject({
  inputTokens: z.number().int().nonnegative(),
  cachedInputTokens: z.number().int().nonnegative(),
  cacheWriteInputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  reasoningOutputTokens: z.number().int().nonnegative(),
});
const usageNotificationSchema = z.looseObject({
  threadId: threadIdSchema,
  tokenUsage: z.looseObject({ total: usageBreakdownSchema }),
});
const errorNotificationSchema = z.looseObject({
  threadId: threadIdSchema,
  willRetry: z.boolean(),
  error: z.looseObject({ message: z.string() }),
});

/** The notifications the chat backend consumes; every other method is ignored. */
export type ChatNotification =
  | { method: "thread/status/changed"; params: { threadId: string; status: { type: string } } }
  | { method: "turn/started" | "turn/completed"; params: { threadId: string; turn: ChatTurn } }
  | { method: "item/completed"; params: { threadId: string; turnId: string; item: ThreadItemView; raw: unknown } }
  | { method: "thread/tokenUsage/updated"; params: { threadId: string; total: CodexTokenUsage } }
  | { method: "error"; params: { threadId: string; message: string; willRetry: boolean } };

/** Parse a consumed notification; null for a method the backend ignores. Throws {@link AppServerFrameError}. */
export function parseChatNotification(method: string, raw: unknown): ChatNotification | null {
  const fail = (issues: string): Error => new AppServerFrameError({ method, issues });
  switch (method) {
    case "thread/status/changed":
      return { method, params: parsed(statusNotificationSchema, { raw, fail }) };
    case "turn/started":
    case "turn/completed": {
      const { threadId, turn } = parsed(turnNotificationSchema, { raw, fail });
      return { method, params: { threadId, turn } };
    }
    case "item/completed": {
      const { threadId, turnId, item } = parsed(itemNotificationSchema, { raw, fail });
      return { method, params: { threadId, turnId, item: itemView(item, fail), raw: item } };
    }
    case "thread/tokenUsage/updated": {
      const { threadId, tokenUsage } = parsed(usageNotificationSchema, { raw, fail });
      const { inputTokens, cachedInputTokens, cacheWriteInputTokens, outputTokens, reasoningOutputTokens } = tokenUsage.total;
      return { method, params: { threadId, total: { inputTokens, cachedInputTokens, cacheWriteInputTokens, outputTokens, reasoningOutputTokens } } };
    }
    case "error": {
      const { threadId, willRetry, error } = parsed(errorNotificationSchema, { raw, fail });
      return { method, params: { threadId, message: error.message, willRetry } };
    }
    default:
      return null;
  }
}

function trackerItem(item: ThreadItemView): SubAgentItem {
  switch (item.kind) {
    case "spawn":
    case "subAgentActivity":
      return item.item;
    case "other":
      return { type: item.type };
    case "agentMessage":
    case "fileChange":
      return { type: item.kind };
  }
}

/** The tracker's view of a consumed notification, or null when it is not one the tracker reads. */
export function subAgentNotification(notification: ChatNotification): SubAgentNotification | null {
  switch (notification.method) {
    case "thread/status/changed":
    case "turn/started":
    case "turn/completed":
      return notification;
    case "item/completed": {
      const { threadId, turnId, item } = notification.params;
      return { method: "item/completed", params: { threadId, turnId, item: trackerItem(item) } };
    }
    case "thread/tokenUsage/updated":
    case "error":
      return null;
    default:
      return assertNever(notification);
  }
}
