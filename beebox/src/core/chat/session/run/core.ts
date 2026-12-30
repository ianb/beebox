import { acquireBoxWork } from "../../../../lib/box-maintenance/admission.js";
/**
 * ChatSession — Manages a long-lived SDK chat run for interactive chat.
 *
 * Wraps `@anthropic-ai/claude-agent-sdk` via `ChatBackend` (in
 * `services/claude-chat.ts`). One backend run per spawned chat — the
 * session pushes user messages and receives SDK message events one turn
 * after another, and resumes sessions across restarts via the SDK's
 * `resume` option.
 */

import { makeLog } from "../log.js";
import { errorMessage } from "../../../../shared/error-guards.js";
import { openChatRun } from "./start-run.js";
import { EventEmitter } from "node:events";
import { type FeatureMap } from "../../features.js";
import { FeatureStore, applyAgentTurnDeltas } from "./features.js";
import { loadSessionHistory, type SessionHistoryResult, type SessionLogSlice } from "../load-history.js";
import { createCoinedRunState, type CoinedRunState } from "./coined-run.js";
import { createChatBackend, type ChatBackend, type ChatBackendRun, type ChatBackendStartOptions } from "../../../../services/claude-chat/core.js";
import { chatSystemPrompt } from "../prompts.js";
import {
  accumulateAssistantText, buildContentBlocks, warnErroredTurn,
  type ChatImage, type ChatMessage, type ChatMessageContent, type ChatSendInput, type LiveTaskEntry, type TaskEvent,
} from "../messages.js";
import { createTurnDurabilityGate } from "./transcript-sync.js";
import { recordTurnMarkerForSession } from "../../turn-marker.js";
import {
  assertDrainHeld, captureAssignedSessionId, notifyAssigned, drainSessionQueue, deleteSessionFile,
  loadCurrentModel, loadSessionId, saveCurrentModel,
} from "../state.js";
import { pumpSessionRun } from "./consume.js"; import { createTurnRecorder, type TurnRecorder } from "./turn-record.js"; import { createLeftovers, type Leftovers } from "./leftovers.js";
import { resolveSessionModel } from "../model.js";
import { preflightChatBackend } from "../../../agent/auth-preflight.js";
import { sendReadiness } from "./start-refusal.js";
import { createReplyLock, createRunLockHolder, withChatRunAdmission } from "./lock.js";
import { buildBackendStartOptions as computeBackendStartOptions, composeTurnContent } from "./start.js";
import type { ChatSessionOptions } from "../options.js";
import { createHealthGate } from "../../../session-context.js";
import { createLiveTasks, endRun, END_CAUSES, maintenanceCause, type EndCause } from "./live-tasks.js";
import { IDLE, afterTurnResult, lifecycleBusy, lifecycleRun, nextLifecycle, type ChatLifecycle } from "./lifecycle.js";

export { chatSystemPrompt, buildContentBlocks };
export type { ChatImage, ChatMessage, ChatMessageContent, ChatSendInput, TaskEvent };
export type { ChatSessionOptions };

const DEFAULT_SESSION_FILE = ".beebox/chat-session-id.json";

const log = makeLog("ChatSession");

