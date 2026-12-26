// # OpenRouter transcription: shaping the normalized response
//
// The HQ transcription fallback (`src/core/transcription/dispatch/openrouter.ts`) reaches
// the same OpenAI models `whisper.ts` calls directly, and OpenRouter hands back
// one normalized shape. These tests cover the translation into the result every
// transcription caller already handles — no network, just the shaper.
//
// Two kinds of service arrive here: `whisper` and `gpt-transcribe`, for which OpenRouter is a
// fallback, and MAI-Transcribe-2 (`mai`, `mai-diarized`), which has no other route
// at all. Voxtral is deliberately absent — measured against the live API,
// OpenRouter's `voxtral-mini-transcribe` refuses `verbose_json` and cannot
// diarize, so that service stays on Mistral.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { shapeOpenRouterResult, audioFormatToken, audioForModel, parseOpenRouterErrorResponse } from "../../../../src/core/transcription/dispatch/openrouter.js";
import {
  HQ_TRANSCRIPTION_SERVICES,
  extractHqErrorInput,
  hqRoutesThroughOpenRouter,
  isMaiHqService,
} from "../../../../src/core/transcription/dispatch/core.js";
import { AUDIO_CONTENT_TYPES } from "../../../../src/core/transcription/audio-content-type.js";
import { classifyHqError } from "../../../../src/core/voice-recording/classify.js";

// ## Which HQ services route here at all
//
// Voxtral stays on Mistral, Gemini on its own key, and OpenAI's speaker-labeling
// model on the direct route; everything else reaches
// OpenRouter one way or another.
void test("Voxtral stays on Mistral; everything else reaches OpenRouter one way or another.", async (t) => {
  const routable = HQ_TRANSCRIPTION_SERVICES.filter(hqRoutesThroughOpenRouter);
  t.check(routable.join(","), "gpt-transcribe,whisper,mai,mai-diarized");
});

// The MAI pair is not a fallback but a requirement — those two have no direct arm,
// so `isMaiHqService` is what tells the dispatcher to demand an OpenRouter key
// rather than fall back to one.
void test("The MAI pair is not a fallback but a requirement — those two have no direct a...", async (t) => {
  const maiOnly = HQ_TRANSCRIPTION_SERVICES.filter(isMaiHqService);
  t.check(maiOnly.join(","), "mai,mai-diarized");
});

// ## The format token comes off the filename
//
// OpenRouter wants a bare format token, not a MIME type, and derives nothing from
// a filename it is never sent. An unrecognized or absent extension falls back to
// `webm` — the same guess `audioContentType` makes for the direct Whisper arm, so one
// recording cannot be read as two different formats depending on the route.
void test("OpenRouter wants a bare format token, not a MIME type, and derives nothing fr...", async (t) => {
  const tokens = ["voice.wav", "voice.MP3", "voice.mpga", "voice"].map(audioFormatToken);
  t.check(tokens.join(","), "wav,mp3,webm,webm");
});

// Every extension the direct Whisper arm gives a MIME type keeps its own token
// here, so the two routes read a recording as the same format.
void test("Every Whisper-arm extension keeps its own OpenRouter format token.", async (t) => {
  const exts = Object.keys(AUDIO_CONTENT_TYPES);
  t.check(exts.map((ext) => audioFormatToken(`voice.${ext}`)).join(","), exts.join(","));
});

// ## WebM bound for MAI goes through the transcoder; everything else passes through
//
// MAI refuses WebM (400 `invalid_audio`), so a file that is WebM by its name
// (an unknown extension falls back to `webm`) or by its first bytes (the EBML
// header, under any name) is transcoded to Ogg before a MAI request. Here the
// "WebM" is not audio past its header, so reaching the transcoder shows as its
// error. Whisper takes WebM as is, and MAI takes WAV as is. An Ogg file named
// `.opus` (whose name falls back to `webm`) is sent unchanged, not encoded a
// second time.
void test("WebM bound for MAI goes through the transcoder; everything else passes through", async (t) => {
  const bytes = Buffer.from("not audio");
  const ebml = Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x00]);
  const ogg = Buffer.from("OggS\0", "latin1");
  const sent = async (variant: "mai" | "mai-diarized" | "whisper", file: { filename: string; audio: Buffer }) =>
    audioForModel(variant, file).then(
      (a) => `${a.format}${a.data === file.audio ? " (unchanged)" : ""}`,
      (e: unknown) => (e instanceof Error ? e.name : String(e)),
    );
  t.check(
    {
      maiWebm: await sent("mai", { filename: "voice.webm", audio: bytes }),
      maiDiarizedNoExtension: await sent("mai-diarized", { filename: "voice", audio: bytes }),
      whisperWebm: await sent("whisper", { filename: "voice.webm", audio: bytes }),
      maiWav: await sent("mai", { filename: "voice.wav", audio: bytes }),
      maiWebmBytesNamedWav: await sent("mai", { filename: "voice.wav", audio: ebml }),
      maiOggNamedOpus: await sent("mai", { filename: "voice.opus", audio: ogg }),
    },
    {
      maiWebm: "OpusEncoderError",
      maiDiarizedNoExtension: "OpusEncoderError",
      whisperWebm: "webm (unchanged)",
      maiWav: "wav (unchanged)",
      maiWebmBytesNamedWav: "OpusEncoderError",
      maiOggNamedOpus: "ogg (unchanged)",
    },
  );
});

