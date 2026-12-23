// Transcribing a finished recording for `bbx chat retranscribe`: a staged WAV is
// cut to its service's limit, and the pieces come back as one transcript.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { buildWavHeader } from "../../../src/shared/wav.js";
import { stagedWavPcm, transcribeWholeRecording } from "../../../src/core/voice-recording/whole-recording.js";

function wav(seconds: number): Buffer {
  const pcm = Buffer.alloc(seconds * 32_000);
  return Buffer.concat([Buffer.from(buildWavHeader({ sampleRate: 16_000, channels: 1, byteLength: pcm.length })), pcm]);
}

const base = { boxRoot: undefined, sessionId: null, wordTimestamps: false };

void test("only a WAV in our own staging format can be cut", async (t) => {
  t.check(stagedWavPcm(wav(2))?.equals(Buffer.alloc(64_000)), true);
  t.check(stagedWavPcm(Buffer.from("OggS and then something else that is longer than a header")), null);
  t.check(stagedWavPcm(Buffer.alloc(10)), null);
});

void test("a recording past the service's limit goes out in pieces, each with its own speaker letter", async (t) => {
  const sent: { filename: string; bytes: number }[] = [];
  const result = await transcribeWholeRecording(
    { ...base, audio: wav(700), filename: "last-message.wav", service: "gpt-diarized" },
    {
      transcribe: async ({ filename, audioBuffer }) => {
        sent.push({ filename, bytes: audioBuffer.length });
        return { text: "Speaker 0: Hello.\nSpeaker 1: Hi.", duration: 0, language: "", diarized: true };
      },
    },
  );
  t.check(sent.map((s) => (s.bytes - 44) / 32_000), [300, 300, 100]);
  t.check(result.diarized, true);
  t.check(result.text, [1, 2, 3].map((n) => {
    const letter = "ABC"[n - 1] ?? "";
    return `— part ${String(n)} of 3 —\nSpeaker 1${letter}: Hello.\nSpeaker 2${letter}: Hi.`;
  }).join("\n\n"));
});

void test("word times count from the start of the recording, and a partial timeline is dropped", async (t) => {
  const timed = { text: "hi", duration: 0, language: "en", words: [{ word: "hi", start: 1, end: 2 }] };
  const opts = { ...base, audio: wav(400), filename: "a.wav", service: "whisper" as const, wordTimestamps: true };
  const whole = await transcribeWholeRecording(opts, { transcribe: async () => timed });
  t.check(whole.words?.map((w) => w.start), [1, 301]);
  let call = 0;
  const partial = await transcribeWholeRecording(opts, {
    transcribe: async () => (call++ === 0 ? timed : { text: "more", duration: 0, language: "en" }),
  });
  t.check(partial.words, null);
});

void test("any other file is sent as it is, once", async (t) => {
  const names: string[] = [];
  await transcribeWholeRecording(
    { ...base, audio: Buffer.from("not a wav"), filename: "memo.mp3", service: "whisper" },
    { transcribe: async ({ filename }) => { names.push(filename); return { text: "x", duration: 0, language: "" }; } },
  );
  t.check(names, ["memo.mp3"]);
});
