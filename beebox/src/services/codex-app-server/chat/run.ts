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
import { loadCodexTelemetry } from "../../../core/box/config.js";
import { findBoxRoot } from "../../../lib/paths/core.js";
import { codexFailureEvent } from "../failure-event.js";
import { codexSdkConfig, prepareCodexEnvironment } from "../../codex-sdk-session/core.js";
import { CODEX_BOX_SANDBOX } from "../../codex-sdk-session/sandbox.js";
import type { ChatRunContext } from "./context.js";
import { routeChatNotification, type NotificationRouter } from "./notifications.js";
import { interruptParentTurn, runParentTurn } from "./parent-turn.js";
import { threadIdOf, type AppServerThreadParams } from "./protocol.js";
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

async function threadParams(opts: ChatBackendStartOptions, boxRoot: string | null): Promise<{ params: AppServerThreadParams; analytics: boolean }> {
  const included = boxRoot === null ? "" : await expandInstructionIncludes({
    instructionPath: join(boxRoot, await instructionFilePath(boxRoot, "")),
    boxRoot,
  });
  const systemPrompt = [opts.systemPrompt, included].filter(Boolean).join("\n\n");
  // Outside a box there is no setting to read, so analytics stay off.
  const analytics = boxRoot !== null && (await loadCodexTelemetry(boxRoot)) === "on";
  const { developer_instructions: developerInstructions, ...config } = codexSdkConfig({ systemPrompt, analytics });
  // `additionalDirectories` has no app-server field; the box sandbox is full access, so it adds nothing.
  const params: AppServerThreadParams = {
    ...(opts.model === undefined ? {} : { model: opts.model }),
    cwd: opts.cwd,
    approvalPolicy: "never",
    sandbox: CODEX_BOX_SANDBOX,
    developerInstructions,
    config,
  };
  return { params, analytics };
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
    pendingNotes: [],
    lastErrors: new Map(),
    interruptedTurnId: null,
    terminated: false,
    controlTimeoutMs: deps.controlTimeoutMs,
  };
  let router: NotificationRouter | null = null;
  const isEnded = (): boolean => run.terminated;
  let started = false;

  /**
   * The one ending path: closed first, then at most one failure frame (none
   * when the running turn already published its result), then the process
   * reaped, then `messages` ends. Nothing else is published once it starts.
   */
  async function end(failure: { phase: ChatResultPhase; error: unknown } | null): Promise<void> {
    if (run.terminated) return;
    run.terminated = true;
    handle.closed = true;
    const turn = run.activeTurn;
    const owed = failure !== null && (failure.phase === "session-start" || (turn !== null && !turn.resultPublished));
    if (owed) {
      if (turn !== null) turn.resultPublished = true;
      queue.push(codexFailureEvent({ phase: failure.phase, sessionId: run.threadId, error: failure.error }));
    }
    turn?.end({ kind: "lost" });
    const connection = run.connection;
    connection?.close();
    await connection?.exited;
    queue.end();
  }

  /** The transport declared loss: no further frame arrives, so the run ends here, and its messages end once the process is reaped. */
  function onLost(error: AppServerExitError): void {
    console.error(`[codex-app-chat] ${error.message} (thread ${run.threadId || "not started"}): ${error.detail}`);
    const lost = new CodexAppServerLostError(error);
    let phase: ChatResultPhase | null = null;
    if (!started) phase = "session-start";
    else if (run.activeTurn !== null) phase = "turn";
    void end(phase === null ? null : { phase, error: lost });
  }

  async function startup(): Promise<void> {
    await deps.ensurePlugin();
    run.boxRoot = await findBoxRoot(opts.cwd);
    const { params, analytics } = await threadParams(opts, run.boxRoot);
    if (isEnded()) return;
    const env = prepareCodexEnvironment(opts.env) ?? {};
    const connection = deps.connect({ cwd: opts.cwd, env, label: "chat", onServerRequest: answerChatServerRequest, analytics });
    run.connection = connection;
    run.usage = createThreadUsage({ boxRoot: run.boxRoot, requested: opts.model, env: opts.env });
    connection.onLoss(onLost);
    connection.onNotification((method, notification) => { router?.route(method, notification); });
    await connection.initialize(CLIENT_INFO);
    const resume = opts.resumeSessionId;
    const response = resume === undefined
      ? await connection.request({ operation: "thread/start", params: { ...params }, timeoutMs: THREAD_REQUEST_TIMEOUT_MS })
      // Only the thread id is read back: the history stays out of the answer.
      : await connection.request({ operation: "thread/resume", params: { threadId: resume, ...params, excludeTurns: true }, timeoutMs: THREAD_REQUEST_TIMEOUT_MS });
    // abort() may have ended the run while the thread request was out.
    if (isEnded()) return;
    run.threadId = threadIdOf(resume === undefined ? "thread/start" : "thread/resume", response);
    router = routeChatNotification({ run, now: deps.now, newId: deps.newId });
    started = true;
    run.publish({ type: "system", subtype: "init", session_id: run.threadId });
  }

  /**
   * After Stop ended a parent turn. `turn/interrupt` ends the turn but not a
   * command it started (app-server has no method to stop one), and the SDK
   * path ended such a command with its process. With no sub-agent live, the
   * run closes normally, taking the command with it; the next send starts a
   * fresh run on the same thread. Live sub-agents survive Stop by design, so
   * then the process stays.
   */
  async function afterStop(): Promise<void> {
    const live = router?.liveChildren() ?? 0;
    if (live === 0) {
      await end(null);
      return;
    }
    console.info(`[codex-app-chat] Stop ended the turn on thread ${run.threadId}; ${String(live)} sub-agent(s) keep the process, so a command the stopped turn started may still finish`);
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
    send(content): void {
      if (handle.closed) return;
      chain = chain.then(async () => {
        const { interrupted } = await runParentTurn(run, content);
        if (interrupted) await afterStop();
      }).catch((error: unknown) => {
        if (!run.terminated) run.publish(codexFailureEvent({ phase: "turn", sessionId: run.threadId, error }).message);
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
