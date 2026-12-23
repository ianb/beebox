import { useWorkspace } from "../../workspace/WorkspaceProvider/provider";
import { invariant } from "@shared/invariant";
/**
 * InteractiveChat - the live chat UI for the box's conversational assistant.
 *
 * Streams messages from the backend ChatSession via SSE.
 * User input is wrapped in <typed> tags before sending.
 * User messages are right-aligned dark bubbles; assistant uses markdown.
 *
 * The box shell keeps this input owner mounted across navigation. Session
 * actors are selected or pinned independently, so switching conversations
 * replaces the transcript without discarding the draft or microphone.
 */

import { useState, useRef, useCallback, useEffect, useMemo, type ReactNode } from "react";
import { createAudioOverlayStore } from "../../audio-overlay-store";
import { useReportDictating } from "../../../../lib/composing";
// search params read via window.location — avoids coupling to route definition
import { useConversationMachine } from "../../conversation/use-conversation-machine";
import { ActivityScopeProvider, useChatActivityScope } from "../../../../lib/activity/scope";
import type { ConversationTarget, ConversationSelection, AttentionSnapshot } from "@shared/chat-composer-binding.js";
import type { ChatInitialLoad } from "../../../../machines/chat-types";
import { groupMessages } from "../../ChatMessages/view";
import { useCurrentUser } from "../../../../hooks/useCurrentUser";
import { useParams } from "@tanstack/react-router";
import { trpc } from "../../../../lib/trpc/client";

import { useEmissionDispatch } from "./dispatch";
import { useEmissionPersistence } from "../../../../hooks/useEmissionPersistence";
import { useRecoveryWidgets } from "./recovery";
import { useChatMute, useChatSchedules, usePendingMessagePoll } from "./hooks";
import { useChatModelFeatures } from "./use-chat-model";
import { useProcessingStatusPoll } from "./processing-status-display";
import { useChatCatchUp } from "./catch-up";
import { useCompanionCard } from "../../InteractiveChat-card-hooks";
import { useChatAttachments, useEnsureComposerVisible } from "../../InteractiveChat-attachments/attachments";
import { SendWaitProvider } from "../../conversation/send-wait";
import { useChatSelections } from "./selections";
import { useChatVoice } from "./voice";
import { useChatWs } from "./ws";
import { useChatActions } from "./actions";
import { useBackgroundTasks } from "./BackgroundTasks";
import { InteractiveChatBody } from "./view";
import { createInputStoreAdapter, InputStoreProvider } from "../../input-store";
import type { EmissionStore } from "../../../../input/emission-store";
import { useCaptureBubbles } from "../../useCaptureBubbles";
import { lazyOverlay } from "../../../../lib/lazy-component";
import { captureModeForRequest } from "../../../../lib/capture-intent";
import type { CaptureExit } from "../../../../pages/capture/useCaptureSession/hook";
import { useScreenshotRequests } from "./screenshot-request-handler";
import { useOpenCardRequests } from "./open-card-request-handler";
import { useNativeBridges } from "./use-native-bridge";
import { useWorking } from "../../../DocumentTitle";
import { ErrorText } from "../../../ui/ErrorText";
import { useFirstLoadMark } from "../../../../lib/first-load-marks";
import { SelectedTranscriptRegion } from "../../ambient/selected-transcript";
import { FIRST_LOAD_MARKS } from "@shared/first-load-marks";
/** Bus events after which the pending-question list may have changed (the Questions page watches the same set). */

function sendDisabledReasonFor(selection: ConversationSelection | undefined): string | undefined {
  return selection === undefined || selection.kind === "ready" ? undefined : selection.kind === "resolving" ? "Loading conversation…" : selection.reason;
}

/**
 * Everything the chat derives from the directory it is bound to.
 *
 * `contextDir` is the prop value immediately for fresh "new" landmark chats
 * (the server hasn't seen the session id yet), falling back to the persisted
 * association for resumed sessions. `openers` are the place's openers
 * (`navigation.openers` on the directory's landmark, from `landmarks.forDir`) —
 * the suggestions an unstarted chat's empty state offers. A directory with no
 * landmark has none; there is no fallback to the root's. Openers are fetched
 * only for an unstarted conversation (one this tab created and nobody has
 * written in): an existing session with no messages is a different state, and
 * offering openers there would read as an invitation to start over.
 */
