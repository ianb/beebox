// # Gemini Transcribe: request, response shaping, and errors
//
// The `gemini` HQ service (`src/core/transcription/dispatch/gemini.ts`) calls
// `gemini-transcribe-1` on the Interactions endpoint with the box's own
// `gemini` key. The response bodies below are trimmed copies of real answers
// measured on 2026-12-12 against synthetic speech (plan:gemini-transcribe-hq).
// No network here: just the request builder, the shaper, and the dispatcher's
// missing-key answer.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  geminiAudioMimeType,
  geminiTranscribeRequest,
  shapeGeminiResult,
} from "../../../../src/core/transcription/dispatch/gemini.js";
import {
  extractHqErrorInput,
  transcribeAudioHq,
  type DetailedTranscriptionResult,
  type TranscriptionResult,
  type WordTimestamp,
} from "../../../../src/core/transcription/dispatch/core.js";
import { classifyHqError } from "../../../../src/core/voice-recording/classify.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";

const TEXT = "Hello, this is a test.";

/** A completed answer with one text part; `annotations` as given. */
function answer(annotations: unknown[]) {
  return {
    status: "completed",
    usage: { input_tokens_by_modality: [{ modality: "audio", tokens: 259 }, { modality: "text", tokens: 1 }] },
    steps: [{ type: "model_output", content: [{ type: "text", text: TEXT, annotations }] }],
  };
}

/** `[text, start_offset, end_offset]` as a timed annotation. */
const word = ([text, start, end]: [string, string, string]) =>
  ({ type: "word_info", text, start_offset: start, end_offset: end, language_code: "en" });

const TIMED = [
  word(["Hello,", "0.080s", "0.720s"]),
  word(["this", "0.720s", "0.920s"]),
  word(["is", "0.920s", "1.080s"]),
  word(["a", "1.080s", "1.200s"]),
  word(["test.", "1.200s", "2s"]),
];

