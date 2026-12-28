/**
 * Codex chat over one long-lived `codex app-server` per run
 * (plan:codex-chat-app-server, Track 3).
 *
 * A run owns one connection. Startup installs the plugin, expands includes
 * into the developer instructions, starts or resumes the parent thread and
 * emits `system/init`. `send` chains parent turns. Child-thread notifications
 * go only to the sub-agent tracker, whose task messages are published as they
 * come; a child's turn settles through the child settler.
 *
 * Ending: `close` waits for the send chain, then stops the process; `abort`
 * stops it now. Loss of the connection and a failed startup are terminal: the
 * run reads closed before anything is published (so the session cannot drain
 * a queued message into it), one failure frame goes out, the process is
 * reaped, and `messages` ends. No empty `task-level` is published first: the
 * session's close handler stamps the live tasks and clears the strip.
 */

import { join } from "node:path";
import { createAsyncIterableQueue } from "../../claude-chat-queue.js";
import type { ChatBackendRun, ChatBackendStartOptions, NativeChatBackendMessage } from "../../claude-chat-types.js";
import type { ChatResultPhase } from "../../../core/chat/message-types.js";
import { expandInstructionIncludes } from "../../../core/agent-context-includes.js";
import { instructionFilePath } from "../../../core/agent-instruction-files.js";
import { loadCodexConnectedApps, loadCodexTelemetry } from "../../../core/box/config.js";
import { findBoxRoot } from "../../../lib/paths/core.js";
import type { CodexBoxChoices } from "../../codex-binary.js";
import { codexFailureEvent } from "./failure-event.js";
import { prepareCodexEnvironment } from "../../codex-sdk-session/core.js";
import { createParentTurn, publishTurnResult, type ChatRunContext } from "./context.js";
import { routeChatNotification, type NotificationRouter } from "./notifications.js";
import { interruptParentTurn, runParentTurn } from "./parent-turn.js";
import { threadIdOf } from "./protocol.js";
import { threadMemoryOffParams, threadResumeParams, threadStartParams, type ThreadStartRequest } from "./requests.js";
import { answerChatServerRequest } from "./server-requests.js";
import { createThreadUsage } from "./thread-usage.js";
import { AppServerExitError, type ConnectAppServer } from "../transport.js";

export interface CodexAppChatDeps {
  connect: ConnectAppServer;
  ensurePlugin: () => Promise<void>;
  /** Milliseconds clock for sub-agent progress throttling. */
  now: () => number;
  /** Ids for task messages. */
  newId: () => string;
  /** How long `turn/start` or `turn/interrupt` may go unanswered before the connection is treated as lost. */
  controlTimeoutMs: number;
  /**
   * Pending notes a run closed by Stop leaves for the next run on the same
   * thread, by thread id. Held by the backend, which outlives its runs.
   */
  carriedNotes: Map<string, string[]>;
}

const THREAD_REQUEST_TIMEOUT_MS = 180_000;
const CLIENT_INFO = { name: "beebox-chat", title: "Bee Box Chat", version: "1" };

/** The connection ended under a live run; the frame names why, the log keeps the stderr tail. */
class CodexAppServerLostError extends Error {
  constructor(cause: AppServerExitError) {
    super(`Codex app-server connection lost (${cause.detail.split(" stderr=")[0] ?? cause.detail})`, { cause });
    this.name = "CodexAppServerLostError";
  }
}

async function threadParams(opts: ChatBackendStartOptions, boxRoot: string | null): Promise<{ params: ThreadStartRequest; choices: CodexBoxChoices }> {
  const included = boxRoot === null ? "" : await expandInstructionIncludes({
    instructionPath: join(boxRoot, await instructionFilePath(boxRoot, "")),
    boxRoot,
  });
  const systemPrompt = [opts.systemPrompt, included].filter(Boolean).join("\n\n");
  // Outside a box there is no setting to read, so both stay off.
  const choices: CodexBoxChoices = {
    analytics: boxRoot !== null && (await loadCodexTelemetry(boxRoot)) === "on",
    connectedApps: boxRoot !== null && (await loadCodexConnectedApps(boxRoot)) === "on",
  };
  return { params: threadStartParams({ cwd: opts.cwd, model: opts.model, systemPrompt, ...choices }), choices };
}

