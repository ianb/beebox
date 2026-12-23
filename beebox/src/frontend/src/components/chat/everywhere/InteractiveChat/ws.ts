/**
 * Realtime + session-lifecycle effects for InteractiveChat: subscribes to the
 * global event stream over the shared WebSocket (schedule-fired, chat-history,
 * chat-complete, chat-user-message, chat-features-changed, and the secondary
 * events in `handleSecondaryEvent`), syncs the URL once the chat machine
 * learns its session id, and loads the voice config on mount.
 * Bundled into one hook so the component body isn't dominated by the event
 * dispatcher.
 */

import { errorMessage } from "@shared/error-guards";
import { useEffect, useCallback, useRef } from "react";
import { z } from "zod";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { useBusSubscription, type RealtimeEvent } from "../../../../hooks/useBusSubscription";
import { useBoxConversation } from "../conversation-context/context";
import { useDeferredResync } from "../../../../hooks/useDeferredResync";
import { busEventData } from "../../../../lib/bus-events";
import { createReconnectRefreshGate, type ReconnectRefreshGate } from "./reconnect-refresh-gate";
import { getApiBase } from "../../../../api";
import { getTTSClient } from "../../../../lib/audio/tts-client/client";
import { chatMute } from "../../../../lib/audio/chat-mute";
import { alarm } from "../../../../lib/audio/earcons";
import { isTTSVoice } from "../../../../lib/audio/speech-parsing/parse";
import { href, toSearch } from "../../../../lib/routing";
import { applyFeaturesChange } from "../../InteractiveChat-helpers";
import { fulfillLastAudioRequest } from "../../../../lib/audio/last-audio";
import { fulfillUiScanRequest } from "./ui-scan-request-handler";
import { bumpFileVersion } from "../../../../lib/file-version";
import type { AudioOverlayStore } from "../../audio-overlay-store";
import type { ChatEvent } from "../../../../machines/chat-types";
import type { LiveTaskEntry, TaskEvent } from "./background-tasks";
import type { CaptureLiveStatus } from "../../capture-bubble";
import type { ScreenshotRequest } from "./screenshot-request-handler";
import type { OpenCardRequest } from "./open-card-request-handler";
import { recordChatSendEnvironmentEvent } from "../../../../lib/chat-send-diagnostics";
import { noteTriggerChanged } from "./trigger-status-store";

/**
 * Server response shape of GET /api/chat/voice-config (mirrors the backend's
 * `CompiledSpeakingVoiceSchema`; see routes/chat-audio-routes.ts). `model` is
 * kept a plain optional string here — the caller re-validates it through
 * `isTTSVoice` before use, so the frontend needn't import the backend voice enum.
 */
const voiceConfigSchema = z.object({
  model: z.string().optional(),
  instructions: z.array(z.string()),
  // Kept a plain string for the same reason as `model`: the client only needs
  // it as a cache-key component, so it needn't import the backend enum.
  backend: z.string().optional(),
});

// An agent (or anything) wrote a box file. Stamp a fresh cache-buster for that
// path so chat images at the same URL re-fetch instead of showing the
// browser's in-memory copy. See lib/file-version.ts.
function stampFileVersion(data: { path: string; timestamp: string }): void {
  bumpFileVersion(data.path, data.timestamp.replace(/\D/g, ""));
}

/**
 * How soon after mount a first subscription start still counts as "this mount
 * established it" (so its REFRESH is redundant with the mount's own bootstrap).
 * Later than this and the socket was down at mount: the start is a reconnect,
 * and the preloaded history is old enough to be worth re-reading.
 */
const PROMPT_SUBSCRIPTION_MS = 5000;

/** True when an event tagged with `dataSessionId` belongs to this view's session. */
function forSession(dataSessionId: string | null, sessionId: string | null): boolean {
  return !(dataSessionId && sessionId && dataSessionId !== sessionId);
}

/**
 * Whether this view shows a message the box injected (`user: null`): only the
 * chat it was delivered to. One with no session id started a new chat that no
 * view is showing ("Decide for me" starts one in the background), and a chat
 * with no id yet is not the chat any delivery named. {@link forSession}
 * matches a null id on either side, so such a message appeared in whatever
 * chat was open, as the person's own, and stayed there until a reload.
 */
