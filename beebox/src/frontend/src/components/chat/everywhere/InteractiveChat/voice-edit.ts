/**
 * A dictation stopped to edit (the stop control, Escape, or "microphone
 * off"; plan:dictation-keys). The live text goes into the composer at once,
 * and the segment's recording is sealed with an HQ request, as a send's is,
 * so the HQ (possibly diarized) text can replace it when it arrives. With
 * live text paused there is no live text, and the HQ text is the only copy
 * of what was said.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { joinTranscript, newMessageId } from "../../InteractiveChat-helpers";
import { detectKeyword, stripKeywordTags } from "../../../../lib/audio/speech-keywords";
import { HQ_WAIT_BUDGET_MS, hqStatusLine, type HqProgress, type HqWaitOutcome } from "../../../../lib/audio/hq-wait";
import type { PendingRecording } from "../../../../lib/audio/voice-stager";
import type { HqFailure } from "../../../../lib/audio/hq-wait";
import type { InputStore } from "../../input-store";
import type { VoiceIntent } from "../../../../input/voice-intent";
import { awaitHq } from "../../../../lib/audio/await-hq";
import { pendingChunkCount } from "../../../../lib/audio/voice-staging-queue/queue";
import { recordHqFailureNotice } from "../../../../lib/audio/hq-failure-notices";
import { toastError } from "../../../ui/toast-store";

export interface DictationEditDeps {
  awaitHq: (request: { recordingId: string; emissionId: string; budgetMs: number; onProgress: (progress: HqProgress) => void }) => Promise<HqWaitOutcome>;
  /** Id for the HQ request; no message carries it (the edited text sends later as typed text). */
  newId: () => string;
  /** Uploads still queued for the recording, for the status line. */
  pendingChunks: (recordingId: string) => number;
  toastError: (message: string) => void;
  recordHqFailureNotice: (opts: { service: string | null; failure: HqFailure }) => void;
}

export interface DictationEditOpts {
  text: string;
  recording: PendingRecording | null;
  inputStore: InputStore;
  clearDraft: () => void;
  /** The chat the HQ request belongs to, as a send's seal names it. */
  sessionId: string | null;
  /** False once the chat that stopped is gone or shows another conversation: the HQ text is then not written. */
  stillHere: () => boolean;
  /** The wait's status line, then null when it settles. */
  onStatus: (line: string | null) => void;
}

/** HQ text without a trailing spoken "microphone off", which ended the segment. */
function withoutMicOff(text: string): string {
  const detected = detectKeyword(text);
  return detected?.action === "micOff" ? stripKeywordTags(detected.processedTranscript) : text;
}

export async function runDictationEdit(opts: DictationEditOpts, deps: DictationEditDeps): Promise<void> {
  const { text, recording, inputStore, clearDraft, sessionId, stillHere, onStatus } = opts;
  const base = inputStore.get();
  const inserted = joinTranscript(base, text);
  inputStore.set(inserted);
  // The words are in the composer now (persisted as its draft).
  clearDraft();
  if (recording === null) return;
  const id = deps.newId();
  recording.seal({ emissionId: id, hq: { emissionId: id, sessionId } });
  const liveBlank = text.trim() === "";
  onStatus(hqStatusLine({ kind: "status", hq: { state: "queued" } }, { uploading: true, now: Date.now() }));
  let outcome: HqWaitOutcome;
  try {
    outcome = await deps.awaitHq({
      recordingId: recording.recordingId,
      emissionId: id,
      budgetMs: HQ_WAIT_BUDGET_MS,
      onProgress: (progress) => onStatus(hqStatusLine(progress, { uploading: deps.pendingChunks(recording.recordingId) > 0, now: Date.now() })),
    });
  } finally {
    onStatus(null);
  }
  if (!stillHere()) return;
  const heard = outcome.kind === "hq" ? outcome.result.text.trim() : "";
  const hqText = withoutMicOff(heard).trim();
  if (hqText !== "") {
    if (liveBlank) inputStore.set((current) => joinTranscript(current, hqText));
    else if (inputStore.get() === inserted) inputStore.set(joinTranscript(base, hqText));
    return;
  }
  // Only "microphone off" was said: nothing to keep, nothing failed.
  if (heard !== "") return;
  if (outcome.kind === "fallback" && typeof outcome.reason !== "string" && outcome.reason.kind === "permanent") {
    deps.recordHqFailureNotice({ service: outcome.service, failure: outcome.reason });
  }
  if (liveBlank) deps.toastError("The stopped recording could not be transcribed");
}

const REAL_DEPS: DictationEditDeps = {
  awaitHq, newId: newMessageId, pendingChunks: pendingChunkCount,
  toastError: (message) => toastError(message), recordHqFailureNotice,
};

/**
 * The chat's side of stop-for-edit: runs each "edit" intent, and keeps the
 * latest wait's status line. A wait writes its HQ text only while this chat
 * is mounted and shows the conversation that stopped it: the composer store
 * outlives a conversation switch.
 */
export function useDictationEdit(opts: {
  conversationKey: string | undefined;
  inputStore: InputStore;
  clearDraftRef: React.MutableRefObject<() => void>;
  sessionIdRef: React.MutableRefObject<string | null>;
}): { runEdit: (intent: Extract<VoiceIntent, { kind: "edit" }>) => void; editStatus: string | null } {
  const { conversationKey, inputStore, clearDraftRef, sessionIdRef } = opts;
  const conversationRef = useRef<string | undefined | null>(conversationKey);
  useEffect(() => { conversationRef.current = conversationKey; });
  useEffect(() => () => { conversationRef.current = null; }, []);
  const [status, setStatus] = useState<{ token: object; line: string } | null>(null);
  const runEdit = useCallback((intent: Extract<VoiceIntent, { kind: "edit" }>) => {
    const token = {};
    const conversation = conversationRef.current;
    void runDictationEdit({
      text: intent.text, recording: intent.recording, inputStore,
      clearDraft: () => clearDraftRef.current(), sessionId: sessionIdRef.current,
      stillHere: () => conversationRef.current === conversation,
      onStatus: (line) => setStatus((current) => {
        if (line !== null) return { token, line };
        return current?.token === token ? null : current;
      }),
    }, REAL_DEPS).catch((error: unknown) => toastError("Stopped dictation not transcribed", { cause: error }));
  }, [inputStore, clearDraftRef, sessionIdRef]);
  return { runEdit, editStatus: status?.line ?? null };
}
