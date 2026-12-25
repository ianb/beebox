/**
 * Condenses one chat: resumes its engine session, has it compact itself, and
 * waits for the process to exit. Not a `ChatSession` send, which would add a
 * state snapshot, a turn record, a turn marker, titling and broadcasts.
 */

import * as fs from "node:fs/promises";
import { acquireBoxWork } from "../../../../lib/box-maintenance/admission.js";
import type { ChatBackend, ChatBackendStartOptions, CompactionOutcome } from "../../../../services/claude-chat-types.js";
import { startAwakeTimeout } from "../../../../shared/awake-timeout.js";
import { errorMessage } from "../../../../shared/error-guards.js";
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
  /** Asked just before the process starts: preparing can take long, or span a sleep. */
  cacheExpired: () => boolean;
  /** Ends the condense. The promise still settles only once the process is gone. */
  signal: AbortSignal;
}

function notStarted(detail: string): CompactionOutcome {
  return { kind: "not-compacted", detail };
}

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
  const result = await work();
  await fs.utimes(filePath, atime, mtime).catch((e: unknown) => {
    console.warn(`[ChatCondense] the chat will look active just now: ${errorMessage(e)}`);
  });
  return result;
}

async function compact(job: CondenseJob, { start, stop }: { start: ChatBackendStartOptions; stop: AbortSignal }): Promise<CompactionOutcome> {
  // From here to the process start nothing waits, so a stopped condense cannot start one later.
  if (stop.aborted || job.backend.compact === undefined) return notStarted("stopped before it started");
  if (job.cacheExpired()) return notStarted("its cache expired while the condense was prepared");
  const compaction = job.backend.compact(start, job.sessionId);
  stop.addEventListener("abort", () => { compaction.stop(); }, { once: true });
  return compaction.finished;
}

export async function condenseChat(job: CondenseJob): Promise<CompactionOutcome> {
  const { boxRoot, backend, sessionId, signal } = job;
  const work = await acquireBoxWork(boxRoot, { reason: `condensing chat ${sessionId}`, inherited: null });
  const limit = new AbortController();
  const timer = startAwakeTimeout({ timeoutMs: CONDENSE_LIMIT_MS, onTimeout: () => { limit.abort(); }, unref: true });
  const stop = AbortSignal.any([signal, limit.signal]);
  try {
    return await work.run(async () => {
      const prepared = Promise.all([startOptions(job), resolveSessionLogPath(boxRoot, sessionId), backend.load?.("claude")]);
      // A message must not wait for the preparation, only for a process.
      const ready = await Promise.race([prepared, aborted(stop)]);
      if (ready === null) return notStarted("stopped before it started");
      const [start, transcript] = ready;
      return keepingFileTime(transcript, () => compact(job, { start, stop }));
    });
  } finally {
    timer.stop();
    await work.release();
  }
}

function aborted(signal: AbortSignal): Promise<null> {
  return new Promise((resolve) => {
    if (signal.aborted) resolve(null);
    else signal.addEventListener("abort", () => { resolve(null); }, { once: true });
  });
}