// ## Word timestamps win when they came back
void test("Word timestamps win when they came back", async (t) => {
  const wordBody = {
    text: "hello there",
    duration: 1.5,
    language: "english",
    words: [{ word: " hello ", start: 0, end: 0.4 }, { word: "there", start: 0.4, end: 0.9 }],
  };
  const withWords = shapeOpenRouterResult(wordBody, { diarization: false, wordTimestamps: true });
  t.check(withWords, {
    text: "hello there",
    duration: 1.5,
    language: "english",
    words: [
      {
        word: "hello",
        start: 0,
        end: 0.4,
      },
      {
        word: "there",
        start: 0.4,
        end: 0.9,
      },
    ],
  });
});

// Asking for word timing and getting none is not an error — the caller falls
// through to the plain result rather than being handed an empty `words` array it
// would read as "this recording has no words".
void test("Asking for word timing and getting none is not an error — the caller falls th...", async (t) => {
  const bare = { text: "hello there", duration: 1.5, language: "english" };
  const noWords = shapeOpenRouterResult(bare, { diarization: false, wordTimestamps: true });
  t.check(noWords, {
    text: "hello there",
    duration: 1.5,
    language: "english",
  });
});

// ## Diarization: a numeric speaker becomes a speaker line
//
// OpenRouter reports the speaker as a number per segment where Voxtral reports a
// `speaker_id` string. The number is renamed on the way in so the shared
// `buildDiarizedText` produces the same "Speaker N:" transcript from either
// backend — a reader downstream cannot tell which service produced it.
void test("OpenRouter reports the speaker as a number per segment where Voxtral reports...", async (t) => {
  const twoSpeakers = {
    text: "Where did you go?I went home.",
    duration: 4,
    language: "english",
    segments: [{ text: "Where did you go?", start: 0, end: 2, speaker: 0 }, { text: "I went home.", start: 2, end: 4, speaker: 1 }],
  };
  const diarized = shapeOpenRouterResult(twoSpeakers, { diarization: true, wordTimestamps: false });
  await t.checkText(diarized.text, `Speaker 0: Where did you go?
Speaker 1: I went home.`);

  t.check(diarized.diarized, true);
});

// A provider's speaker numbers can start at 1 or follow another order. Speakers
// are numbered by first appearance, so the first voice is always Speaker 0
// (shown to the agent as "Speaker 1A" after relabeling), never Speaker 1 or 2.
void test("Speakers are numbered by first appearance, whatever ids the provider sent", async (t) => {
  const result = shapeOpenRouterResult({
    text: "Hi.Hello.Bye.",
    duration: 3,
    segments: [
      { text: "Hi.", start: 0, end: 1, speaker: 2 },
      { text: "Hello.", start: 1, end: 2, speaker: 1 },
      { text: "Bye.", start: 2, end: 3, speaker: 2 },
    ],
  }, { diarization: true, wordTimestamps: false });
  await t.checkText(result.text, `Speaker 0: Hi.
Speaker 1: Hello.
Speaker 0: Bye.`);
});

// One labeled speaker is not worth labeling: "Speaker 1A:" on every line says
// nothing a reader needs. The text comes back plain and `diarized` is false, as
// for a recording with no labels.
void test("One labeled speaker comes back as plain text, not speaker lines", async (t) => {
  const solo = shapeOpenRouterResult({
    text: "Hi.Bye.",
    duration: 2,
    segments: [{ text: "Hi.", start: 0, end: 1, speaker: 0 }, { text: "Bye.", start: 1, end: 2, speaker: 0 }],
  }, { diarization: true, wordTimestamps: false });
  t.check(solo, { text: "Hi. Bye.", duration: 2, language: "", diarized: false });
});

// Diarization requested but no speaker on any segment is the mono-speaker case, or
// a provider that ignored the option. Either way the text is rebuilt from the
// segments and `diarized` says plainly that it is not speaker-labeled — which is
// the condition the caller warns about.
void test("Diarization requested but no speaker on any segment is the mono-speaker case,...", async (t) => {
  const unlabeled = {
    text: "Where did you go?I went home.",
    duration: 4,
    segments: [{ text: "Where did you go?", start: 0, end: 2 }, { text: "I went home.", start: 2, end: 4 }],
  };
  const mono = shapeOpenRouterResult(unlabeled, { diarization: true, wordTimestamps: false });
  t.check(`${mono.text} | ${String(mono.diarized)}`, "Where did you go? I went home. | false");
});

