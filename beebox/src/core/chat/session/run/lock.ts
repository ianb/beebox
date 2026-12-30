import { acquireBoxWork, type BoxWork } from "../../../../lib/box-maintenance/admission.js";
/**
 * Run-lock helpers for ChatSession — acquire/release the chat-active lock
 * held for the duration of an SDK run.
 *
 * Extracted from the class so the body stays under the line limit. These are
 * thin idempotent wrappers over `acquireRunLock`/`releaseRunLock` in
 * `chat-session-state.ts`: they fold in the "already held / already released"
 * guards and return the new lock-path state, so the class just stores what
 * comes back. No reference to the ChatSession class itself.
 */

import {
  acquireRunLock as acquireChatRunLock,
  releaseRunLock as releaseChatRunLock,
} from "../state.js";

/**
 * Acquire the chat-active lock unless one is already held. Returns the lock
 * path to store: the existing one when already held, the freshly acquired
 * path, or null if acquisition failed (logged non-fatally upstream).
 */
async function acquireSessionRunLock(opts: {
  boxRoot: string;
  sessionId: string | null;
  currentLockPath: string | null;
}): Promise<string | null> {
  if (opts.currentLockPath !== null) return opts.currentLockPath;
  return acquireChatRunLock({ boxRoot: opts.boxRoot, sessionId: opts.sessionId, kind: "active" });
}

/**
 * Release the held lock if any. Returns the new lock-path state (always null).
 */
async function releaseSessionRunLock(currentLockPath: string | null): Promise<null> {
  if (currentLockPath === null) return null;
  await releaseChatRunLock(currentLockPath);
  return null;
}

/**
 * The chat-active lock as a small holder, so the ChatSession stores one field
 * instead of a lock path plus two wrapper methods. Idempotent in both
 * directions: acquiring while held keeps the held path, releasing while free
 * is a no-op.
 */
export interface RunLockHolder {
  acquire(): Promise<void>;
  release(): Promise<void>;
}

export function createRunLockHolder(
  context: () => { boxRoot: string; sessionId: string | null },
): RunLockHolder {
  let held: string | null = null;
  return {
    async acquire(): Promise<void> {
      held = await acquireSessionRunLock({ ...context(), currentLockPath: held });
    },
    async release(): Promise<void> {
      held = await releaseSessionRunLock(held);
    },
  };
}

/**
 * The replying lock. `wanted` reads the session's own state, and each step reads
 * it again, so a late or missing event cannot leave the lock wrong for longer
 * than the next one. Steps run one at a time.
 */
export function createReplyLock(
  context: () => { boxRoot: string; sessionId: string | null },
  wanted: () => boolean,
): { settle: () => Promise<void> } {
  let held: string | null = null;
  let steps = Promise.resolve();
  let waiting = 0;
  const step = async (): Promise<void> => {
    if (wanted()) held ??= await acquireChatRunLock({ ...context(), kind: "replying" });
    else held = await releaseSessionRunLock(held);
    waiting -= 1;
  };
  return {
    settle(): Promise<void> {
      if (waiting === 0 && wanted() === (held !== null)) return steps;
      waiting += 1;
      steps = steps.then(step);
      return steps;
    },
  };
}

/** Keep the parent admission alive across a persistent SDK run, including prep. */
export async function withChatRunAdmission(
  { boxRoot, reason }: { boxRoot: string; reason: string },
  start: (work: BoxWork) => Promise<boolean>,
): Promise<void> {
  const work = await acquireBoxWork(boxRoot, { reason });
  let transferred = false;
  try { transferred = await work.run(() => start(work)); }
  finally { if (!transferred) await work.release(); }
}
