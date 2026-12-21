/**
 * Chat routes - Per-session conversational interface to a box's Claude agent.
 *
 * Sessions are addressed by id. The route layer routes each request to a
 * `ChatSession` instance via `ChatSessionRegistry`. Bare-`/chat` clients
 * resolve the "most-active" pointer to find a default session id.
 *
 * The individual handlers live in sibling modules, each handed a shared
 * {@link ChatRoutesContext} (registry, schedule manager, event bus, dedup map):
 *
 * - chat-send-routes.ts    — POST /api/chat/send, /api/chat/self-note
 * - user-message-sender.ts — delivery shared by /api/chat/send and quickChat
 * - chat-audio-routes.ts   — transcribe-audio, voice-config, tts, transcribe-ws
 * - strip-routes.ts        — POST /api/chat/strip (`bbx chat strip`)
 *
 * Session controls (history, sessions, status, set-model, set-feature,
 * interrupt, restart, schedules) moved to the chat **tRPC** router; they reach
 * the live registry/schedule manager through `webapp/chat-runtime.ts`, which
 * this module populates.
 *
 * This module owns the wiring that the raw handlers share: registry lifecycle,
 * per-session event bridging to the bus, and the schedule manager that fires
 * timers back into the session that created them (chat-schedule-fire.ts).
 */

import type { FastifyInstance } from "fastify";
import { type ChatSendInput, type ChatSession, type TaskEvent } from "../../../core/chat/session/run/core.js";
import type { LiveTaskEntry } from "../../../core/chat/message-types.js";
import { ChatSessionRegistry } from "../../../core/chat/session/registry/core.js";
import { wakeOnSettledSubagents } from "./subagent-wake.js";
import type { ChatBackend } from "../../../services/claude-chat-types.js";
import type { ChatBootstrap, ChatSessionOptions } from "../../../core/chat/session/options.js";
import { getMostActive } from "../../../core/chat/session/history.js";
import { runBackfillIfNeeded } from "../../../core/chat/session/backfill.js";
import { reconcileChatHusks } from "../../../core/chat/husk.js";
import type { EventBus } from "../../../core/event-bus/core.js";
import type { TtsService } from "../../../services/tts.js";
import { ChatScheduleManager, parseScheduleTags, parseCancelScheduleTags } from "../../../core/chat/schedules/core.js";
import { fireChatSchedule } from "./schedule-fire.js";
import { startInterruptedWakes } from "./interrupted-wake.js";
import { escapeXmlAttr } from "../../../shared/self-note.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { notifyTurnCallouts } from "../../../core/chat/callout-tags.js";
import { registerChatUploadRoutes } from "./uploads.js";
import { registerLargeUploadRoutes } from "./large-upload.js";
import type { ChatRoutesContext } from "./context.js";
import { setChatRuntime, clearChatRuntime } from "../../chat-runtime.js";
import { startTriggerRunner } from "./triggers.js";
import { registerChatSendRoutes } from "./send-routes.js";
import { createInFlightSends, loadProcessedMessageIds } from "./send-dedup.js";
import { createUserMessageSender } from "./user-message-sender.js";
import { resolveSendTargetResult } from "./send-target.js";
import { registerChatAudioRoutes } from "./audio-routes.js";
import { registerChatLastAudioRoutes } from "./last-audio-routes.js";
import { registerChatAudioReviewRoutes } from "./audio-review-routes.js";
import { registerChatScreenshotRoutes } from "./screenshot-routes.js";
import { registerChatUiRoutes } from "./ui-routes.js";
import { registerChatOpenRoutes } from "./open-routes.js";
import { registerChatStripRoutes } from "./strip-routes.js";
import { chatModelFileForSession } from "../../../core/chat/session/state.js";
import { wireAfterTurnTitling } from "../../../core/chat/review/after-turn.js";
import { createSdkChatReviewer } from "../../../core/chat/review/reviewer.js";
import { getBoxTime } from "../../../lib/time.js";
import { getOwnerEmail } from "../../auth.js";

interface RegisterChatRoutesOptions {
  server: FastifyInstance;
  boxRoot: string;
  eventBus: EventBus;
  openaiAudio?: TtsService | undefined;
  /** Enable local speech-test facilities. Production leaves this false. */
  devSurfaces?: boolean | undefined;
  /**
   * If true, eagerly pre-warm a Claude subprocess so the first "new chat"
   * send doesn't pay spawn + initialize latency. Production servers set
   * this; tests leave it off so spawning a real Claude subprocess doesn't
   * hold the test runner open.
   */
  prewarmChat?: boolean | undefined;
  /** Backend for every session this box creates; production omits it. */
  chatBackend?: ChatBackend | undefined;
  /** Every session's pre-run step (`ChatSessionOptions.bootstrap`); null means none. */
  chatBootstrap: ChatBootstrap | null;
}

/**
 * Register chat routes on the Fastify server.
 */
export { resolveMobileSender } from "./helpers.js";

/**
 * Each session's options. Partial-message streaming is on so the per-turn SSE
 * feed delivers token-level text deltas to the frontend; the chat machine and
 * the speech queue pick them up live.
 */