function useChatBinding(params: {
  sessionId: string | null;
  unstarted: boolean;
  contextDir: string | undefined;
}): { contextDir: string | null; openers: string[]; openersLandmark: string | null } {
  const query = trpc.chat.directoryFor.useQuery(
    { sessionId: params.sessionId ?? "" },
    { enabled: Boolean(params.sessionId) },
  );
  const queried = query.data ? query.data.contextDir : undefined;
  const contextDir = params.contextDir ?? queried ?? null;
  const placeQuery = trpc.landmarks.forDir.useQuery({ dir: contextDir ?? "" }, { enabled: params.unstarted && contextDir !== null });
  const landmark = params.unstarted ? placeQuery.data?.landmark ?? null : null;
  return { contextDir, openers: landmark?.openers ?? [], openersLandmark: landmark?.path ?? null };
}

interface InteractiveChatProps {
  conversationTarget?: ConversationTarget;
  conversationSelection?: ConversationSelection;
  attention?: AttentionSnapshot;
  transcriptVisible?: boolean;
  ambientRegion?: ReactNode;
  selectionNotice?: ReactNode;
  /** Either an existing session id or `"new"` for a fresh conversation. */
  sessionInput: string;
  /** The conversation was created for this tab and has no committed turn; its empty state offers openers. */
  unstarted: boolean;
  /**
   * If set on a `"new"` chat, the chat is bound to this landmark directory.
   * Sent to the backend on the first send; the SDK spawns with `cwd` set
   * there and the association is persisted to chat-session-history. Once
   * the session id is assigned, future resumes look it up server-side.
   */
  contextDir?: string;
  /** Engine and model chosen before this chat exists (fresh chats only). */
  startEngine?: string;
  startModel?: string;
  /**
   * The lifted emission store: created once in `ChatPage`, above this
   * component's `key={keyState.epoch}` remount boundary, so the in-progress
   * composition survives a session switch (plan:input-extraction,
   * chunk 4).
   */
  emissionStore: EmissionStore;
  /**
   * Conversation-only mode for native shells. The page remains a full chat
   * event client, but the web composer and mic controls are suppressed.
   */
  /** Preserve web chrome while suppressing input for a native shell. */
  nativeComposer?: boolean;
  /**
   * Open capture mode for each `/capture` deep-link request. The shell consumes
   * `?capture=1`; a later request must still work while this runtime is retained.
   */
  openCaptureOnMount?: boolean;
  /**
   * History + status for `sessionInput`, already fetched by ChatPage's
   * `chat.bootstrap` call. Consumed once by the machine's `loading` state
   * instead of a second round trip. Omitted for a `"new"` chat (nothing to
   * load) and when the caller has no preload.
   */
  initial?: ChatInitialLoad;
  /**
   * The session's display name, from the same `chat.bootstrap` call — the app
   * bar's session chip face (plan:top-nav-ia Track C2). Null for a
   * fresh chat (and until bootstrap settles); the chip then reads "New chat".
   */
  sessionLabel: string | null;
  /** Announce a backend-assigned id before the fresh-chat URL is rewritten. */
  onSessionAssignment?: (sessionId: string, assignment?: { clientConversationId: string; contextDir: string }) => void;
}

/**
 * The full-screen composer overlay (capture), kept out of the InteractiveChat
 * body so it carries one line rather than the gating. Suppressed for native
 * shells, which run their own.
 *
 * This was two overlays until the composer stopped sending files to the
 * bulk-upload batch: routing now attaches them to the message being written
 * instead, so nothing opened the bulk one any more
 * (`issues/closed/bugs/2026-09-06-add-files-cannot-attach-a-couple-of-files-inline.md`).
 */
// Capture mode is rare and opens full screen; its code loads when it opens.
const CaptureScreen = lazyOverlay(() => import("../../../capture/CaptureScreen/view"), (m) => m.CaptureScreen);

function ChatModeOverlays({ captureMode, usesNativeShell, sessionId, onExitCapture }: {
  captureMode: boolean;
  usesNativeShell: boolean;
  sessionId: string | null;
  onExitCapture: (outcome: CaptureExit) => void;
}) {
  if (!captureMode || usesNativeShell) return null;
  return <CaptureScreen targetSessionId={sessionId} onExit={onExitCapture} />;
}

