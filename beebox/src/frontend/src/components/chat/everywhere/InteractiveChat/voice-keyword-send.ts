import { captureVoiceSend } from "../../conversation/capture-voice-send";
import { SendCanceledError, SPOKEN_WAIT_LIMIT_MS, toastRefusedSend, UploadsOutlastSendError, type WaitForUploads } from "../../conversation/send-wait";
import type { EmissionDispatch } from "../../conversation/use-bound-emission/hook";
import type { ComposerEvent } from "../../../../machines/composerMachine";
import { markVoiceAudioAbsent } from "../../../../lib/audio/last-audio";
import { sendSound, tick } from "../../../../lib/audio/earcons";
import { awaitHq } from "../../../../lib/audio/await-hq";
import { HQ_WAIT_BUDGET_MS, hqStatusLine, type HqWaitOutcome } from "../../../../lib/audio/hq-wait";
import { recordHqFailureNotice } from "../../../../lib/audio/hq-failure-notices";
import { pendingChunkCount } from "../../../../lib/audio/voice-staging-queue/queue";
import { voiceSendSequencer, type VoiceSendSlot } from "../../../../lib/audio/voice-send-sequencer";
import type { PendingRecording } from "../../../../lib/audio/voice-stager";
import type { Emission } from "../../../../input/emission";
import type { EmissionStore } from "../../../../input/emission-store";
import { buildVoiceSubmitEmission, prepareVoiceSubmitEmission, sendKeywordOf, type VoiceIntent } from "../../../../input/voice-intent";
import type { SelectionItem } from "../../../../lib/selection/serialize";
import type { InputStore } from "../../input-store";
import { toastError } from "../../../ui/toast-store";

export interface RunKeywordSendOpts {
  /** The realtime keyword spotter's "submit" intent (plan:input-extraction, chunk 5). */
  intent: Extract<VoiceIntent, { kind: "submit" }>;
  transcription: { start: () => void };
  stopTickRef: React.MutableRefObject<(() => void) | null>;
  composerSend: (event: ComposerEvent) => void;
  selectionsRef: React.MutableRefObject<SelectionItem[]>;
  resetSelections: () => void;
  /** Pending images/files are read at fire time (`get()`), like the text store. */
  emissionStore: EmissionStore;
  resetAttachments: () => void;
  captureEmissionDispatch: () => EmissionDispatch;
  clearDraftRef: React.MutableRefObject<() => void>;
  /** Composer text store; the latest text is prepended at fire time so it isn't dropped. */
  inputStore: InputStore;
  /** Resolves once no file attachment is still uploading — see the freeze below. */
  waitForUploads: WaitForUploads;
  /** The composer's own send, which takes over a spoken one that waits long. */
  sendTypedRef: React.MutableRefObject<() => void>;
  /** Puts a segment's words in the composer, then its HQ text in their place. */
  runEdit: (intent: Extract<VoiceIntent, { kind: "edit" }>) => void;
}

/**
 * Run the realtime-transcription "submit" flow: commit the utterance and
 * either restart the mic so the user can keep talking (plain `send`) or close
 * it (`closeMic`, the "send and close" sign-off). The intent carries the
 * segment's staged recording; every exit below seals it exactly once.
 *
 * Every segment with a recording is sealed with an HQ request and the send
 * waits for the box's HQ job (plan:hq-always;
 * plan:resilient-voice-recording, Track 4): the HQ text if it
 * arrives within the budget, otherwise the live text. A box with no usable HQ
 * key fails the job at once, so its sends fall back without a long wait. The
 * mic re-arms at once; waits run concurrently and dispatch in segment order.
 */
export async function runKeywordSend(opts: RunKeywordSendOpts): Promise<void> {
  // Reserved before the first await, so dispatch order is segment-end order.
  const slot = voiceSendSequencer.reserve();
  try {
    await sendVoiceSegment(opts, slot);
  } finally {
    slot.release();
  }
}