const shapeOrError = (body: unknown, wordTimestamps: boolean) => {
  try {
    return shapeGeminiResult(body, { wordTimestamps });
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
};

/** The word list a result carries, `"no words"` when it carries none, or the error message. */
function wordsOf(result: string | TranscriptionResult | DetailedTranscriptionResult): string | WordTimestamp[] {
  if (typeof result === "string") return result;
  return "words" in result ? result.words : "no words";
}

// ## Plain transcription: text, language, and duration from billed audio
//
// Without word timing Gemini returns one annotation per language run. There is
// no duration field; audio is billed at 25 tokens a second, so 259 tokens is
// 10.36 s.
void test("Plain transcription: text, language, and duration from billed audio", async (t) => {
  t.check(shapeOrError(answer([{ type: "word_info", text: TEXT, language_code: "en" }]), false), {
    text: TEXT,
    duration: 10.36,
    language: "en",
  });
});

// ## Word timing, when asked, comes back parsed
void test("Word timing, when asked, comes back parsed", async (t) => {
  const result = shapeOrError(answer(TIMED), true);
  const words = wordsOf(result);
  t.check(typeof words === "string" ? words : words.map((w) => `${w.word}@${String(w.start)}-${String(w.end)}`), [
    "Hello,@0.08-0.72",
    "this@0.72-0.92",
    "is@0.92-1.08",
    "a@1.08-1.2",
    "test.@1.2-2",
  ]);
});

// ## Word timing is all or nothing
//
// The call transcript rebuilds a recording's speech from its words whenever it
// has them, so a list that leaves a word out would drop that word. A missing
// word, an unparseable or non-finite offset, or offsets that run backwards
// each drop the timing and keep the whole text. (An Infinity would also be
// written as null into the staging manifest, which then fails to load.)
void test("Word timing is all or nothing", async (t) => {
  const withoutWords = (annotations: unknown[]) => {
    const result = shapeOrError(answer(annotations), true);
    return typeof result === "string" ? result : `${String("words" in result)} ${result.text}`;
  };
  t.check(
    {
      missingWord: withoutWords(TIMED.filter((w) => w.text !== "is")),
      badOffset: withoutWords([...TIMED.slice(0, 4), word(["test.", "1.2", "2s"])]),
      backwards: withoutWords([...TIMED.slice(0, 4), word(["test.", "0.5s", "2s"])]),
      infinite: withoutWords([...TIMED.slice(0, 4), word(["test.", "1.2s", `${"9".repeat(400)}s`])]),
      noAnnotations: withoutWords([]),
    },
    {
      missingWord: `false ${TEXT}`,
      badOffset: `false ${TEXT}`,
      backwards: `false ${TEXT}`,
      infinite: `false ${TEXT}`,
      noAnnotations: `false ${TEXT}`,
    },
  );
});

// ## The language is the one covering the most text
//
// A 31-minute English recording came back with two short stretches labeled
// `nso` and `de`.
void test("The language is the one covering the most text", async (t) => {
  const result = shapeOrError(
    answer([
      { type: "word_info", text: "Hello, this is", language_code: "en" },
      { type: "word_info", text: "a", language_code: "nso" },
      { type: "word_info", text: "test.", language_code: "en" },
    ]),
    false,
  );
  t.check(typeof result === "string" ? result : result.language, "en");
});

// ## Silence is an empty transcript; a malformed success is an error
//
// Measured: five seconds of silence answers `completed` with no `steps` key at
// all. Anything else that yields no text is a broken answer, and it must not
// read as silence.
void test("Silence is an empty transcript; a malformed success is an error", async (t) => {
  const silence = { status: "completed", usage: { input_tokens_by_modality: [{ modality: "audio", tokens: 125 }] } };
  t.check(
    {
      silence: shapeOrError(silence, false),
      silenceTimedWords: wordsOf(shapeOrError(silence, true)),
      notObject: shapeOrError("oops", false),
      notCompleted: shapeOrError({ ...answer([]), status: "in_progress" }, false),
      stepsNotArray: shapeOrError({ ...answer([]), steps: {} }, false),
      noTextPart: shapeOrError({ ...answer([]), steps: [{ content: [{ type: "image" }] }] }, false),
      textNotString: shapeOrError({ ...answer([]), steps: [{ content: [{ type: "text" }] }] }, false),
    },
    {
      silence: { text: "", duration: 5, language: "" },
      silenceTimedWords: [],
      notObject: "Gemini transcription response is unusable: expected an object",
      notCompleted: "Gemini transcription response is unusable: its status is not \"completed\"",
      stepsNotArray: "Gemini transcription response is unusable: steps is not an array",
      noTextPart: "Gemini transcription response is unusable: steps hold no text part",
      textNotString: "Gemini transcription response is unusable: a text part has no text",
    },
  );
});

// ## The MIME type comes from the first bytes, then the name
//
// Job pieces are Ogg; a phone's upload is WAV; a browser recording is WebM.
// M4A is declared `audio/m4a`, as Google's transcription page lists it. An
// unknown name falls back to WebM, as the OpenRouter arm's does.
void test("The MIME type comes from the first bytes, then the name", async (t) => {
  const bytes = Buffer.from("not audio");
  t.check(
    {
      oggNamedWav: geminiAudioMimeType(Buffer.from("OggS\0", "latin1"), "piece.wav"),
      webmBytes: geminiAudioMimeType(Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0]), "voice"),
      riffBytes: geminiAudioMimeType(Buffer.from("RIFF\0", "latin1"), "segment"),
      m4a: geminiAudioMimeType(bytes, "memo.M4A"),
      mp3: geminiAudioMimeType(bytes, "memo.mp3"),
      unknown: geminiAudioMimeType(bytes, "memo.xyz"),
      inheritedName: geminiAudioMimeType(bytes, "memo.constructor"),
    },
    {
      oggNamedWav: "audio/ogg",
      webmBytes: "audio/webm",
      riffBytes: "audio/wav",
      m4a: "audio/m4a",
      mp3: "audio/mpeg",
      unknown: "audio/webm",
      inheritedName: "audio/webm",
    },
  );
});

// ## The request asks for word timing only when the caller does
//
// `store: false` goes on every request.
void test("The request asks for word timing only when the caller does", async (t) => {
  const audio = Buffer.from("abc");
  const shape = (wordTimestamps: boolean) => {
    const { input: _input, ...rest } = geminiTranscribeRequest({ audio, mimeType: "audio/ogg", wordTimestamps });
    return rest;
  };
  t.check(
    { plain: shape(false), timed: shape(true) },
    {
      plain: { model: "gemini-transcribe-1", store: false },
      timed: {
        model: "gemini-transcribe-1",
        generation_config: { transcription_config: { mode: { type: "verbatim", timestamp_granularities: ["word"] } } },
        store: false,
      },
    },
  );
});

// ## A box set to Gemini without the key fails permanently, naming the secret
//
// The HQ job gives up rather than retrying: no retry produces a credential.
void test("A box set to Gemini without the key fails permanently, naming the secret", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  process.env.BBX_SECRETS_FILE = join(await mkdtemp(join(tmpdir(), "bbx-secrets-")), "secrets.json");
  const box = await makeTmpBox();
  const error: unknown = await transcribeAudioHq(
    { audioBuffer: Buffer.from("x"), filename: "a.ogg", boxRoot: box.root },
    { service: "gemini" },
  ).then(() => null, (e: unknown) => e);
  t.check(
    {
      message: error instanceof Error ? error.message : String(error),
      code: error instanceof Error && "code" in error ? error.code : undefined,
      classified: classifyHqError(extractHqErrorInput(error)),
    },
    {
      message: "HQ transcription service \"gemini\" needs a Gemini key. Grant the \"gemini\" secret to this box, or pick a different hqService.",
      code: "missing_gemini_key",
      classified: "permanent",
    },
  );
});