/** Presentation toggles stay with the box input, independently of session actors. */
function useChatFrameState(openCaptureOnMount: boolean | undefined) {
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [sendSignal, setSendSignal] = useState(0);
  const bumpSendSignal = useCallback(() => setSendSignal((n) => n + 1), []);
  // Done in capture is the person's own send too, but the message it makes
  // arrives seconds later from the box; the list anchors it on arrival.
  const [captureSignal, setCaptureSignal] = useState(0);

  const [debugView, setDebugView] = useState(false);
  const [showDebugLog, setShowDebugLog] = useState(false);
  const [typingMode, setTypingMode] = useState(false);
  const [typingLocked, setTypingLocked] = useState(false);
  // Capture mode: a rare user toggle (frame state, not URL / per-keystroke), so
  // it lives in root state; the overlay's recording-timer ticks stay in its own
  // subtree. Seeded from the `?capture=1` deep link, consumed once.
  const [captureMode, setCaptureMode] = useState(openCaptureOnMount === true);
  useEffect(() => {
    if (openCaptureOnMount === true) setCaptureMode((current) => captureModeForRequest(current, true));
  }, [openCaptureOnMount]);
  const exitCapture = useCallback((outcome: CaptureExit) => {
    setCaptureMode(false);
    if (outcome === "sealed") setCaptureSignal((n) => n + 1);
  }, []);
  return { loadingOlder, setLoadingOlder, sendSignal, bumpSendSignal, captureSignal, exitCapture, debugView, setDebugView, showDebugLog, setShowDebugLog, typingMode, setTypingMode,
    typingLocked, setTypingLocked, captureMode, setCaptureMode };
}

function useConversationLoadMarks(ready: boolean, loading: boolean): void {
  useFirstLoadMark(FIRST_LOAD_MARKS.conversationReady, ready);
  useFirstLoadMark(FIRST_LOAD_MARKS.history, ready && !loading);
}