export class ChatSession extends EventEmitter {
  /** The run lifecycle — replaces the old run/busy/intentionalStop cluster. */
  private state: ChatLifecycle = IDLE;
  private sessionId: string | null = null;
  private boxRoot: string;
  private turnText = "";
  /** Per-session gate keeping schedule-health a rare reminder (see `admitHealth`). */
  private readonly healthGate = createHealthGate();
  // `draining`: non-null while a queued drain's send is in flight, holding its inputs (out of the queue, not yet delivered; `stop()` empties it in place)
  private messageQueue: ChatSendInput[] = []; private preparingTurn = false; private draining: ChatSendInput[] | null = null;
  private readonly opening = new Set<Promise<unknown>>(); // sends opening a turn; see `whenStarted`
  private readonly liveTasks: ReturnType<typeof createLiveTasks>;
  private maintenancePaused = false; private readonly turns: TurnRecorder; private readonly leftovers: Leftovers;
  private readonly options: ChatSessionOptions;
  private readonly sessionFile: string | null;
  private modelFile: string | null;
  private readonly backend: ChatBackend;
  /** This chat's own choice; `null` = follows the box default (`./model.ts`). */
  private explicitModel: string | null = null;
  /** What the live subprocess runs, fixed when it started (`./model.ts`). */
  private resolvedModel: string | null = null;
  /** Chat-feature flag state: lazy-loaded map plus persistence + change events. */
  private readonly features: FeatureStore;
  /**
   * Cached landmark binding. `undefined` = not resolved yet. `null` = resolved,
   * no binding. String = resolved binding. Set once on first `startRun` and
   * reused on drain/restart so we don't re-read history every turn.
   */
  private resolvedContextDir: string | null | undefined = undefined;
  /** Coined-id state: does the next run create this conversation? See `coined-run.ts`. */
  private readonly coined: CoinedRunState;
  /** Two locks (`lock.ts`): one held while the agent process lives, one while a send opens, a turn runs, a background task is live, or a stopped process is still ending. */
  private readonly runLock = createRunLockHolder(() => ({ boxRoot: this.boxRoot, sessionId: this.sessionId })); private readonly replyLock = createReplyLock(() => ({ boxRoot: this.boxRoot, sessionId: this.sessionId }), () => this.opening.size > 0 || this.isBusy() || this.liveTaskList().length > 0 || lifecycleRun(this.state)?.closed === true);
  /** Holds each turn's `result` until the transcript flush lands on disk. */
  private readonly durability = createTurnDurabilityGate(() => ({ boxRoot: this.boxRoot, sessionId: this.sessionId }));

  constructor(boxRoot: string, options?: ChatSessionOptions) {
    super();
    options = options ?? {};
    this.boxRoot = boxRoot;
    this.options = options;
    this.liveTasks = createLiveTasks(options.now ?? Date.now, { boxRoot, sessionId: () => this.sessionId }); this.turns = createTurnRecorder({ boxRoot, sessionId: () => this.sessionId, now: options.now ?? Date.now, proseHidden: () => this.features.snapshot()["prose"] === "off" }); this.leftovers = createLeftovers({ boxRoot, sessionId: () => this.sessionId });
    this.coined = createCoinedRunState(options);
    this.sessionFile = options.sessionFile === undefined ? DEFAULT_SESSION_FILE : options.sessionFile;
    this.modelFile = options.modelFile ?? null;
    this.backend = options.backend ?? createChatBackend();
    if (options.initialSessionId !== undefined) {
      this.sessionId = options.initialSessionId;
    } else {
      this.sessionId = loadSessionId(this.boxRoot, this.sessionFile);
    }
    this.explicitModel = this.modelFile === null ? null : loadCurrentModel(this.boxRoot, this.modelFile);
    this.features = new FeatureStore({
      boxRoot: this.boxRoot,
      getSessionId: () => this.sessionId,
      seedFeatures: options.seedFeatures,
      persistPending: options.persistPendingFeatures,
      onChange: (features) => {
        this.emit("features-changed", { features });
      },
    });
    log("init", this.sessionId ? `Loaded session: ${this.sessionId}` : "No saved session, will create on first message");
    if (this.explicitModel) log("init", `Loaded model override: ${this.explicitModel}`);
  }

  /**
   * Compute the `ChatBackendStartOptions` this session would pass to
   * `backend.start()` for a fresh run (no resume id, no model override).
   * Exposed so the registry can pre-warm a backend with the same options
   * the next start() call would use. Caches the resolved landmark binding
   * so drain/restart paths don't re-read history every turn.
   */
  async buildBackendStartOptions(): Promise<ChatBackendStartOptions> {
    const { startOpts, resolvedContextDir } = await computeBackendStartOptions({
      boxRoot: this.boxRoot,
      options: this.options,
      resolvedContextDir: this.resolvedContextDir,
      sessionId: this.sessionId,
      coinedRunPending: this.coined.pending,
    });
    this.resolvedContextDir = resolvedContextDir;
    return startOpts;
  }

