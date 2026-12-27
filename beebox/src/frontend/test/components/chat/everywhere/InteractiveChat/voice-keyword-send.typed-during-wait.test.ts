// # Text typed while a spoken message waits for its transcription is kept
//
// A recording can end in a send the person did not notice: at its maximum
// length the box sends it. They then type into the empty message box while the
// better transcription is on its way. That text is not part of the spoken
// message, and must still be in the message box after the message goes.

// First, and bare: the audio modules read the window as they load.
import "../../../../helpers/dom-harness.js";
import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { eventually } from "@ianbicking/tap-check/check";
import type { RunKeywordSendOpts } from "../../../../../src/components/chat/everywhere/InteractiveChat/voice-keyword-send.js";
import type * as VoiceKeywordSend from "../../../../../src/components/chat/everywhere/InteractiveChat/voice-keyword-send.js";
import * as realAwaitHq from "../../../../../src/lib/audio/await-hq.js";
import type { HqWaitOutcome } from "../../../../../src/lib/audio/hq-wait.js";
import { createInputStoreAdapter } from "../../../../../src/components/chat/input-store.js";
import { createEmissionStore } from "../../../../../src/input/emission-store.js";

/** Say "live words" with "typed before" in the box, type during the wait, then let the wait end. */
async function typeDuringWait(t: Test, outcome: HqWaitOutcome) {
  let endWait: ((outcome: HqWaitOutcome) => void) | null = null;
  const { runKeywordSend } = await t.mockImport<typeof VoiceKeywordSend>("../../../../../src/components/chat/everywhere/InteractiveChat/voice-keyword-send.ts", {
    "../../../../../src/lib/audio/await-hq.ts": { ...realAwaitHq, awaitHq: () => new Promise<HqWaitOutcome>((resolve) => { endWait = resolve; }) },
  });
  const sent: string[] = [];
  const emissionStore = createEmissionStore();
  const inputStore = createInputStoreAdapter(emissionStore);
  inputStore.set("typed before");
  const dispatch: ReturnType<RunKeywordSendOpts["captureEmissionDispatch"]> = Object.assign(
    async (emission: { id: string; text: string }) => { sent.push(emission.text); return { disposition: "sent" as const, emissionId: emission.id, deduplicated: false }; },
    { release: () => {}, stage: () => {}, currentSessionId: () => null, assignedSessionId: async () => "s1" },
  );
  const stopTickRef: { current: (() => void) | null } = { current: null };
  const run = runKeywordSend({
    // As the maximum length sends it: no phrase was spoken, and the mic opens again.
    intent: { kind: "submit", text: "live words", matchedPhrase: "", closeMic: false, words: null, recording: { recordingId: "r1", seal: () => {}, discard: () => {} } },
    transcription: { start: () => {} },
    stopTickRef, composerSend: () => {},
    selectionsRef: { current: [] }, resetSelections: () => {}, emissionStore, resetAttachments: () => {},
    captureEmissionDispatch: () => dispatch, clearDraftRef: { current: () => {} },
    inputStore, waitForUploads: () => Promise.resolve(), runEdit: () => {}, sendTypedRef: { current: () => {} },
  });
  await eventually(() => endWait !== null, { label: "the send waits for the transcription" });
  stopTickRef.current?.();
  inputStore.set("typed after");
  endWait!(outcome);
  await run;
  return { sent, messageBox: inputStore.get() };
}

void test("the better text arrives: it goes alone, and the typed text stays", async (t) => {
  const outcome: HqWaitOutcome = { kind: "hq", result: { text: "better words", diarized: false, service: "openai", pieces: 1 } };
  t.check(await typeDuringWait(t, outcome), { sent: ["typed before better words"], messageBox: "typed after" });
});

void test("the wait runs out: the live words go, and the typed text stays", async (t) => {
  t.check(await typeDuringWait(t, { kind: "fallback", reason: "budget", service: null }), { sent: ["typed before live words"], messageBox: "typed after" });
});