// Word timing wins when both are asked for, matching `shapeVoxtralResult`: two
// diarized services must not disagree about what `--timestamps` returns.
void test("Word timing wins when both are asked for, matching shapeVoxtralResult:", async (t) => {
  const both = {
    text: "Where did you go?",
    duration: 2,
    segments: [{ text: "Where did you go?", start: 0, end: 2, speaker: 0 }],
    words: [{ word: "Where", start: 0, end: 0.3 }],
  };
  const w = shapeOpenRouterResult(both, { diarization: true, wordTimestamps: true });
  t.check(`words=${String("words" in w ? w.words.length : 0)} diarized=${String(w.diarized)}`, "words=1 diarized=undefined");
});

// ## Duration falls back rather than reporting a confident zero
//
// Duration lands in a card's frontmatter, where `0s` reads as a fact rather than
// as "unknown". The ladder mirrors the direct Voxtral arm's: the top-level field,
// then the seconds OpenRouter billed for, then the end of the last timed thing.
void test("Duration lands in a card's frontmatter, where 0s reads as a fact rather than...", async (t) => {
  const billed = { text: "hi", usage: { seconds: 9.2 } };
  const fromUsage = shapeOpenRouterResult(billed, { diarization: false, wordTimestamps: false });
  const timed = { text: "hi", segments: [{ text: "hi", start: 0, end: 3.5 }] };
  const fromSegment = shapeOpenRouterResult(timed, { diarization: false, wordTimestamps: false });
  t.check(`${String(fromUsage.duration)} ${String(fromSegment.duration)}`, "9.2 3.5");
});

// ## No segments: the sentence-spacing repair still applies
//
// The `verbose_json` variants usually return segments, but the LLM audio models
// answer with `json` and nothing else. Rejoining is then impossible, so the raw
// text goes through the same missing-space repair the Voxtral arm uses. The absent
// duration and language read as empty, and the empty language matches what
// `whisper.ts` fills on the same models — one recording must not describe itself
// differently depending on which key the box holds.
void test("The verbosejson variants usually return segments, but the LLM audio models an...", async (t) => {
  const unsegmented = { text: "have gone.Generic tools" };
  const plain = shapeOpenRouterResult(unsegmented, { diarization: false, wordTimestamps: false });
  t.check(plain, {
    text: "have gone. Generic tools",
    duration: 0,
    language: "",
  });
});

// ## A response with no transcript fails permanently
//
// A body missing its own required field is a contract change, not a bad day —
// retrying the same request would produce the same non-answer.
void test("A body missing its own required field is a contract change, not a bad day — r...", async (t) => {
  const textless = { usage: { seconds: 3 } };
  await t.checkThrows(async () => (shapeOpenRouterResult(textless, { diarization: false, wordTimestamps: false })), "OpenRouterTranscriptionShapeError: OpenRouter transcription response is unusable: expected text");
});

// ## MAI's too-long-to-diarize code survives truncation
//
// The job classifies on the first 500 characters of the error body. MAI's
// `diarization_unavailable` 503 must still read as `piece-too-long` when the
// provider pretty-prints a long message before the code, so the body is
// stored as compact JSON (plan:transcription-length-limits).
void test("MAI's too-long-to-diarize code survives truncation", async (t) => {
  const body = JSON.stringify({ error: { message: "m".repeat(440), code: "diarization_unavailable" } }, null, 4);
  const response = new Response(body, { status: 503, statusText: "Service Unavailable" });
  const error = await parseOpenRouterErrorResponse({ response });
  t.check(classifyHqError(extractHqErrorInput(error)), "piece-too-long");
});

// ## An error carried in a 200 response is read as its status
//
// Measured 2026-12-06: a 90-minute MAI request came back HTTP 200 with a 524
// in the body (plan:mai-compressed-pieces). It is a provider timeout, so the
// HQ job retries the same piece and records the status, rather than failing
// on a response with no text.
void test("An error carried in a 200 response is read as its status", async (t) => {
  const envelope = { error: { message: "Provider returned 524", code: 524 } };
  const error = await (async () => {
    try {
      shapeOpenRouterResult(envelope, { diarization: true, wordTimestamps: true });
      return null;
    } catch (e) {
      return e;
    }
  })();
  const input = extractHqErrorInput(error);
  t.check({ input, classification: classifyHqError(input) }, {
    input: { status: 524, body: '{"message":"Provider returned 524","code":524}', permanent: false },
    classification: "transient",
  });
});

void test("GPT Transcribe's plain text is kept as it is, so an address is not split", async (t) => {
  const body = { text: "Open example.com. Then stop." };
  t.check(shapeOpenRouterResult(body, { diarization: false, wordTimestamps: false, segmented: false }).text, "Open example.com. Then stop.");
});