  /** Move to a new lifecycle phase, asserting the transition is legal. */
  private transition(next: ChatLifecycle): void { this.state = nextLifecycle(this.state, next); }

  /** The current SDK run if one is open and not yet closed, else null. */
  private liveRun(): ChatBackendRun | null {
    const run = lifecycleRun(this.state);
    return run !== null && !run.closed ? run : null;
  }

  /**
   * Start a new SDK chat run.
   */
  private async startRun(): Promise<void> {
    if (this.liveRun() !== null) { log("start", "Run already active"); return; }
    if (this.state.phase !== "idle") {
      // A run is closing (handle already closed) but its consumeMessages finally
      // hasn't landed us in idle yet. Let that teardown complete rather than
      // racing a second run onto the same session.
      log("start", "Run is closing; not starting a second run");
      return;
    }

    return withChatRunAdmission({ boxRoot: this.boxRoot, reason: `chat run ${this.sessionId ?? "new"}` }, async (work) => {
    // A coined session stops being "not created yet" the moment its transcript
    // exists — from this run or an earlier one — because the harness rejects a
    // session id it has already written (see reserve.ts).
    await this.coined.refresh({ boxRoot: this.boxRoot, sessionId: this.sessionId, contextDir: this.options.contextDir ?? null });

    // Resolve the model first: the preflight is provider-aware (an OpenRouter
    // model checks the store key, not the Claude login), and openChatRun injects
    // the provider env from it. Fakes skip the preflight.
    const preview = await this.buildBackendStartOptions();
    // Cold start is the only place the box default is read.
    this.resolvedModel = (await resolveSessionModel(this.boxRoot, { engine: preview.engine ?? "claude", explicit: this.explicitModel })).model; this.turns.setRun({ engine: preview.engine, model: this.resolvedModel });
    if (!(await preflightChatBackend({ backend: this.backend, session: this, engine: preview.engine, model: this.resolvedModel ?? undefined, boxRoot: this.boxRoot }))) return false;
    this.transition({ phase: "starting" });

    // `openChatRun` either returns a live run or unwinds (lock released,
    // `onFailed` puts us back in `idle`) and throws — never leaves us stranded
    // in `starting`, which would read as permanently busy with no way out.
    const run = await openChatRun({
      backend: this.backend,
      boxRoot: this.boxRoot,
      bootstrap: this.options.bootstrap, releaseSession: this.options.releaseSession,
      // Not `preview`: the bootstrap may just have rewritten the box's instructions.
      startOptions: () => this.buildBackendStartOptions(),
      // A coined id names a conversation with nothing to resume; the run
      // creates it under that id via `startOptions.coinedSessionId` instead.
      resumeSessionId: this.coined.pending ? undefined : this.sessionId ?? undefined,
      model: this.resolvedModel ?? undefined,
      acquireLock: () => this.runLock.acquire(),
      releaseLock: () => this.runLock.release(),
      onFailed: () => this.abandonStart(),
    });
    this.transition({ phase: "ready", run });
    this.coined.noteRunStarted(this.sessionId, this.options);
    this.liveTasks.set([]); this.liveTasks.noteRunMessage();
    this.emit("task-level", []); // The live-task level is per-process; the CLI sends none at startup.

    // Background loop: pump SDK messages into handleMessage. Capture errors
    // and emit as "error" events.
    void this.consumeMessages(run).finally(() => work.release()).catch((error: unknown) => {
      console.error("[ChatSession] Releasing run admission failed:", error);
    });
    return true;
    });
  }

  /** Settles once every send now preparing a turn or starting its run has finished or failed. */
  // `isOpeningTurn`: a send holds the turn but still awaits admission or readiness, before `isBusy()` turns true.
  // `wakeEligible`: a self-started turn (a sub-agent wake) may go now: a ready live run, nothing queued, no drain or send under way, so it overtakes no message of the person's.
  // `ownSend`: asked from the wake's own admission and dispatch checks, where its send is the one opening send.
  whenStarted(): Promise<unknown> { return Promise.allSettled(this.opening); } isOpeningTurn(): boolean { return this.opening.size > 0; } wakeEligible(ownSend: boolean): boolean { return this.liveRun() !== null && this.state.phase === "ready" && this.messageQueue.length === 0 && this.draining === null && this.opening.size === (ownSend ? 1 : 0) && (ownSend || !this.preparingTurn); }