export function startCodexAppChatRun(opts: ChatBackendStartOptions, deps: CodexAppChatDeps): ChatBackendRun {
  const queue = createAsyncIterableQueue<NativeChatBackendMessage>();
  const run: ChatRunContext = {
    opts,
    publish: (message) => { if (!run.terminated) queue.push({ provider: "codex", message }); },
    connection: null,
    threadId: opts.resumeSessionId ?? "",
    boxRoot: null,
    usage: null,
    activeTurn: null,
    accepted: [],
    liveChildren: () => router?.liveChildren() ?? 0,
    closeForStop: () => { stopClosing = true; handle.closed = true; },
    pendingNotes: [],
    lastErrors: new Map(),
    interruptedTurnId: null,
    terminated: false,
    controlTimeoutMs: deps.controlTimeoutMs,
  };
  let router: NotificationRouter | null = null;
  /** Stop ended a turn with no sub-agent live: the run closes once that turn is done. */
  let stopClosing = false;
  const isEnded = (): boolean => run.terminated;
  let started = false;

  /**
   * The one ending path: closed first; on a failure, one failure frame for
   * each accepted message still owed a result (a failed start owes one even
   * before any); then the process reaped and reserved usage rows written;
   * then `messages` ends. Nothing else is published once it starts.
   */
  async function end(failure: { phase: ChatResultPhase; error: unknown } | null): Promise<void> {
    if (run.terminated) return;
    run.terminated = true;
    handle.closed = true;
    if (failure !== null) {
      const owed = run.accepted.filter((turn) => !turn.resultPublished);
      const frames = failure.phase === "session-start" && owed.length === 0 ? [null] : owed;
      for (const [index, turn] of frames.entries()) {
        if (turn !== null) turn.resultPublished = true;
        queue.push(codexFailureEvent({ phase: index === 0 ? failure.phase : "turn", sessionId: run.threadId, error: failure.error }));
      }
    }
    run.accepted = [];
    run.activeTurn?.end({ kind: "lost" });
    const connection = run.connection;
    connection?.close();
    await connection?.exited;
    // A resumed run reads the ledger: rows this run reserved are written first.
    await run.usage?.idle();
    queue.end();
  }

  /** The transport declared loss: no further frame arrives, so the run ends here, and its messages end once the process is reaped. */
  function onLost(error: AppServerExitError): void {
    console.error(`[codex-app-chat] ${error.message} (thread ${run.threadId || "not started"}): ${error.detail}`);
    const lost = new CodexAppServerLostError(error);
    void end({ phase: started ? "turn" : "session-start", error: lost });
  }

  async function startup(): Promise<void> {
    await deps.ensurePlugin();
    run.boxRoot = await findBoxRoot(opts.cwd);
    const { params, choices } = await threadParams(opts, run.boxRoot);
    if (isEnded()) return;
    const env = prepareCodexEnvironment(opts.env) ?? {};
    const connection = deps.connect({ cwd: opts.cwd, env, label: "chat", onServerRequest: answerChatServerRequest, ...choices, lateAnswerIsLoss: true });
    run.connection = connection;
    run.usage = createThreadUsage({ boxRoot: run.boxRoot, requested: opts.model, env: opts.env });
    connection.onLoss(onLost);
    connection.onNotification((method, notification) => { router?.route(method, notification); });
    await connection.initialize(CLIENT_INFO);
    const resume = opts.resumeSessionId;
    const response = resume === undefined
      ? await connection.request({ operation: "thread/start", params, timeoutMs: THREAD_REQUEST_TIMEOUT_MS })
      // Only the thread id is read back: the history stays out of the answer.
      : await connection.request({ operation: "thread/resume", params: threadResumeParams(resume, params), timeoutMs: THREAD_REQUEST_TIMEOUT_MS });
    // abort() may have ended the run while the thread request was out.
    if (isEnded()) return;
    run.threadId = threadIdOf(resume === undefined ? "thread/start" : "thread/resume", response);
    if (resume !== undefined) {
      // A refusal must not cost the person their chat, so it is only logged.
      await connection.request({ operation: "thread/memoryMode/set", params: threadMemoryOffParams(run.threadId), timeoutMs: THREAD_REQUEST_TIMEOUT_MS })
        .catch((error: unknown) => { console.error(`[codex-app-chat] could not turn memory off for thread ${run.threadId}:`, error); });
      if (isEnded()) return;
    }
    run.pendingNotes.unshift(...(deps.carriedNotes.get(run.threadId) ?? []));
    deps.carriedNotes.delete(run.threadId);
    router = routeChatNotification({ run, now: deps.now, newId: deps.newId });
    started = true;
    run.publish({ type: "system", subtype: "init", session_id: run.threadId });
  }

  /**
   * Stop ended a parent turn and no sub-agent was live (`noteStopped`,
   * `parent-turn.ts`): `turn/interrupt` does not stop a command the turn
   * started, so the run closes normally and takes the command with it. Notes
   * still pending carry over to the next run on this thread.
   */
  async function closeAfterStop(): Promise<void> {
    if (run.pendingNotes.length > 0) deps.carriedNotes.set(run.threadId, run.pendingNotes.splice(0));
    await end(null);
  }

  // A lost connection reads the same whichever path reports it first.
  let chain: Promise<void> = startup().catch((error: unknown) => end({
    phase: "session-start",
    error: error instanceof AppServerExitError ? new CodexAppServerLostError(error) : error,
  }));

  const handle: ChatBackendRun = {
    closed: false,
    messages: queue.iterable,
    // Ignores `clientComposed`: Codex does not expand `@path` mentions in
    // prompt text, so there is nothing to suppress.
    // The message is accepted here, synchronously: from now the run owes it
    // exactly one result, whatever happens to the run before its turn starts.
    send(content): void {
      if (handle.closed) return;
      const turn = createParentTurn();
      run.accepted.push(turn);
      chain = chain.then(async () => {
        await runParentTurn(run, { turn, content });
        if (stopClosing) await closeAfterStop();
      }).catch((error: unknown) => {
        publishTurnResult(run, { turn, message: codexFailureEvent({ phase: "turn", sessionId: run.threadId, error }).message });
      });
    },
    interrupt: () => interruptParentTurn(run),
    async close(): Promise<void> {
      if (handle.closed) return;
      await chain;
      await end(null);
    },
    abort: () => end(null),
  };
  return handle;
}
