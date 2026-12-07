/**
 * Spoken keywords into parked segment ends (transcription-keywords.ts
 * `dispatchKeyword`): "microphone off" is a stop that keeps the words to
 * edit, never a discard, and a send keyword heard in the same update cannot
 * turn that stop into a send or reopen the mic.
 */
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { dispatchKeyword, type PendingSend } from "../../../src/hooks/useRealtimeTranscription/transcription-keywords.js";
import { detectKeyword } from "../../../src/lib/audio/speech-keywords.js";
import type { TranscriptionEvent } from "../../../src/machines/transcription-events.js";
import type { VoiceIntent } from "../../../src/input/voice-intent.js";

function run(transcripts: string[]) {
  const pendingSendRef: { current: PendingSend | null } = { current: null };
  const events: string[] = [];
  const intents: string[] = [];
  for (const transcript of transcripts) {
    const keyword = detectKeyword(transcript);
    if (keyword === null) throw new Error(`no keyword in ${transcript}`);
    dispatchKeyword(keyword, {
      send: (event: TranscriptionEvent) => events.push(event.type),
      pendingSendRef,
      emitIntent: (intent: VoiceIntent) => intents.push(intent.kind),
      startEvent: () => ({ type: "START", targetSessionId: null }),
    });
  }
  return { parked: pendingSendRef.current, events, intents };
}

void test("'microphone off' stops and parks the words to edit, with its phrase", async (t) => {
  t.check(run(["Book the room. Microphone off."]), {
    parked: { processedTranscript: "Book the room.", matchedPhrase: "Microphone off.", closeMic: true, purpose: "edit" },
    events: ["STOP"],
    intents: ["mic-off"],
  });
});

void test("a send keyword after 'microphone off' leaves the stop parked; the reverse sends with the mic closed", async (t) => {
  const stopFirst = run(["Book the room. Microphone off.", "send message"]);
  const sendFirst = run(["Book the room. Send message.", "microphone off"]);
  const sendAgain = run(["Book the room. Send message.", "microphone off", "send message"]);
  t.check({
    stopFirst: stopFirst.parked?.purpose,
    sendFirst: [sendFirst.parked?.purpose, sendFirst.parked?.closeMic],
    sendAgain: [sendAgain.parked?.purpose, sendAgain.parked?.closeMic],
  }, {
    stopFirst: "edit",
    sendFirst: ["send", true],
    sendAgain: ["send", true],
  });
});
