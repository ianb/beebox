import { toastError } from "../../../ui/toast-store";
import type { EmissionDispatch } from "../../conversation/use-bound-emission/hook";
/**
 * Voice orchestration for InteractiveChat. Owns the composer machine
 * (`composerMachine`) — the speech ↔ mic coordination overlay — and wires it
 * to the two device hooks it commands: realtime transcription (the mic) and
 * `useSpeechDispatch` (TTS playback off the stream).
 *
 * The machine is the single source of truth for the modal voice state. Its
 * device-command seams (startMic/resumeMic/cancelMic/playSpeech/stopSpeech/
 * markPlayed) are wired here to the live device handles via refs; the handlers
 * and mirror effects below translate user intents and device state into
 * machine events. The old `voicePaused`/`voicePausedRef`/`turnTakingRef`
 * tangle is gone — `voicePaused` is now `voice === "pausedForSpeech"`.
 */

import { useEffect, useRef, useCallback } from "react";
import { useRealtimeTranscription } from "../../../../hooks/useRealtimeTranscription/hook";
import { segmentCapturing } from "../../../../machines/transcription-events";
import { useDebouncedWakeLock } from "../../../../hooks/useWakeLock";
import { useMachine } from "@xstate/react";
import { composerMachine, type ComposerEvent } from "../../../../machines/composerMachine";
import { recordingStop } from "../../../../lib/audio/earcons";
import { joinTranscript } from "../../InteractiveChat-helpers";
import type { EmissionStore } from "../../../../input/emission-store";
import { runKeywordSend } from "./voice-keyword-send";
import type { WaitForUploads } from "../../conversation/send-wait";
import { useDictationEdit } from "./voice-edit";
import { requestHqSendLive } from "../../../../lib/audio/await-hq";
import { useDictationEscape } from "../../shortcuts";
import { useSpeechDispatch } from "./speech";
import { chatMute } from "../../../../lib/audio/chat-mute";
import { getTTSClient } from "../../../../lib/audio/tts-client/client";
import { type SelectionItem } from "../../../../lib/selection/serialize";
import type { SpeechSegment } from "../../../../lib/audio/speech-parsing/parse";
import type { ReplaySpeechOptions } from "../../ChatMessages/view";
import type { InputStore } from "../../input-store";
import type { Wake } from "../../../../lib/audio/wake-word/wake";

interface SnapshotLike {
  // Flat machine → plain state-name string (see useSpeechDispatch's SnapshotLike).
  value: string;
  context: { streamText: string };
}

/**
 * Live device handles the machine seams command. A plain mutable holder
 * (not a ref) so the `.provide()` closures can capture it without tripping the
 * "no refs during render" rule; effects keep its fields pointed at the current
 * transcription / playback handles.
 */
interface VoiceDevices {
  transcription: { start: (o?: { earcon?: boolean; wake?: Wake | null }) => void; hold: (held: boolean) => void } | null;
  speechPlayback: {
    playSegments: (o: { messageId: string; segments: SpeechSegment[]; baseIndex: number }) => void;
    stop: () => void;
    markAsPlayed: (id: string) => void;
  } | null;
}

/**
 * Mirror device state into the composer machine so its guards can
 * read it. Module-level so `useChatVoice` stays under the per-function line
 * budget.
 */
function useComposerMirrors(opts: {
  composerSend: (event: ComposerEvent) => void;
  recording: boolean;
  transcriptNonEmpty: boolean;
}) {
  const { composerSend, recording, transcriptNonEmpty } = opts;
  useEffect(() => {
    composerSend({ type: "RECORDING", value: recording });
  }, [recording, composerSend]);
  useEffect(() => {
    composerSend({ type: "TRANSCRIPT", nonEmpty: transcriptNonEmpty });
  }, [transcriptNonEmpty, composerSend]);
}

/**
 * Follow the page's mute value synchronously, not in a render effect: a reply
 * flushed between a toggle and the next commit must already meet the guard.
 * Muting also stops speech already playing or queued.
 */
function useComposerMute(composerSend: (event: ComposerEvent) => void, devicesRef: { readonly current: VoiceDevices }) {
  useEffect(() => {
    const store = chatMute();
    const sync = () => {
      const muted = store.get();
      composerSend({ type: "SET_MUTE", value: muted });
      if (!muted) return;
      composerSend({ type: "STOP_SPEECH" });
      // Stop the player whatever the voice state, and the TTS client too:
      // a schedule announcement plays through the client without the player.
      devicesRef.current.speechPlayback?.stop();
      getTTSClient().stop();
    };
    sync();
    return store.subscribe(sync);
  }, [composerSend, devicesRef]);
}