function sessionOptions(sessionId: string | null, chatBootstrap: ChatBootstrap | null): ChatSessionOptions {
  return {
    includePartialMessages: true,
    // A session with no id yet has made no choice, so it has no file: it
    // follows the box default until someone picks a model for it, and only
    // then does it get a file of its own.
    modelFile: sessionId === null ? null : chatModelFileForSession(sessionId),
    modelFileForSession: chatModelFileForSession,
    ...(chatBootstrap === null ? {} : { bootstrap: chatBootstrap }),
  };
}

export async function registerChatRoutes(options: RegisterChatRoutesOptions): Promise<void> {
  const { server, boxRoot, eventBus, openaiAudio, prewarmChat, chatBackend, chatBootstrap } = options;
  const devSurfaces = options.devSurfaces === true;

  // File-upload endpoint for chat attachments (writes to <boxRoot>/tmp/).
  await registerChatUploadRoutes({ server, boxRoot });
  registerLargeUploadRoutes({ server, boxRoot });

  // One-shot backfill of pre-existing chat sessions into the history file,
  // then the husk reconcile that gives each of them a card. Husks are what the
  // picker and the history dropdown enumerate, so the reconcile must run AFTER
  // the history backfill — run concurrently it can read a history the backfill
  // hasn't finished writing and leave those sessions card-less. Both stay off
  // the boot critical path; the reconcile is idempotent and repeats each boot,
  // so a session that misses this pass is picked up by the next one.
  // See plan:chat-husks.
  const maintenance = runBackfillIfNeeded(boxRoot).then(() => reconcileChatHusks(boxRoot)).catch((e: unknown) => {
    console.error("[chat] session backfill failed:", e instanceof Error ? e.message : e);
  });
  // Registration starts maintenance in the background, but shutdown still owns
  // its lifetime. Tests and production teardown may remove the box immediately
  // after Fastify closes; wait here so the task cannot write into a disappearing
  // directory after `server.close()` has resolved.
  server.addHook("onClose", () => maintenance);

  // Per-box registry of ChatSession instances, keyed by sessionId.
  const registry = new ChatSessionRegistry(boxRoot, {
    ...(chatBackend !== undefined ? { backend: chatBackend } : {}),
    buildSessionOptions: (sessionId) => sessionOptions(sessionId, chatBootstrap),
  });
  registry.startCleanup();
  if (prewarmChat === true) {
    // Pre-warm a Claude subprocess against the default chat options so the
    // first "new chat" send doesn't pay spawn + initialize latency.
    void registry.prewarm().catch((e: unknown) => {
      console.error("[chat] prewarm failed:", e instanceof Error ? e.message : e);
    });
  }

  // Wire any session in the registry to the global event bus on creation.
  // Each entry's events get tagged with sessionId so the frontend can filter.
  const wired = new WeakSet<ChatSession>();
  const titleReviewer = createSdkChatReviewer({ boxRoot });
  function wireSession(session: ChatSession): void {
    if (wired.has(session)) return;
    wired.add(session);

    // Parse schedule tags out of completed turns.
    session.on("turn-text", (text: string) => {
      const rejected: string[] = [];
      const reject = (label: string, reason: string): void => { rejected.push(`<schedule label="${escapeXmlAttr(label)}">: ${reason}`); };
      const newSchedules = parseScheduleTags(text, { onRejected: reject });
      // Stamp each schedule with the emitting session's id so its fire lands
      // back in this conversation. The id is assigned by the time a turn
      // completes; if it's somehow still null, omit it (falls back to the
      // most-active session, like a legacy entry).
      const sessionId = session.getSessionId();
      for (const s of newSchedules) {
        try {
          scheduleManager.addSchedule(sessionId !== null ? { ...s, sessionId } : s);
        } catch (error) {
          console.warn(`[chat] <schedule label="${s.label}"> was not set:`, errorMessage(error));
          reject(s.label, errorMessage(error));
        }
      }
      // The turn has already told the user; the next one must correct it.
      if (rejected.length > 0) {
        session.enqueue({ text: `<self-note>\nNot set, so tell the user: ${rejected.join("; ")}. Use bbx remind.\n</self-note>`, clientComposed: true });
      }
      const cancels = parseCancelScheduleTags(text);
      for (const label of cancels) {
        scheduleManager.cancelByLabel(label);
      }
      // A turn's callouts reach the person as one notification.
      if (sessionId === null) return;
      notifyTurnCallouts(boxRoot, { text, sessionId }).catch((e: unknown) => {
        console.error(`[chat] could not send the callout notification for session ${sessionId}:`, e);
      });
    });

    // Broadcast turn-end so other tabs / the schedule fallback know.
    session.on("done", () => {
      eventBus.emit("chat-complete", {
        sessionId: session.getSessionId(),
        timestamp: new Date().toISOString(),
      });
    });

    // A stop dropped queued messages the box had accepted: record each one the
    // client can name, so the chat shows it as not delivered instead of queued.
    // Self-notes carry no id and drop unrecorded, as nobody is waiting on them.
    session.on("queue-dropped", (dropped: ChatSendInput[]) => {
      for (const { messageId } of dropped) {
        if (messageId === undefined) continue;
        eventBus.emit("chat-user-message-undelivered", {
          sessionId: session.getSessionId(),
          messageId,
          timestamp: new Date().toISOString(),
        });
      }
    });

    // Title the chat once its first exchange or two say what it is about,
    // instead of leaving it untitled until the nightly review.
    wireAfterTurnTitling(session, {
      boxRoot,
      reviewer: titleReviewer,
      now: () => getBoxTime(boxRoot),
      ownerEmail: getOwnerEmail,
      onTitled: (titled) => { eventBus.emit("chat-title-changed", titled); },
    });

    // Bridge background-task lifecycle events (started / progress / settled)
    // onto the shared bus, tagged with the session id. Transient because
    // progress is ephemeral — terminal state is recoverable from the
    // settled <task-notification> already persisted in the transcript.
    session.on("task", (task: TaskEvent) => {
      eventBus.emitTransient("chat-task", {
        sessionId: session.getSessionId(),
        task,
      });
    });
    // A sub-agent the backend will not report to the agent: take a turn when idle.
    wakeOnSettledSubagents({ registry, eventBus, session });

    // The level signal for the same strip: the full live set, which the
    // client swaps in wholesale so a missed `settled` cannot wedge a pill.
    // A session with no id yet has no earlier process whose tasks could
    // linger, and a null id would replace every open tab's set.
    session.on("task-level", (tasks: LiveTaskEntry[]) => {
      const sessionId = session.getSessionId();
      if (sessionId === null) return;
      eventBus.emitTransient("chat-task-level", { sessionId, tasks });
    });

    // Bridge per-session feature changes (from setFeature or agent deltas)
    // out to the shared event bus so subscribed clients sync.
    session.on("features-changed", (payload: { features: Record<string, string> }) => {
      const sessionId = session.getSessionId();
      if (sessionId === null) return;
      eventBus.emitTransient("chat-features-changed", {
        sessionId,
        features: payload.features,
      });
    });
  }

  // Schedule manager — fires each schedule back into its originating session
  // (see chat-schedule-fire.ts); legacy entries without a session id fall back
  // to the most-active one.
  const scheduleManager = new ChatScheduleManager(boxRoot, {
    onFire: ({ schedule }) => fireChatSchedule({ boxRoot, registry, eventBus, wireSession }, schedule),
  });
  const stopInterruptedWakes = startInterruptedWakes({ boxRoot, registry, eventBus, wireSession });

  // Shared context handed to each route module.
  const ctx: ChatRoutesContext = {
    server,
    boxRoot,
    eventBus,
    openaiAudio,
    devSurfaces,
    registry,
    scheduleManager,
    wireSession,
    // Track recently processed message IDs to prevent duplicate sends on retry.
    // Map of messageId → timestamp. Hydrated from disk so a restart between a
    // send and its retry still dedupes; pruned/persisted by /send.
    processedMessageIds: loadProcessedMessageIds(boxRoot),
  };

  // One sender per box: the send route and `quickChat` share its durable
  // message-id claims and its in-flight table, so one message id posts once
  // whichever path delivers it. Volatile claims live for one request each, so
  // they belong to this registration — not to the persisted map, which
  // outlives the process.
  const sendUserMessage = createUserMessageSender({
    boxRoot,
    eventBus,
    registry,
    scheduleManager,
    wireSession,
    processedMessageIds: ctx.processedMessageIds,
    inFlightSends: createInFlightSends(),
  });

  // Expose the live registry + schedule manager to the chat tRPC procedures
  // (session controls live in tRPC; see webapp/chat-runtime.ts).
  setChatRuntime(boxRoot, {
    registry,
    scheduleManager,
    wireSession,
    maintenance,
    resolveSendTarget: (args) => resolveSendTargetResult(ctx, args),
    sendUserMessage,
  });

  const stopTriggerRunner = startTriggerRunner({ boxRoot, eventBus, registry, wireSession });

  server.get("/api/chat/default", async () => {
    const sessionId = await getMostActive(boxRoot);
    return { sessionId };
  });

  registerChatSendRoutes(ctx, { sendUserMessage });
  registerChatAudioRoutes(ctx);
  registerChatLastAudioRoutes(ctx);
  registerChatAudioReviewRoutes(ctx);
  registerChatScreenshotRoutes(ctx);
  registerChatUiRoutes(ctx);
  registerChatOpenRoutes(ctx);
  registerChatStripRoutes(ctx);

  // Surface session-id assignments as SSE events so a tab waiting on a
  // pending "new" send can pick up the real id and update its URL.
  registry.on("session-assigned", ({ sessionId }: { sessionId: string }) => {
    eventBus.emit("chat-session-assigned", { sessionId });
  });

  // Tear down the registry on server close so subprocesses don't linger.
  server.addHook("onClose", async () => {
    stopTriggerRunner();
    clearChatRuntime(boxRoot);
    stopInterruptedWakes();
    await registry.shutdown();
  });
}