  /**
   * Return to `idle` after a run failed to start, and deal with anything that
   * queued behind it. While the start was in flight the session read as busy,
   * so a concurrent send enqueued and *persisted* its user message — leaving
   * that in the queue would strand it indefinitely (the queue only drains on a
   * turn result or a run close, neither of which will now happen) and let a
   * later send overtake it, so history and delivery order would disagree.
   * Draining retries once; if that start fails too, `drainQueue`'s own handler
   * puts the input back in the queue for the next drain and reports the error.
   */
  private abandonStart(): void {
    this.transition({ phase: "idle" });
    // A failed drain does not drain again: with two queued messages and a
    // start that keeps failing, the two would alternate without end.
    if (this.draining === null) this.drainQueue();
  }

  private consumeMessages(run: ChatBackendRun): Promise<void> {
    return pumpSessionRun(run, {
      durability: this.durability,
      boxRoot: this.boxRoot, model: this.resolvedModel, turns: this.turns, onContext: this.options.onContext,
      getSessionId: () => this.sessionId,
      noteRunMessage: () => { this.liveTasks.noteRunMessage(); }, leftovers: this.leftovers, isQuiet: () => this.messageQueue.length === 0 && this.draining === null && this.opening.size === 0, isMidTurn: () => lifecycleBusy(this.state),
      recordTurnMarker: (sessionId) => recordTurnMarkerForSession(this.boxRoot, sessionId),
      handleMessage: (msg) => { this.handleMessage(msg); void this.replyLock.settle(); },
      isStopping: () => this.state.phase === "stopping",
      toIdle: () => { if (this.state.phase !== "idle") this.transition({ phase: "idle" }); },
      releaseRunLock: () => this.runLock.release(),
      emitError: (err) => { this.emit("error", err); },
      emitClose: (code) => { this.liveTasks.closed(); this.emit("task-level", []); void this.replyLock.settle(); this.emit("close", code); }, // its tasks ended with it
      queueLength: () => this.messageQueue.length,
      drainQueue: () => this.drainQueue(),
      log,
    });
  }

  private handleMessage(msg: ChatMessage): void {
    // Capture the SDK-assigned session id on the first message.
    const assigned = captureAssignedSessionId({ msg, current: this.sessionId, sessionFile: this.sessionFile, boxRoot: this.boxRoot });
    if (assigned !== null) {
      this.sessionId = assigned;
      this.modelFile = this.options.modelFileForSession?.(assigned) ?? this.modelFile;
      // Only an explicit choice is promoted: a chat that never chose stays a
      // follower rather than freezing onto the default of its first turn.
      if (this.modelFile !== null && this.explicitModel !== null) saveCurrentModel(this.boxRoot, { modelFile: this.modelFile, model: this.explicitModel });
      // After the id is adopted: the registry's callback finds this session by it.
      log("session", `Got session ID: ${assigned}`); notifyAssigned(assigned, this.options.onSessionIdAssigned);
    }
    // Background-task events fire between turns (no per-turn SSE attached), so
    // wireSession bridges them to the global event bus, not the per-turn stream.
    if (msg.type === "task") { this.emit("task", msg.task); return; }
    if (msg.type === "task-level") { this.liveTasks.observe(msg.tasks); this.emit("task-level", msg.tasks); return; }
    // Accumulate assistant text for schedule parsing
    this.turnText = accumulateAssistantText(this.turnText, msg);

    this.emit("message", msg);

    if (msg.type === "result") {
      log("done", `Turn complete, is_error: ${msg.is_error}`);
      if (msg.is_error === true) warnErroredTurn({ sessionId: this.sessionId, msg });
      const completedText = this.turnText;
      this.turnText = "";
      // Turn done: streaming → ready (run stays open, isBusy() flips false).
      this.state = afterTurnResult(this.state);
      this.emit("done", msg);
      if (completedText) {
        this.emit("turn-text", completedText);
        // Apply any <chat-app> mutation tags the agent emitted in this turn.
        // Done after the busy flag flips so listeners reacting to features-changed
        // can call setFeature etc. without hitting the in-flight check.
        applyAgentTurnDeltas(this.features, completedText);
      }
      // A run that reads closed is ending (a lost Codex app-server): its close handler drains the queue into a fresh run.
      if (this.liveRun() !== null) this.drainQueue();
    }
  }

