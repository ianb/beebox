// # OpenAI transcription: one shape from three answers
//
// `shapeOpenAiResult` (`src/core/transcription/dispatch/whisper.ts`) reads the
// three response formats OpenAI's models give. The bodies below are cut down
// from real answers of 2026-12-23 to synthetic speech.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { shapeOpenAiResult } from "../../../../src/core/transcription/dispatch/whisper.js";
import { extractHqErrorInput } from "../../../../src/core/transcription/dispatch/core.js";
import { classifyHqError } from "../../../../src/core/voice-recording/classify.js";
import { wordTimedHqService } from "../../../../src/shared/transcription-services.js";

void test("gpt-transcribe reports its language and billed seconds", (t) => {
  const body = { text: "Move the appointment.", languages: [{ code: "en" }], usage: { type: "duration", seconds: 7 } };
  t.check(shapeOpenAiResult(body, { variant: "gpt-transcribe", wordTimestamps: false }), {
    text: "Move the appointment.",
    duration: 7,
    language: "en",
  });
  t.end();
});

// "@" is speech the model gave to no one; it must not become a third speaker.
void test("gpt-diarized becomes speaker-prefixed lines, with unassigned speech left unnumbered", (t) => {
  const segments = [
    { text: " Did you water the lemon tree?", speaker: "A", start: 0, end: 2.3 },
    { text: " I did.", speaker: "B", start: 2.9, end: 5.6 },
    { text: " Mm.", speaker: "@", start: 5.7, end: 5.9 },
    { text: " Then skip it", speaker: "A", start: 6.3, end: 7.6 },
    { text: " please.", speaker: "A", start: 8, end: 8.2 },
  ];
  t.check(shapeOpenAiResult({ text: "…", duration: 8.2, segments }, { variant: "gpt-diarized", wordTimestamps: false }), {
    text: "Speaker 0: Did you water the lemon tree?\nSpeaker 1: I did.\nunknown: Mm.\nSpeaker 0: Then skip it please.",
    duration: 8.2,
    language: "",
    diarized: true,
  });
  t.end();
});

void test("One voice stays plain text", (t) => {
  const body = { text: "Send it.", duration: 1, segments: [{ text: " Send it.", speaker: "A" }] };
  t.check(shapeOpenAiResult(body, { variant: "gpt-diarized", wordTimestamps: false }), {
    text: "Send it.",
    duration: 1,
    language: "",
    diarized: false,
  });
  t.end();
});

void test("Whisper keeps word timings when asked, and stands in for the models without them", (t) => {
  const words = [{ word: "Send", start: 0, end: 0.4 }];
  t.check(shapeOpenAiResult({ text: "Send", duration: 1, language: "english", words }, { variant: "whisper", wordTimestamps: true }), {
    text: "Send",
    duration: 1,
    language: "english",
    words,
  });
  t.check((["gpt-transcribe", "gpt-diarized", "voxtral", "mai"] as const).map(wordTimedHqService), ["whisper", "whisper", "voxtral", "mai"]);
  t.end();
});

void test("a null detail is absent, and an answer without text fails for good", async (t) => {
  const opts = { variant: "gpt-transcribe", wordTimestamps: false } as const;
  t.check(shapeOpenAiResult({ text: "Hi.", language: null, usage: null }, opts), { text: "Hi.", duration: 0, language: "" });
  const failure = ((): unknown => {
    try {
      return shapeOpenAiResult({ text: null }, opts);
    } catch (e) {
      return e;
    }
  })();
  t.check(classifyHqError(extractHqErrorInput(failure)), "permanent");
});