async function sendVoiceSegment(opts: RunKeywordSendOpts, slot: VoiceSendSlot): Promise<void> {
  const { intent, transcription, stopTickRef, composerSend, resetSelections, emissionStore, resetAttachments, clearDraftRef, inputStore, waitForUploads } = opts;
  const { text, recording, closeMic } = intent;
  // Restart the mic for a continuous conversation, or — for "send and close" —
  // end dictation (STOP_DICTATION clears turnTaking, suppressing the
  // post-response re-arm too). Called at every exit below.
  const settleMic = () => {
    if (closeMic) composerSend({ type: "STOP_DICTATION" });
    else transcription.start();
  };
  // A segment recorded while live text was paused has no text of its own; it
  // still becomes a message (its text comes from HQ).
  // Any text already in the composer (a prior stopped segment, or typing)
  // continues into this utterance rather than being discarded.
  let priorInput = inputStore.get().trim();
  if (!priorInput && !text.trim() && recording === null) {
    settleMic();
    return;
  }
  const captured = await captureVoiceSend({
    capture: opts.captureEmissionDispatch, awaitUploads: () => waitForUploads(SPOKEN_WAIT_LIMIT_MS),
    readDraft: emissionStore.get,
    // As dictation stopped to edit: the words go into the composer, and the
    // recording still gets its HQ pass, which holds the only words when live
    // text was paused.
    preserve: () => { opts.runEdit({ kind: "edit", text, matchedPhrase: intent.matchedPhrase, recording }); },
    refused: (error) => {
      toastRefusedSend("Voice text remains in the draft", error);
      // The person took it back, or the upload is a long one: the mic must not
      // open by itself, now or when an earlier reply ends.
      if (error instanceof SendCanceledError || error instanceof UploadsOutlastSendError) composerSend({ type: "STOP_DICTATION" });
      else settleMic();
      if (!(error instanceof UploadsOutlastSendError)) return;
      // Without live text the words are still to come, and may not: the file
      // must not go without them.
      if (text.trim() === "") toastError("Not sent yet. Your words will appear in the message box: send when they are there.");
      else opts.sendTypedRef.current();
    },
  });
  if (captured === null) return;
  const dispatchCaptured = captured.dispatch;
  priorInput = captured.draft.text.trim();
  const { images: imagesSnapshot, files: filesSnapshot } = captured.attachments;
  const prepared = buildVoiceSubmitEmission({ priorInput, finalText: text, selectionsSnapshot: captured.draft.selections,
    imagesSnapshot, filesSnapshot, diarized: false, words: intent.words });
  try { dispatchCaptured.stage(prepared, recording === null ? {} : { recordingId: recording.recordingId }); }
  catch (error) {
    dispatchCaptured.release();
    inputStore.set(prepared.text);
    recording?.seal({ emissionId: null, hq: null });
    settleMic();
    toastError("Voice message remains in the draft", { cause: error });
    return;
  }
  inputStore.set("");
  resetSelections();
  if (imagesSnapshot.length > 0 || filesSnapshot.length > 0) resetAttachments();
  sendSound.play();
  stopTickRef.current = tick.repeatPlay(1000, 30000);
  // The segment is committed — drop any persisted draft so the recovery
  // widget doesn't resurface the text we just sent.
  clearDraftRef.current();

  if (recording === null) {
    // No recording (a send tapped before the mic started): no HQ pass, and
    // the live text is sent as it is.
    settleMic();
    await slot.turn();
    dispatchVoice(dispatchCaptured, prepared);
    return;
  }
  recording.seal({ emissionId: prepared.id, hq: { emissionId: prepared.id, sessionId: dispatchCaptured.currentSessionId() } });
  composerSend({ type: "START_HQ", id: prepared.id, text: prepared.text || "Recording without live text" });
  settleMic();
  const outcome = await waitForHq({ recording, emission: prepared, composerSend });
  const final = prepareVoiceSubmitEmission({ realtime: prepared, outcome, keyword: sendKeywordOf(intent) });
  await slot.turn();
  composerSend({ type: "HQ_DONE", id: prepared.id });
  dispatchVoice(dispatchCaptured, final);
  followUpOutcome(outcome);
}

function waitForHq(opts: {
  recording: PendingRecording;
  emission: Emission;
  composerSend: (event: ComposerEvent) => void;
}): Promise<HqWaitOutcome> {
  const { recording, emission, composerSend } = opts;
  return awaitHq({
    recordingId: recording.recordingId,
    emissionId: emission.id,
    budgetMs: HQ_WAIT_BUDGET_MS,
    onProgress: (progress) => composerSend({
      type: "HQ_STATUS",
      id: emission.id,
      status: hqStatusLine(progress, { uploading: pendingChunkCount(recording.recordingId) > 0, now: Date.now() }),
    }),
  });
}

function dispatchVoice(dispatch: EmissionDispatch, emission: Emission): void {
  void dispatch(emission).catch((error: unknown) => {
    dispatch.release();
    toastError("Voice message kept for recovery", { cause: error });
  });
  // The recording lives on the box now, not in this tab. Until
  // `get-last-audio` reads staged recordings (Track 5), answer "none" for
  // this message rather than an older message's audio.
  markVoiceAudioAbsent(emission.id);
}

/** After the send: a permanent HQ failure shows its persistent notice. */
function followUpOutcome(outcome: HqWaitOutcome): void {
  if (outcome.kind !== "fallback" || typeof outcome.reason === "string") return;
  if (outcome.reason.kind === "permanent") recordHqFailureNotice({ service: outcome.service, failure: outcome.reason });
}
