/**
 * What a chat tells other processes, as two locks:
 *
 * - active: the chat's agent process is alive. It stays open for minutes after a
 *   reply. The whole-tree housekeeping commit waits for it, and the
 *   interrupted-chat wake reads it.
 * - replying: a reply or a background task is under way. `bbx tick` holds
 *   schedules for it, since a job could race the agent's writes.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { acquireLock, releaseLock, scanLocks } from "../../lib/file-lock.js";

const CHAT_LOCK_DIRS = { active: ".beebox/active-chats", replying: ".beebox/replying-chats" } as const;
type ChatLockKind = keyof typeof CHAT_LOCK_DIRS;
const CHAT_LOCK_SUFFIX = ".lock";

interface ChatLock {
  pid: number;
  startedAt: string;
  /** SDK session id when assigned, otherwise null (new chat hasn't gotten one yet). */
  sessionId: string | null;
}

function chatLockDir(boxRoot: string, kind: ChatLockKind): string {
  return path.join(boxRoot, CHAT_LOCK_DIRS[kind]);
}

interface AcquireChatLockOptions {
  boxRoot: string;
  /** Stable identifier for the lock filename — typically a per-run uuid. */
  lockId: string;
  sessionId?: string | null;
}

async function acquireChatLock(kind: ChatLockKind, options: AcquireChatLockOptions): Promise<string> {
  const dir = chatLockDir(options.boxRoot, kind);
  await fs.mkdir(dir, { recursive: true });
  const lockPath = path.join(dir, `${options.lockId}${CHAT_LOCK_SUFFIX}`);
  const metadata: Record<string, unknown> = {};
  if (options.sessionId !== undefined && options.sessionId !== null) {
    metadata["sessionId"] = options.sessionId;
  }
  await acquireLock(lockPath, metadata);
  return lockPath;
}

export function acquireChatActiveLock(options: AcquireChatLockOptions): Promise<string> {
  return acquireChatLock("active", options);
}

export function acquireChatReplyLock(options: AcquireChatLockOptions): Promise<string> {
  return acquireChatLock("replying", options);
}

/** Release either chat lock. */
export async function releaseChatLock(lockPath: string): Promise<void> {
  await releaseLock(lockPath);
}

/** The chats whose agent process is alive, keyed by lockId. */
export function loadActiveChats(boxRoot: string): Promise<Map<string, ChatLock>> {
  return loadChatLocks(boxRoot, "active");
}

/** The chats with a reply or a background task under way, keyed by lockId. */
export function loadReplyingChats(boxRoot: string): Promise<Map<string, ChatLock>> {
  return loadChatLocks(boxRoot, "replying");
}

/** Stale locks (dead PID) are cleaned up as a side effect. */
async function loadChatLocks(boxRoot: string, kind: ChatLockKind): Promise<Map<string, ChatLock>> {
  const holders = await scanLocks(chatLockDir(boxRoot, kind), { suffix: CHAT_LOCK_SUFFIX, profile: "default" });
  const result = new Map<string, ChatLock>();
  for (const [lockId, holder] of holders) {
    const sessionId = holder.metadata["sessionId"];
    result.set(lockId, {
      pid: holder.pid,
      startedAt: holder.acquiredAt,
      sessionId: typeof sessionId === "string" ? sessionId : null,
    });
  }
  return result;
}
