// # A spoken message that cannot go yet keeps its words
//
// With live text paused the recording is the only copy of what was said, so a
// refused spoken send hands it to the stop-to-edit path, never just drops it.
// When the reason is a long upload, the message goes on waiting as a typed one.

// First, and bare: the audio modules read the window as they load.
import "../../../../helpers/dom-harness.js";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { runKeywordSend, type RunKeywordSendOpts } from "../../../../../src/components/chat/everywhere/InteractiveChat/voice-keyword-send.js";
import { SendCanceledError, UploadsOutlastSendError } from "../../../../../src/components/chat/conversation/send-wait.js";
import { createInputStoreAdapter } from "../../../../../src/components/chat/input-store.js";
import { createEmissionStore } from "../../../../../src/input/emission-store.js";

async function refusedWith(error: Error, text: string) {
  const calls: string[] = [];
  const emissionStore = createEmissionStore();
  const recording = { recordingId: "r1", seal: () => { calls.push("sealed here"); }, discard: () => { calls.push("discarded"); } };
  const dispatch: ReturnType<RunKeywordSendOpts["captureEmissionDispatch"]> = Object.assign(
    async () => { throw new TypeError("nothing may be sent"); },
    { release: () => { calls.push("released"); }, stage: () => { calls.push("staged"); }, currentSessionId: () => null, assignedSessionId: async () => "s1" },
  );
  await runKeywordSend({
    intent: { kind: "submit", text, matchedPhrase: "send message", recording, closeMic: false, words: null },
    transcription: { start: () => { calls.push("mic opened"); } },
    stopTickRef: { current: null }, composerSend: (event) => { calls.push(event.type); },
    selectionsRef: { current: [] }, resetSelections: () => {}, emissionStore, resetAttachments: () => {},
    captureEmissionDispatch: () => dispatch, clearDraftRef: { current: () => {} },
    inputStore: createInputStoreAdapter(emissionStore),
    waitForUploads: () => Promise.reject(error),
    runEdit: (intent) => { calls.push(`edit ${intent.recording?.recordingId ?? "nothing"}`); },
    sendTypedRef: { current: () => { calls.push("typed send"); } },
  });
  return calls;
}

void test("Taken back: the recording is transcribed into the composer, and the mic stays shut", async (t) => {
  t.check(await refusedWith(new SendCanceledError(), ""), ["released", "edit r1", "STOP_DICTATION"]);
});

void test("A long upload: the same, and a typed send waits on, unless the words are still to come", async (t) => {
  t.check(await refusedWith(new UploadsOutlastSendError(), "hello"), ["released", "edit r1", "STOP_DICTATION", "typed send"]);
  t.check(await refusedWith(new UploadsOutlastSendError(), ""), ["released", "edit r1", "STOP_DICTATION"]);
});