  /**
   * Queue a message for delivery after the current turn completes.
   * Accepts either a plain string (back-compat) or a ChatSendInput with images.
   */
  enqueue(message: string | ChatSendInput): void {
    const input: ChatSendInput = typeof message === "string" ? { text: message } : message;
    log("enqueue", `Queued message (${input.text.length} chars, ${(input.images ?? []).length} image(s), queue size: ${this.messageQueue.length + 1})`);
    this.messageQueue.push(input); this.turns.noteQueued(input);
  }

  /**
   * Send queued messages after a turn completes.
   * Combines the queued inputs into a single turn — text joined with
   * blank lines, image attachments concatenated (with per-message id
   * offsets to prevent `[imageN]` token collisions).
   */
  private drainQueue(): void {
    drainSessionQueue({ queue: this.messageQueue, paused: this.maintenancePaused,
      // Checked at admission (no run started for a taken drain) and again at dispatch, after the awaits between; once dispatched, a stop no longer marks them.
      send: async (input, queued) => { this.draining = queued; try { return await this.send(input, { independent: true, onAdmitted: () => { assertDrainHeld(queued); this.turns.takeQueued(queued); }, onDispatch: () => { assertDrainHeld(queued); this.draining = null; } }); } finally { this.draining = null; } },
      // A queued drain often has no "error" listener, and an unheard "error" throws (see start-refusal.ts); the drain has already logged it.
      onError: (error) => { if (this.listenerCount("error") > 0) this.emit("error", error); } });
  }

  /**
   * Send a message to claude. Starts a run if not running.
   * Returns false if a turn is already in progress.
   *
   * Accepts either a plain string (back-compat) or a ChatSendInput object
   * carrying the text plus any image attachments referenced by `[imageN]`
   * tokens in the text. `onAdmitted` runs synchronously once this send holds the turn; a throw abandons it.
   * `onDispatch` runs synchronously just before the content goes to the run, with no await between; a throw abandons it too.
   */
  async send(message: string | ChatSendInput, options?: { independent?: boolean; onAdmitted?: () => void; onDispatch?: () => void; onRefused?: (reason: string) => void }): Promise<boolean> {
    const enteredAt = (this.options.now ?? Date.now)(); let sent = false;
    const opening = (async () => {
      const work = await acquireBoxWork(this.boxRoot, { reason: "chat send", ...(options?.independent === true ? { inherited: null } : {}) });
      try { await this.replyLock.settle(); return await work.run(() => this.sendAdmitted(message, { ...options, enteredAt })); }
      finally { await work.release(); }
    })();
    this.opening.add(opening);
    try { sent = await opening; return sent; } finally { this.opening.delete(opening); if (!sent) this.settleLeftovers(); void this.replyLock.settle(); }
  }

  /** Commit what finished turns left, when the turn they waited for will not come. A turn in flight, or one opening, does it at its own end. */
  private settleLeftovers(): void { if (this.opening.size === 0 && !lifecycleBusy(this.state)) this.leftovers.abandoned(); }

