/**
 * Condenses one chat: resumes its engine session, has it compact itself, and
 * waits for the process to exit. Not a `ChatSession` send, which would add a
 * state snapshot, a turn record, a turn marker, titling and broadcasts.
 */

import * as fs from "node:fs/promises";
import { acquireBoxWork } from "../../../../lib/box-maintenance/admission.js";
import type { ChatBackend, ChatBackendStartOptions, CompactionOutcome } from "../../../../services/claude-chat-types.js";
import { startAwakeTimeout } from "../../../../shared/awake-timeout.js";
import { errnoCode } from "../../../../shared/error-guards.js";
import { providerEnvAdditions } from "../../../provider-env/core.js";
import { resolveSessionLogPath } from "../history.js";
import type { ChatSessionOptions } from "../options.js";
import { ChatSession } from "../run/core.js";

/** Compacting took 6 to 15 seconds on chats of 70,000 to 140,000 tokens. */
const CONDENSE_LIMIT_MS = 3 * 60_000;

export interface CondenseJob {
  boxRoot: string;
  backend: ChatBackend;
  /** The options the chat's own next run would get. */
  sessionOptions: ChatSessionOptions;
  sessionId: string;
  model: string | null;
  /** Ends the condense. The promise still settles only once the process is gone. */
  signal: AbortSignal;
}

const STOPPED: CompactionOutcome = { kind: "not-compacted", detail: "stopped before it started" };

/** The options the chat's own resume would start with, on the model whose cache is warm. */
async function startOptions({ boxRoot, backend, sessionOptions, sessionId, model }: CondenseJob): Promise<ChatBackendStartOptions> {
  // Never run: it only works out the prompt, directory and environment, as a prewarm's does.
  const probe = new ChatSession(boxRoot, { ...sessionOptions, backend, sessionFile: null, initialSessionId: sessionId });
  const start = await probe.buildBackendStartOptions();
  const additions = await providerEnvAdditions({ boxRoot, model, engine: start.engine, purpose: "chat-condense" });
  return { ...start, model: model ?? undefined, env: { ...start.env, ...additions } };
}

/** Chat lists read the transcript's time as the chat's last activity, and condensing is not activity. */
async function keepingFileTime<T>(filePath: string, work: () => Promise<T>): Promise<T> {
  const { atime, mtime } = await fs.stat(filePath);
  try {
    return await work();
  } finally {
    await fs.utimes(filePath, atime, mtime).catch((e: unknown) => {
      if (errnoCode(e) !== "ENOENT") throw e;
    });
  }
}

export async function condenseChat(job: CondenseJob): Promise<CompactionOutcome> {
  const { boxRoot, backend, sessionId, signal } = job;
  const work = await acquireBoxWork(boxRoot, { reason: `condensing chat ${sessionId}`, inherited: null });
  try {
    return await work.run(async () => {
      const start = await startOptions(job);
      await backend.load?.("claude");
      return keepingFileTime(await resolveSessionLogPath(boxRoot, sessionId), async () => {
        if (signal.aborted || backend.compact === undefined) return STOPPED;
        const compaction = backend.compact(start, sessionId);
        const stop = (): void => { compaction.stop(); };
        signal.addEventListener("abort", stop, { once: true });
        const limit = startAwakeTimeout({ timeoutMs: CONDENSE_LIMIT_MS, onTimeout: stop, unref: true });
        try {
          return await compaction.finished;
        } finally {
          limit.stop();
          signal.removeEventListener("abort", stop);
        }
      });
    });
  } finally {
    await work.release();
  }
}