export function holdsInjectedMessage(eventSessionId: string | null, sessionId: string | null): boolean {
  return eventSessionId !== null && sessionId === eventSessionId;
}

/**
 * True when this tab has its own session assigned AND it's the exact one an
 * audio-review event (`chat-retranscription` / `chat-audio-consulted`)
 * targets. Unlike {@link forSession}, there is no null-permissive default —
 * a null `sessionId` (session not yet assigned) never matches, even though
 * `forSession(x, null)` would. A point-to-point report has one intended
 * recipient tab; broadcast-style adoption doesn't apply here.
 */
export function matchesOwnSession(sessionId: string | null, eventSessionId: string): boolean {
  return sessionId !== null && sessionId === eventSessionId;
}

interface SecondaryEventDeps {
  sessionId: string | null;
  sessionInput: string;
  /** True when this tab has its own turn in flight — gates broadcast adoption. */
  isStreaming: boolean;
  send: (event: ChatEvent) => void;
  setChatFeatures: (features: Record<string, string>) => void;
  onTaskEvent: (task: TaskEvent) => void;
  /** The full live background-task set for a session (replace semantics). */
  onTaskLevel: (tasks: LiveTaskEntry[]) => void;
  /** A capture staging session changed state — refine the pending bubble. */
  onCaptureStatus: (data: { stagingId: string; status: CaptureLiveStatus }) => void;
  /** The agent asked this session's tab for a screenshot (`bbx chat screenshot`). */
  onScreenshotRequest: (request: ScreenshotRequest) => void;
  /** The agent asked this session's tab to open a card (`bbx chat open`). */
  onOpenCardRequest: (request: OpenCardRequest) => void;
  /** Written by the two audio-review events; read by `UserMessage`'s badges. */
  audioOverlayStore: AudioOverlayStore;
}

/**
 * Dispatch the lower-frequency / session-lifecycle events (background
 * tasks, file changes, feature toggles, session assignment). Split out of the
 * main dispatcher to keep each handler's branching legible.
 */
function handleSecondaryEvent(event: RealtimeEvent, deps: SecondaryEventDeps): void {
  const { sessionId, setChatFeatures, onTaskEvent, onTaskLevel, onCaptureStatus, onScreenshotRequest, onOpenCardRequest, audioOverlayStore } = deps;
  const capture = busEventData(event, "capture-status");
  if (capture) {
    // `sessionId` on the event is null until delivery, so we don't filter by
    // session here — the bubble hook refetches its session-scoped query and
    // keys the live status by stagingId, ignoring ids not in this chat.
    onCaptureStatus({ stagingId: capture.stagingId, status: capture.status });
    return;
  }
  const task = busEventData(event, "chat-task");
  if (task) {
    if (forSession(task.sessionId, sessionId)) onTaskEvent(task.task);
    return;
  }
  const taskLevel = busEventData(event, "chat-task-level");
  if (taskLevel) {
    if (taskLevel.sessionId === sessionId) onTaskLevel(taskLevel.tasks);
    return;
  }
  const fileChange = busEventData(event, "file-change");
  if (fileChange) {
    stampFileVersion(fileChange);
    return;
  }
  const lastAudio = busEventData(event, "chat-last-audio-request");
  if (lastAudio) {
    // The box agent ran `bbx chat get-last-audio --message <id>` — answer
    // only if this tab holds the exact recording requested (or "none"; the
    // server waits out other tabs), tagged with this tab's own session id
    // (null before assignment).
    void fulfillLastAudioRequest(lastAudio.requestId, { messageId: lastAudio.messageId, sessionId });
    return;
  }
  const retranscription = busEventData(event, "chat-retranscription");
  if (retranscription) {
    if (matchesOwnSession(sessionId, retranscription.sessionId)) {
      audioOverlayStore.applyRetranscription(retranscription.messageId, {
        newText: retranscription.newText,
        service: retranscription.service,
        diarized: retranscription.diarized,
        recordedAt: retranscription.recordedAt,
      });
    }
    return;
  }
  const audioConsulted = busEventData(event, "chat-audio-consulted");
  if (audioConsulted) {
    if (matchesOwnSession(sessionId, audioConsulted.sessionId)) {
      audioOverlayStore.applyConsulted(audioConsulted.messageId, audioConsulted.question);
    }
    return;
  }
  const screenshot = busEventData(event, "screenshot-request");
  if (screenshot) {
    // The box agent ran `bbx chat screenshot`. The handler matches this view's
    // session EXACTLY (never `forSession`), acks, and runs the consent flow.
    onScreenshotRequest(screenshot);
    return;
  }
  const uiScan = busEventData(event, "ui-scan-request");
  if (uiScan) {
    // The box agent ran `bbx chat ui`. The handler matches this view's session
    // EXACTLY (never `forSession`), acks, scans the live document and posts it.
    // No popup and no state, so it is called directly rather than through a
    // controller — same shape as `fulfillLastAudioRequest` above.
    void fulfillUiScanRequest(uiScan, sessionId).catch((e) => {
      console.warn(`[ui-scan] request handling failed: ${errorMessage(e)}`);
    });
    return;
  }
  const openCard = busEventData(event, "open-card-request");
  if (openCard) {
    // The box agent ran `bbx chat open`. The handler matches this view's
    // session exactly and acts only while the page is visible.
    onOpenCardRequest(openCard);
    return;
  }
  const features = busEventData(event, "chat-features-changed");
  if (features) {
    applyFeaturesChange({ data: features, currentSessionId: sessionId, setFeatures: setChatFeatures });
    return;
  }

}