  private async sendAdmitted(message: string | ChatSendInput, { onAdmitted, onDispatch, onRefused, enteredAt }: NonNullable<Parameters<ChatSession["send"]>[1]> & { enteredAt: number }): Promise<boolean> {
    if (this.isBusy()) { log("send", "Rejected — busy"); return false; }
    // A run that cannot start, or a live one whose provider setup is gone, is refused before admission (see start-refusal.ts); the awaits let a concurrent send in.
    const live = this.liveRun() !== null;
    if (!(await sendReadiness({ boxRoot: this.boxRoot, backend: this.backend, explicitModel: this.explicitModel, liveModel: live ? this.resolvedModel : null, startOptions: live ? null : await this.buildBackendStartOptions(), session: this, onRefused }))) { if (live) this.restart({ cause: END_CAUSES.providerChanged }); return false; }
    if (this.isBusy()) { log("send", "Rejected — busy"); return false; }

    const rawInput: ChatSendInput = typeof message === "string" ? { text: message } : message; this.preparingTurn = true; try { onAdmitted?.(); this.turns.open(enteredAt);

    // Composed BEFORE the run starts (it does filesystem I/O), and awaited
    // before run creation: observers of "a run exists" (drain-path tests,
    // callers polling the backend) expect run.send to follow run creation
    // with no awaits in between.
    const { content, dispatched } = await composeTurnContent(this.boxRoot, {
      rawInput,
      features: this.features,
      // "First message of this conversation", not "no id yet": a coined chat
      // has its id from mount, and its first turn still deserves the
      // first-message-only context (last activity, calendar, health).
      sessionStart: this.sessionId === null || this.coined.pending, landmarkDir: this.resolvedContextDir ?? null,
      healthGate: this.healthGate,
      chatId: this.sessionId, sessionId: this.liveTasks.ending() ? null : this.sessionId, // a run still closing has not finished its note
    });

    if (this.liveRun() === null) {
      await this.startRun();
    }

    const run = this.liveRun();
    if (run === null) {
      log("error", "Run not ready after start");
      return false;
    }

    // ready → streaming.
    onDispatch?.(); this.transition({ phase: "streaming", run });
    this.turnText = "";
    try {
      run.send(content, { clientComposed: rawInput.clientComposed === true });
    } catch (e) {
      // The dispatch itself failed. Step back to `ready` before rethrowing:
      // left in `streaming` the session reads as busy forever, with no result
      // coming to release it — the same wedge a failed start used to cause.
      this.state = afterTurnResult(this.state);
      log("send", `Dispatch failed, turn abandoned: ${errorMessage(e)}`);
      throw e;
    }
    dispatched(); this.turns.dispatched();
    return true;
    } finally { this.preparingTurn = false; this.turns.sendEnded(); }
  }

  /** Close an idle subprocess for maintenance without discarding its queued input; `reason` names the owner. */
  pauseForMaintenance(reason?: string): void { this.maintenancePaused = true;
    if (!this.isBusy()) this.restart({ cause: maintenanceCause(reason ?? "unnamed") });
  }

  resumeAfterMaintenance(): void { this.maintenancePaused = false;
    this.drainQueue();
  }

  /** Interrupt the current turn. */
  interrupt(): void {
    const run = this.liveRun();
    if (run === null) { log("interrupt", "No run to interrupt"); return; }
    log("interrupt", "Sending interrupt"); this.turns.interrupt();
    void run.interrupt().catch((e: unknown) => {
      log("interrupt", `Interrupt failed: ${e instanceof Error ? e.message : String(e)}`);
    });
  }

  /**
   * Choose this chat's model. `null` returns it to following the box default.
   * Persisted; takes effect on the next run, so the caller must restart to
   * apply it to a live one.
   */
  setModel(model: string | null): void {
    this.explicitModel = model;
    if (this.modelFile !== null) saveCurrentModel(this.boxRoot, { modelFile: this.modelFile, model });
  }

  /** This chat's own choice, and what a live run is using (`./model.ts`). */
  modelState(): { explicit: string | null; resolved: string | null } {
    return { explicit: this.explicitModel, resolved: this.isRunning() ? this.resolvedModel : null };
  }

  /** Current feature map with defaults applied. Safe to call before features
   *  are loaded — returns pure defaults until the lazy load completes. */
  getFeatures(): FeatureMap {
    return this.features.get();
  }

  /**
   * Set a single feature. Validates against the registry; throws for unknown
   * features or illegal values. Persists to session history if a session id
   * has been assigned. Emits `features-changed`.
   */
  async setFeature(name: string, value: string): Promise<void> {
    await this.features.set(name, value);
  }