export function InteractiveChat({ sessionInput, unstarted, contextDir, startEngine, startModel, emissionStore, nativeComposer, openCaptureOnMount, initial, sessionLabel, onSessionAssignment, conversationTarget, conversationSelection, attention, transcriptVisible, ambientRegion, selectionNotice }: InteractiveChatProps) {
  const usesNativeComposer = nativeComposer === true; const usesNativeShell = usesNativeComposer;
  const { boxSlug } = useParams({ strict: false });
  const { snapshot, send, pool, target, recoveryNotice, lastSentId } = useConversationMachine({
    boxSlug: boxSlug ?? "default", target: conversationTarget,
    input: { sessionInput, contextDir, startEngine, startModel, initial }, onSessionAssignment,
  });
  const { messages, pendingMessages, streamText, streamTools, error, replyLost, sessionId, processRunning, processBusy, totalEntries, liveTurnId } = snapshot.context;
  const { contextDir: effectiveContextDir, openers, openersLandmark } = useChatBinding({ sessionId, unstarted, contextDir });
  const isStreaming = snapshot.matches("streaming") || snapshot.matches("refreshing"); const getActivityScope = useChatActivityScope({ sessionId, target, lastSentId }); // a new conversation's activity carries the page's key for it
  // First-load milestones: the conversation chosen, then its history shown (not the placeholder's).
  useConversationLoadMarks(conversationSelection?.kind === "ready", snapshot.matches("loading"));
  // Put the turn in the tab title, so a chat left in a background tab says
  // whether the box is still working on it. The deps are one boolean, so this
  // publishes once per turn rather than once per streamed token.
  // A history refetch is not the agent working; only a streaming turn marks the tab.
  useWorking(snapshot.matches("streaming"));
  const currentUser = useCurrentUser();
  const backgroundTasks = useBackgroundTasks(sessionId); const audioOverlayStore = useMemo(() => createAudioOverlayStore(), []); // see audio-overlay-store.ts
  // Composer text lives outside React state, so keystrokes re-render only its textareas.
  // The full emission store is a prop (see above); this derives the
  // text-only view every render — cheap, and stable in identity as long as
  // `emissionStore` is (it always is, across a session switch).
  const inputStore = useMemo(() => createInputStoreAdapter(emissionStore), [emissionStore]);
  // Persist the whole in-progress emission (text, images, files, selections)
  // under one singleton key per box, so it survives a session switch AND a
  // reload — the design's singleton-draft promise.
  const { expiredAttachments, dismissExpiredAttachments } = useEmissionPersistence({ boxSlug, emissionStore });
  const { loadingOlder, setLoadingOlder, sendSignal, bumpSendSignal, captureSignal, exitCapture, debugView, setDebugView, showDebugLog, setShowDebugLog, typingMode, setTypingMode,
    typingLocked, setTypingLocked, captureMode, setCaptureMode } = useChatFrameState(openCaptureOnMount);
  // Server-derived pending capture bubbles (survive reload; refined live below).
  const { bubbles: captureBubbleList, applyCaptureStatus, verbs: captureVerbs } = useCaptureBubbles(sessionId);
  const screenshots = useScreenshotRequests(sessionId);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const groups = useMemo(() => groupMessages(messages), [messages]);

  const logicalConversation = pool.conversationIdentity(target);
  const model = useChatModelFeatures({ conversationKey: logicalConversation, sessionId, contextDir: effectiveContextDir, groupCount: groups.length, send, startEngine, startModel });
  const mute = useChatMute(); const tabs = useWorkspace();
  invariant(tabs, "InteractiveChat requires WorkspaceProvider");
  const { activeView } = tabs;
  const cardSend = useCompanionCard({ focusedRef: attention?.focusedRef, activeView });
  const schedules = useChatSchedules({ messages, loaded: !snapshot.matches("loading"), isStreaming, send });
  // A not-delivered message is pending but not on its way: no "queued" count, no poll for its echo.
  const queuedCount = pendingMessages.filter((entry) => entry.pending === true && entry.undelivered !== true).length;
  usePendingMessagePoll({ pendingCount: queuedCount, sessionId, send });
  const showAgentWorking = useProcessingStatusPoll({ processBusy: Boolean(processBusy), snapshot, sessionId, send });

  // The one user-send funnel: every send site builds an Emission and lands
  // in dispatchEmission (plan:input-extraction chunk 1); assembly
  // and witness capture live in InteractiveChat-dispatch.ts.
  // Assigned by useEnsureComposerVisible below (it needs voice state) — the
  // same ref pattern as clearDraftRef.
  const ensureComposerVisibleRef = useRef<() => void>(() => {});
  // Set by the draft hook further down; threaded into voice so a committed
  // segment drops the persisted draft. A ref breaks the voice→draft→voice
  // cycle.
  const clearDraftRef = useRef<() => void>(() => {}); const sendTypedRef = useRef<() => void>(() => {}); // set by useChatActions; a spoken send that waits long becomes a typed one
  const { sendWait, waitForUploads, ...attach } = useChatAttachments({ draftOwner: `${boxSlug ?? ""}/${sendDisabledReasonFor(conversationSelection) ?? logicalConversation}`, emissionStore, textareaRef, ensureComposerVisibleRef });
  const selections = useChatSelections({ emissionStore, textareaRef });
  const { captureEmissionDispatch, dispatchNativeEmission, sendVoiceSegment, sendStopSend, failedRegion } = useEmissionDispatch({
    send, pool, target, selection: conversationSelection, attention,
    captureCardSend: cardSend.capture, boxSlug, activeView, messages, emissionStore,
    selections: selections.selections, resetSelections: selections.resetSelections,
    resetAttachments: attach.resetAttachments, waitForUploads, sendTypedRef,
    onSent: bumpSendSignal,
  });
  const voice = useChatVoice({
    conversationKey: logicalConversation,
    snapshot, sessionId, narrationEnabled: model.narrationEnabled,
    selections: selections.selections, resetSelections: selections.resetSelections,
    emissionStore, resetAttachments: attach.resetAttachments,
    clearDraftRef, inputStore, captureEmissionDispatch, nativeComposer: usesNativeComposer,
    waitForUploads, sendTypedRef,
  });
  useNativeBridges({
    enabled: usesNativeShell, dispatchEmission: dispatchNativeEmission, boxSlug, sessionId,
    narrationEnabled: model.narrationEnabled, responseActive: snapshot.value === "streaming",
    speechPlaying: voice.speechPlayback.isPlaying, stopSpeech: voice.handleStopSpeech });
  useEnsureComposerVisible({ ensureComposerVisibleRef, isTranscribing: voice.isTranscribing, setTypingMode, textareaRef });
  useReportDictating(voice.isTranscribing);

  // Persisted in-flight transcript recovery widget + the expired-attachments
  // notice; see InteractiveChat-recovery.tsx (combined there to keep this
  // component under the line-count limit).
  const { recoveredDictation, expiredAttachmentsNotice } = useRecoveryWidgets({
    boxSlug,
    transcript: voice.transcription.transcript,
    isTranscribing: voice.isTranscribing,
    narrationEnabled: model.narrationEnabled,
    hqInFlight: voice.hqInFlight,
    sessionId,
    sendVoiceSegment,
    inputStore,
    startVoice: voice.startVoice,
    clearDraftRef,
    expiredAttachments,
    dismissExpiredAttachments,
  });

  const { connected: socketConnected } = useChatWs({
    sessionId, sessionInput, boxSlug, currentUser, isStreaming, send,
    fetchSchedules: schedules.fetchSchedules, setChatFeatures: model.setChatFeatures,
    onTaskEvent: backgroundTasks.onTaskEvent,
    onTaskLevel: backgroundTasks.onTaskLevel,
    resyncTasks: backgroundTasks.resync,
    onCaptureStatus: applyCaptureStatus,
    onScreenshotRequest: screenshots.onScreenshotRequest, onOpenCardRequest: useOpenCardRequests(sessionId, tabs),
    shellManaged: true,
    audioOverlayStore,
  });
  const catchingUp = useChatCatchUp({ snapshot, send, connected: socketConnected });
  const actions = useChatActions({
    send, sessionId, boxSlug, effectiveContextDir, messages, totalEntries, loadingOlder, setLoadingOlder,
    inputStore, emissionStore,
    resetAttachments: attach.resetAttachments, resetSelections: selections.resetSelections,
    // Both addFiles and dispatchEmission already catch their own errors
    // internally; voided here so useChatActions' option types can stay
    // honestly void-returning.
    addFiles: (files) => { void attach.addFiles(files); }, sendWait, waitForUploads, sendTypedRef,
    onSend: voice.notifySent, isTranscribing: voice.isTranscribing, textareaRef, transcription: voice.transcription, ensureComposerVisibleRef,
    transcriptTick: voice.transcription.transcript, typingMode, typingLocked, setTypingMode,
    captureEmissionDispatch, sendDisabledReason: sendDisabledReasonFor(conversationSelection), shortcutsEnabled: !usesNativeComposer,
  });

  return (
    <InputStoreProvider value={inputStore}><SendWaitProvider value={sendWait}><ActivityScopeProvider getScope={getActivityScope}>
      <InteractiveChatBody
      conversationKey={logicalConversation}
      sendDisabledReason={sendDisabledReasonFor(conversationSelection)}
      transcriptVisible={transcriptVisible}
      // Ambient replies read the selected conversation from here instead of fetching it again.
      ambientRegion={<SelectedTranscriptRegion sessionId={sessionId} loaded={!snapshot.matches("loading")} entries={messages} total={totalEntries} busy={processBusy}>{ambientRegion}</SelectedTranscriptRegion>} selectionNotice={<>{selectionNotice}{recoveryNotice !== null && <div role="alert"><ErrorText>{recoveryNotice}</ErrorText></div>}</>} failedRegion={failedRegion}
      tabs={tabs}
      model={model}
      mute={mute}
      voice={voice}
      recoveredDictation={recoveredDictation}
      expiredAttachmentsNotice={expiredAttachmentsNotice}
      attach={attach}
      selections={selections}
      actions={actions}
      schedules={schedules}
      effectiveContextDir={effectiveContextDir}
      boxSlug={boxSlug} sessionLabel={sessionLabel}
      messages={messages}
      groups={groups}
      backgroundTasks={backgroundTasks.tasks}
      isStreaming={isStreaming}
      streamText={streamText}
      streamTools={streamTools}
      processBusy={Boolean(processBusy)} showAgentWorking={showAgentWorking} catchingUp={catchingUp}
      processRunning={processRunning}
      sessionId={sessionId}
      totalEntries={totalEntries}
      pendingCount={queuedCount}
      error={error} replyLost={replyLost}
      currentUserEmail={currentUser ? currentUser.email : undefined} currentUserName={currentUser ? currentUser.name : undefined}
      modelMarkers={model.modelMarkers}
      loadingOlder={loadingOlder}
      sendSignal={sendSignal} captureSignal={captureSignal} liveTurnId={liveTurnId}
      snapshot={snapshot}
      textareaRef={textareaRef}
      debugView={debugView}
      setDebugView={setDebugView}
      showDebugLog={showDebugLog}
      setShowDebugLog={setShowDebugLog}
      typingMode={typingMode}
      setTypingMode={setTypingMode}
      typingLocked={typingLocked}
      setTypingLocked={setTypingLocked}
      onVoiceSegmentSend={sendStopSend}
      send={send}
      nativeComposer={usesNativeComposer}
      captureBubbles={captureBubbleList} captureVerbs={captureVerbs}
      onEnterCapture={() => setCaptureMode(true)} captureEnabled={!usesNativeShell} captureDisabledReason={sessionId === null ? "Send a message first" : undefined}
      screenshots={screenshots}
      audioOverlayStore={audioOverlayStore}
      openers={openers} openersLandmark={openersLandmark} unstarted={unstarted}
      />
      <ChatModeOverlays captureMode={captureMode} usesNativeShell={usesNativeShell} sessionId={sessionId} onExitCapture={exitCapture} />
    </ActivityScopeProvider></SendWaitProvider></InputStoreProvider>
  );
}