export function useChatWs(opts: {
  shellManaged?: boolean;
  sessionId: string | null;
  sessionInput: string;
  boxSlug: string | undefined;
  currentUser: { email: string } | null | undefined;
  /** This tab has a turn streaming/refreshing — gates broadcast session adoption. */
  isStreaming: boolean;
  send: (event: ChatEvent) => void;
  fetchSchedules: () => void;
  setChatFeatures: (features: Record<string, string>) => void;
  onTaskEvent: (task: TaskEvent) => void;
  onTaskLevel: (tasks: LiveTaskEntry[]) => void;
  /** Re-read the live background-task set: level signals sent while the socket was down are not replayed. */
  resyncTasks: () => void;
  onCaptureStatus: (data: { stagingId: string; status: CaptureLiveStatus }) => void;
  onScreenshotRequest: (request: ScreenshotRequest) => void;
  onOpenCardRequest: (request: OpenCardRequest) => void;
  /** Called immediately before assignment rewrites the fresh-chat URL. */
  onSessionAssignment?: (sessionId: string) => void;
  /** Written by the two audio-review events; read by `UserMessage`'s badges. */
  audioOverlayStore: AudioOverlayStore;
}): { connected: boolean } {
  const { sessionId, sessionInput, boxSlug, currentUser, isStreaming, send, fetchSchedules, setChatFeatures, onTaskEvent, onTaskLevel, resyncTasks, onCaptureStatus, onScreenshotRequest, onOpenCardRequest, onSessionAssignment, audioOverlayStore } = opts;
  const ensureReservation = useBoxConversation()?.ensureReservation;
  const navigate = useNavigate();
  const search = useSearch({ strict: false });
  // Rate-gates reconnect-driven REFRESHes: a connect within PROMPT_SUBSCRIPTION_MS
  // of the last one (or of mount, before the first) is redundant — either this
  // mount's own bootstrap just loaded history, or the socket is flapping and
  // already got a fresh REFRESH moments ago. Built once per mount (a session
  // switch remounts this hook, so its baseline is likewise a fresh mount);
  // `shouldRefresh()` re-evaluates on every later reconnect too, not just the
  // first — a flapping socket used to send one REFRESH per flap.
  const refreshGateRef = useRef<ReconnectRefreshGate | null>(null);
  useEffect(() => {
    const gate = createReconnectRefreshGate({ minIntervalMs: PROMPT_SUBSCRIPTION_MS, baselineAt: Date.now() });
    refreshGateRef.current = gate;
    // Cancel any pending trailing refresh timer on unmount — a session switch
    // remounts this hook, and a stale timer firing into a torn-down closure
    // would REFRESH the wrong (or a since-unmounted) session.
    return () => {
      gate.dispose();
      refreshGateRef.current = null;
    };
  }, []);

  // A reconnect-driven REFRESH is deferred while the tab is hidden — a
  // backgrounded tab shouldn't round-trip chat history until it's looked at
  // again — and fires once on becoming visible, no matter how many reconnects
  // (gate-eligible or not) accumulated in the meantime.
  const triggerRefresh = useDeferredResync(useCallback(() => {
    async function refresh() {
      try { if (sessionId) await ensureReservation?.(sessionId); }
      catch (error) { console.warn("Conversation reservation could not be refreshed", error); }
      send({ type: "REFRESH" });
    }
    void refresh();
  }, [send, sessionId, ensureReservation]));

  // Subscribe to the box event stream over the shared WebSocket: schedule-fired,
  // chat-history, chat-complete, chat-user-message (and its undelivered and
  // discarded markers), and the secondary events.
  // Events tagged with a sessionId are filtered to this view's session only.
  const { connected } = useBusSubscription({
    onConnect: useCallback(() => {
      recordChatSendEnvironmentEvent("bus-ws-connect");
      console.debug("[chatfsm] ws-connect");
      // Re-sync on every RE-connect: a full history REFRESH backs up the
      // subscription's automatic lastEventId replay for gaps that exceed the
      // event-bus retention window. REFRESH is ignored in streaming, so it's
      // safe to dispatch unconditionally (once the gate clears it). A
      // reconnect inside the gate's window isn't dropped — the gate arms a
      // trailing timer so it's still eventually serviced.
      refreshGateRef.current?.notifyReconnect(triggerRefresh);
      resyncTasks();
    }, [triggerRefresh, resyncTasks]),
    onError: useCallback(() => { recordChatSendEnvironmentEvent("bus-ws-error"); }, []),
    onEvent: useCallback((event: RealtimeEvent) => {
      const scheduleFired = busEventData(event, "schedule-fired");
      const history = busEventData(event, "chat-history");
      const complete = busEventData(event, "chat-complete");
      const userMessage = busEventData(event, "chat-user-message");
      const undelivered = busEventData(event, "chat-user-message-undelivered");
      const discarded = busEventData(event, "chat-user-message-discarded");
      const triggerChanged = busEventData(event, "trigger-changed");
      if (triggerChanged) {
        if (forSession(triggerChanged.sessionId, sessionId) && sessionId) noteTriggerChanged(sessionId);
        return;
      }
      if (scheduleFired) {
        if (scheduleFired.alarm) {
          alarm.play();
        }
        if (scheduleFired.announce && !chatMute().get()) {
          const tts = getTTSClient();
          tts.speak(scheduleFired.announce).catch(() => {});
        }
        fetchSchedules();
      } else if (history) {
        if (!forSession(history.sessionId, sessionId)) return;
        console.debug(`[chatfsm] ws-chat-history entries=${history.entries.length}`);
        send({ type: "SET_MESSAGES", messages: history.entries, sessionId: history.sessionId });
        fetchSchedules();
      } else if (complete) {
        if (!forSession(complete.sessionId, sessionId)) return;
        console.debug("[chatfsm] ws-chat-complete");
        // Agent turn completed — refresh history to pick up the response.
        send({ type: "REFRESH" });
      } else if (userMessage) {
        if (!forSession(userMessage.sessionId, sessionId)) return;
        // A person's turn can expire a trigger by its turn count with no event of its own; the status line rechecks.
        if (sessionId) noteTriggerChanged(sessionId);
        if (userMessage.user === null && !holdsInjectedMessage(userMessage.sessionId, sessionId)) return;
        if (userMessage.user === null) {
          // SERVER-INJECTED message — a delivered `<upload>` batch or `<capture>`
          // (`core/chat/session/deliver-user-message.ts` emits `user: null`).
          // Nothing in this client initiated it, so without a refresh the message
          // and the agent turn it starts are both invisible until a manual
          // reload — which is exactly what a boxholder hit after a bulk upload
          // (2026-08-01): photos landed, the agent replied, and the chat showed
          // neither until they reloaded the page.
          //
          // REFRESH is ignored while streaming, so this can't disturb a turn this
          // client is already following. The refresh can also beat the
          // transcript write, so the message is held on screen until it lands.
          send({ type: "INJECTED_USER_MESSAGE", message: userMessage.message, timestamp: userMessage.timestamp });
          send({ type: "REFRESH" });
        } else if (currentUser && userMessage.user.email !== currentUser.email) {
          send({
            type: "OTHER_USER_MESSAGE",
            message: userMessage.message,
            userName: userMessage.user.name,
            timestamp: userMessage.timestamp,
            ...(userMessage.messageId !== undefined ? { messageId: userMessage.messageId } : {}),
          });
        }
      } else if (undelivered) {
        if (!forSession(undelivered.sessionId, sessionId)) return;
        send({ type: "MESSAGE_UNDELIVERED", messageId: undelivered.messageId });
      } else if (discarded) {
        if (!forSession(discarded.sessionId, sessionId)) return;
        send({ type: "MESSAGE_DISCARDED", messageId: discarded.messageId });
      } else {
        handleSecondaryEvent(event, { sessionId, sessionInput, isStreaming, send, setChatFeatures, onTaskEvent, onTaskLevel, onCaptureStatus, onScreenshotRequest, onOpenCardRequest, audioOverlayStore });
      }
    }, [fetchSchedules, send, currentUser, sessionId, sessionInput, isStreaming, setChatFeatures, onTaskEvent, onTaskLevel, onCaptureStatus, onScreenshotRequest, onOpenCardRequest, audioOverlayStore]),
  });

  // Update the URL when the machine learns the assigned session id. It learns
  // it two ways: the in-stream `system/init` (first frame of every turn,
  // dispatched from chatMachine's streamActor as SESSION_ASSIGNED), or, when
  // the live view dropped before that frame, a refresh that looks the accepted
  // turn up (`events.turnSession`). The `chat-session-assigned` bus event does
  // not reach the machine. `replace: true` so reload lands on the right
  // session.
  useEffect(() => {
    if (opts.shellManaged === true) return;
    if (sessionInput !== "new") return;
    if (!sessionId) return;
    onSessionAssignment?.(sessionId);
    // Spread the previous search so a live `?card=` (and any other param)
    // survives the id assignment — a fresh `{ session }` object would drop it.
    // toSearch() is the sanctioned router-boundary escape hatch (see routing.ts).
    // navigate()'s promise only rejects on a superseded/redirected
    // navigation (not a user-facing failure) -- fire-and-forget.
    void navigate({
      to: href(`/${boxSlug}/chat`),
      search: toSearch({ ...search, session: sessionId }),
      replace: true,
    });
  }, [sessionInput, sessionId, navigate, boxSlug, search, onSessionAssignment, opts.shellManaged]);

  // Load voice config from personality on mount
  useEffect(() => {
    const tts = getTTSClient();
    fetch(`${getApiBase()}/chat/voice-config`)
      .then((r) => r.json())
      .then((raw) => {
        const parsed = voiceConfigSchema.safeParse(raw);
        if (!parsed.success) {
          console.warn("[chat] voice-config response malformed; using defaults", parsed.error.message);
          return;
        }
        const config = parsed.data;
        if (config.model && isTTSVoice(config.model)) {
          tts.setVoiceConfig({ voice: config.model });
        }
        if (config.instructions.length > 0) {
          tts.setVoiceConfig({ baseInstructions: config.instructions.join(" ") });
        }
        // Part of the audio cache key: without it, switching backend replays
        // the previous engine's voice from cache until a reload.
        if (config.backend !== undefined) {
          tts.setVoiceConfig({ backend: config.backend });
        }
      })
      .catch((e) => {
        console.warn("[chat] voice-config fetch failed; using defaults", e);
      })
      .finally(() => {
        tts.markConfigLoaded();
      });
  }, []);

  return { connected };
}