export function useChatVoice(opts: {
  conversationKey?: string; snapshot: SnapshotLike;
  sessionId: string | null;
  selections: SelectionItem[];
  resetSelections: () => void;
  /** Pending images/files sweep into keyword sends (read at fire time, like the text store). */
  emissionStore: EmissionStore;
  resetAttachments: () => void;
  /** Drops the persisted dictation draft once a segment commits (set by the chat). */
  clearDraftRef: React.MutableRefObject<() => void>;
  /** Composer text store, so a voice-keyword send doesn't drop existing text. */
  inputStore: InputStore;
  captureEmissionDispatch: () => EmissionDispatch;
  /** Native shell (§3.2): the app owns the microphone, and the screen (§4.10). */
  nativeComposer: boolean;
  /** Resolves once no file attachment is still uploading; a voice send waits on it. */
  waitForUploads: WaitForUploads;
  /** The composer's own send, which takes over a spoken one that waits long. */
  sendTypedRef: React.MutableRefObject<() => void>;
}) {
  const { snapshot, sessionId, selections, resetSelections, emissionStore, resetAttachments, clearDraftRef, inputStore, nativeComposer, waitForUploads, sendTypedRef } = opts;

  // Live device handles, in a ref the command subscriber reads at emit time
  // (never during render). Effects below keep its fields current.
  const devicesRef = useRef<VoiceDevices>({ transcription: null, speechPlayback: null });
  const [composerSnapshot, composerSend, composerActor] = useMachine(composerMachine, {
    input: { muted: chatMute().get() },
  });

  // Execute the device commands the machine emits against the live handles.
  useEffect(() => {
    const sub = composerActor.on("command", ({ command }) => {
      const d = devicesRef.current;
      switch (command.type) {
        case "startMic": d.transcription?.hold(false); d.transcription?.start({ earcon: true, wake: command.wake }); break;
        case "resumeMic": d.transcription?.hold(false); break;
        case "holdMic": d.transcription?.hold(true); break;
        case "stopSpeech": d.speechPlayback?.stop(); break;
        case "playSpeech": d.speechPlayback?.playSegments({ messageId: command.messageId, segments: command.segments, baseIndex: command.baseIndex }); break;
        case "markPlayed": d.speechPlayback?.markAsPlayed(command.messageId); break;
        case "sendHqLive": requestHqSendLive(command.id); break;
      }
    });
    return () => sub.unsubscribe();
  }, [composerActor]);

  const { speechPlayback, stopTickRef } = useSpeechDispatch({ conversationKey: opts.conversationKey, snapshot, composerSnapshot, composerSend });
  useEffect(() => {
    devicesRef.current.speechPlayback = speechPlayback;
  });

  // Selections are read at keyword-fire time.
  const selectionsRef = useRef(selections);
  useEffect(() => { selectionsRef.current = selections; });
  // Read when a segment starts: the chat its staged recording belongs to.
  const sessionIdRef = useRef(sessionId);
  useEffect(() => { sessionIdRef.current = sessionId; });
  const { runEdit, editStatus } = useDictationEdit({ conversationKey: opts.conversationKey, inputStore, clearDraftRef, sessionIdRef });
  // The composer text store is read directly at keyword-fire time (store.get()),
  // so no ref-sync is needed — and the store doesn't re-render this hook.

  const transcription = useRealtimeTranscription({
    targetSessionId: () => sessionIdRef.current,
    wakePhrase: () => composerActor.getSnapshot().context.wakePhrase,
    // One handler for the whole VoiceIntent stream (docs/plans/
    // input-extraction.md, chunk 5) instead of four separate callbacks.
    onVoiceIntent: (intent) => {
      switch (intent.kind) {
        case "submit":
          // Fire-and-forget: it only awaits in-flight uploads, and reports
          // its own outcomes through the composer machine.
          void runKeywordSend({
            intent, transcription, stopTickRef, composerSend,
            selectionsRef, resetSelections, emissionStore, resetAttachments,
            captureEmissionDispatch: opts.captureEmissionDispatch, clearDraftRef, inputStore, waitForUploads, sendTypedRef, runEdit,
          }).catch((error: unknown) => toastError("Voice message kept for recovery", { cause: error }));
          break;
        case "cancel":
          // As the discard button does: otherwise a later reply reopens the mic.
          composerSend({ type: "STOP_DICTATION" });
          transcription.cancel();
          // "Cancel the message" discards the whole in-progress message, not
          // just the live segment: prior utterances may already sit in the
          // composer input, and the dictation draft holds the persisted copy.
          inputStore.set("");
          clearDraftRef.current();
          break;
        case "mic-off":
          // The words follow as an "edit" intent once the segment ends.
          composerSend({ type: "STOP_DICTATION" });
          recordingStop.play();
          break;
        case "edit":
          runEdit(intent);
          break;
        case "erase":
          // The hook clears the machine's live transcript, but "erase the
          // message" / "start over" means the whole accumulated message —
          // composer input (prior utterances folded back or typed) and the
          // persisted dictation draft included.
          inputStore.set("");
          clearDraftRef.current();
          break;
      }
    },
    // End the voice turn, so a reply arriving later does not reopen the mic
    // (nor carry on a turn that a wake phrase began).
    onAutoClose: () => composerSend({ type: "STOP_DICTATION" }),
    onUnconsumedTranscript: (text) => {
      // Recording ended without a send or a manual stop (mic taken away past
      // its recovery window, an auto-close).
      // Fold the words into the composer so they stay visible and editable
      // instead of vanishing when isTranscribing flips false.
      inputStore.set((existing) => joinTranscript(existing, text));
      // The text now lives in the composer (persisted as the composer draft),
      // so drop the dictation draft — otherwise it resurfaces after the next
      // reload as a phantom "Recovered dictation" duplicate.
      clearDraftRef.current();
    },
  });
  useEffect(() => {
    devicesRef.current.transcription = transcription;
  });
  const isTranscribing = transcription.state === "connecting" || segmentCapturing(transcription.state) || transcription.state === "finalizing";

  useComposerMirrors({
    composerSend,
    // `recording` gates holding the mic for speech: any open mic, so the
    // speech is neither recorded nor allowed to end the segment.
    recording: transcription.state === "connecting" || segmentCapturing(transcription.state),
    // With live text paused, the user may be mid-sentence with nothing on
    // screen: treat it as talking so the box doesn't speak over them.
    transcriptNonEmpty: transcription.transcript.trim().length > 0 || transcription.state === "recordingLocal",
  });
  useComposerMute(composerSend, devicesRef);

  const voicePaused = composerSnapshot.matches({ voice: "pausedForSpeech" });

  // Screen wake lock — held for the whole voice-conversation window: mic
  // recording, mic paused for speech, or TTS actively playing. Release is
  // debounced so the brief idle gap between voice segments doesn't churn.
  //
  // Not under the native composer: there the microphone is native and this hook
  // can only see the speech half of a turn, so it would hold the screen through
  // the box talking and drop it through the listening it cannot observe — the
  // exact shape of the reported bug. Native holds the real iOS idle timer for
  // the whole turn instead (contract §4.10); a second, partial claimant here
  // would only make which mechanism is in force harder to reason about.
  const voiceModeActive = [isTranscribing, voicePaused, speechPlayback.isPlaying].some(Boolean);
  useDebouncedWakeLock(nativeComposer ? false : voiceModeActive);

  const handleCancelTranscription = useCallback(() => {
    recordingStop.play();
    composerSend({ type: "STOP_DICTATION" });
    transcription.cancel();
    // The user deliberately discarded this dictation — drop the persisted draft
    // so it doesn't resurface later as a phantom "Recovered dictation".
    clearDraftRef.current();
  }, [transcription, composerSend, clearDraftRef]);

  // Stop and keep: the stop control, the Edit control and Escape. The words
  // go to the composer and the recording gets its HQ pass (voice-edit.ts).
  const handleStopForEdit = useCallback(() => {
    composerSend({ type: "STOP_DICTATION" });
    if (transcription.stopForEdit()) recordingStop.play();
  }, [transcription, composerSend]);

  useDictationEscape(isTranscribing, handleStopForEdit);

  // Exposed so the composer's manual stop/edit/send controls can drop the
  // persisted draft once the transcript is safely in the user's hands.
  const clearDraft = useCallback(() => {
    clearDraftRef.current();
  }, [clearDraftRef]);

  const handleStopSpeech = useCallback(() => {
    // The machine hands the mic back if speech was paused for it (the SpeechMenu
    // Stop fix) — see pausedForSpeech's STOP_SPEECH transition.
    composerSend({ type: "STOP_SPEECH" });
  }, [composerSend]);

  const handleSkipSpeech = useCallback(() => {
    speechPlayback.skip();
  }, [speechPlayback]);

  const handleReplaySpeech = useCallback((replayOpts: ReplaySpeechOptions) => {
    // Reflect that speech is now playing (pausing the mic if recording); the
    // replay itself plays, so the machine doesn't re-queue it.
    composerSend({ type: "SPEECH_EXTERNAL" });
    speechPlayback.replay(replayOpts);
  }, [speechPlayback, composerSend]);

  const startVoice = useCallback(() => {
    composerSend({ type: "START_DICTATION" });
  }, [composerSend]);

  /** As `startVoice`, because the wake phrase was heard and not because a person pressed. */
  const handleWake = useCallback((wake: Wake) => {
    composerSend({ type: "START_DICTATION", wake });
  }, [composerSend]);

  const unpauseVoice = useCallback(() => {
    composerSend({ type: "RESUME" });
  }, [composerSend]);

  const notifySent = useCallback(() => {
    composerSend({ type: "MESSAGE_SENT" });
  }, [composerSend]);

  return {
    speechPlayback,
    transcription,
    isTranscribing,
    voicePaused,
    hqInFlight: composerSnapshot.matches({ hq: "inFlight" }),
    pendingHq: composerSnapshot.context.pendingHq,
    sendHqLive: (id: string) => composerSend({ type: "HQ_SEND_LIVE", id }),
    clearDraft,
    handleStopSpeech,
    handleSkipSpeech,
    handleReplaySpeech,
    handleCancelTranscription,
    startVoice,
    handleWake,
    unpauseVoice,
    handleStopForEdit,
    /** The latest stopped dictation's HQ wait, as a status line; null when none runs. */
    editStatus,
    notifySent,
  };
}