  /**
   * Load a bounded window of conversation history from the session log.
   * The slice is explicit — there is no whole-transcript read to fall into.
   *
   * `fresh: true` (see `loadSessionHistory`) is for a caller that already
   * knows the transcript just changed — a post-turn-completion broadcast —
   * and must not join a scan that started before that change.
   */
  async getHistory(slice: SessionLogSlice, opts?: { fresh?: boolean }): Promise<SessionHistoryResult> {
    return loadSessionHistory(this.boxRoot, { sessionId: this.sessionId, slice, fresh: opts?.fresh ?? false });
  }

  /** `whenLeftoversSettled`: no commit of a finished turn's leftover files is under way (`./leftovers.ts`). */
  getSessionId(): string | null { return this.sessionId; } whenLeftoversSettled(): Promise<void> { return this.leftovers.settled(); }

  isRunning(): boolean { return this.liveRun() !== null; }

  /** A run the server is ending (`restart`, `stop`) stays busy until its close handler runs: its input is already closed,
   *  so a send then would be dropped; callers queue instead, and the close handler drains the queue into a fresh run. */
  isBusy(): boolean { return this.preparingTurn || lifecycleBusy(this.state) || this.liveTasks.ending(); }

  /** A background task is live and the run has not gone quiet (`./live-tasks.ts`). */
  isWorkingInBackground(): boolean { return this.isRunning() && this.liveTasks.isWorking(); }

  /** Live background tasks of the current run, stalled or not; none with no run. Maintenance counts them; a page that opens late reads them. */
  liveTaskList(): readonly LiveTaskEntry[] { return this.isRunning() ? this.liveTasks.list() : []; }

  /**
   * Stop the current run gracefully. Clears the pending queue so the
   * close handler won't auto-drain into a fresh run.
   *
   * The queue is lost whether or not a run is live: every caller discards the
   * session after this (or, for the live-cap eviction, its run). So every
   * input lost here, the queue and an in-flight drain's inputs alike, goes out
   * as "queue-dropped", which the route layer records as undelivered. An
   * in-flight drain may still deliver; the client reconciles that case.
   */
  stop(cause?: EndCause): void { this.turns.interrupt();
    const dropped = [...(this.draining?.splice(0) ?? []), ...this.messageQueue]; this.messageQueue = []; // the splice empties the drain's own list
    const run = this.liveRun();
    if (run !== null && (this.state.phase === "ready" || this.state.phase === "streaming")) {
      log("stop", "Stopping run");
      // → stopping: the close handler reads this phase as the intentional-stop
      // signal and won't drain the queue.
      this.transition({ phase: "stopping", run, wasBusy: lifecycleBusy(this.state) });
      endRun(run, { tasks: this.liveTasks, sessionId: this.sessionId, cause, discard: { graceMs: this.options.closeGraceMs } });
    }
    if (dropped.length > 0) this.emit("queue-dropped", dropped);
    this.settleLeftovers(); // the dropped queue may be the turn they waited for
  }

  /**
   * Restart the current run. Closes the existing one (if any) but
   * preserves the session id and any queued messages — the close handler
   * drains the queue into the fresh run so wedged sessions recover
   * without losing in-flight user messages.
   */
  restart(opts?: { cause?: EndCause }): void {
    const run = this.liveRun();
    if (run === null) {
      log("restart", "No run to restart");
      return;
    }
    // Leave the phase as-is (ready/streaming): the close handler sees it's not
    // "stopping" and drains the queue into a fresh run.
    log("restart", "Closing run — close handler will drain any queued messages"); this.turns.interrupt();
    endRun(run, { tasks: this.liveTasks, sessionId: this.sessionId, cause: opts?.cause });
  }

  /**
   * Reset the session — stop the run and clear the saved session ID.
   * The next send() will start a fresh conversation.
   */
  resetSession(): void {
    log("reset", "Resetting session");
    this.stop();
    this.sessionId = null;
    deleteSessionFile(this.boxRoot, this.sessionFile);
  }
}
