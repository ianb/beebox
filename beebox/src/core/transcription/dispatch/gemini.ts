/**
 * The HQ transcription pass on Google's Gemini Transcribe 1
 * (`gemini-transcribe-1`), direct with the box's `gemini` key
 * (`plan:gemini-transcribe-hq`).
 *
 * The model is served on the Interactions endpoint, not `generateContent`, so
 * `services/gemini-rest.ts` does not apply. Measured 2026-12-12: the request is
 * `{ model, input: [{ type: "audio", data, mime_type }], generation_config:
 * { transcription_config }, store }`; the transcript is the `text` of each
 * `type: "text"` content part under `steps`, and each part's `annotations` are
 * `word_info` spans carrying `language_code` and, when word timing is asked
 * for, `start_offset`/`end_offset` such as `"0.080s"`. There is no duration
 * field; audio is billed at exactly 25 input tokens per second, which this arm
 * reads back as the duration. Silence answers 200 with no `steps` at all.
 *
 * Audio is sent as-is. WAV, Ogg Opus, WebM Opus (with or without cues), MP3,
 * and M4A all transcribed correctly; the HQ job sends Ogg Opus pieces.
 * `store: false` is sent on every request: Google accepted it and returned no
 * interaction id, which is all that was observed.
 */

import ky, { isHTTPError, type HTTPError } from "ky";
import { isRecord } from "../../../shared/is-record.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { readUpstreamErrorBody, truncateUpstreamBody } from "../upstream-body.js";
import type {
  DetailedTranscriptionResult,
  TranscribeAudioParams,
  TranscriptionError,
  TranscriptionResult,
  WordTimestamp,
} from "./core.js";

const GEMINI_INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions";
export const GEMINI_TRANSCRIBE_MODEL = "gemini-transcribe-1";

/** Measured 2026-12-12 on every run: 259 tokens for 10.34 s, 18000 for 720 s, 47183 for 1887.3 s. */
const AUDIO_TOKENS_PER_SECOND = 25;

/**
 * Gemini answered 200, but not with a usable transcript. Permanent: the same
 * request gets the same non-answer.
 */
const SHAPE_PROBLEMS = {
  "not-json": "the body is not JSON",
  "not-object": "expected an object",
  "not-completed": "its status is not \"completed\"",
  "steps-not-array": "steps is not an array",
  "part-without-text": "a text part has no text",
  "no-text-part": "steps hold no text part",
} as const;

class GeminiTranscribeShapeError extends Error implements TranscriptionError {
  readonly permanent = true;
  readonly code = "bad_response_shape";
  constructor({ problem }: { problem: keyof typeof SHAPE_PROBLEMS }) {
    super(`Gemini transcription response is unusable: ${SHAPE_PROBLEMS[problem]}`);
    this.name = "GeminiTranscribeShapeError";
  }
}

/**
 * Gemini refused the request. `status` and the truncated `body` let the HQ
 * job's `classifyHqError` decide retry, shorter piece, or give up.
 */
class GeminiTranscribeApiError extends Error implements TranscriptionError {
  readonly permanent: boolean;
  readonly code: string;
  readonly status: number;
  readonly body: string;
  constructor({ status, details }: { status: number; details: string }, options: ErrorOptions) {
    super(`Gemini transcription error: ${String(status)} - ${details}`, options);
    this.name = "GeminiTranscribeApiError";
    // 4xx except 429 is permanent; 5xx and 429 are worth retrying — the
    // same contract as the OpenRouter and Whisper arms.
    this.permanent = status >= 400 && status < 500 && status !== 429;
    this.code = `http_${String(status)}`;
    this.status = status;
    this.body = truncateUpstreamBody(details);
  }
}

/** Network error or timeout that never reached a response — worth retrying. */
class GeminiTranscribeNetworkError extends Error implements TranscriptionError {
  readonly permanent = false;
  readonly code = "network_error";
  constructor(cause: string) {
    super(`Network error: ${cause}`);
    this.name = "GeminiTranscribeNetworkError";
  }
}

async function apiErrorFrom(error: HTTPError): Promise<GeminiTranscribeApiError> {
  const { text, json } = await readUpstreamErrorBody(error.response);
  const details = json === undefined ? text : JSON.stringify(json);
  return new GeminiTranscribeApiError({ status: error.response.status, details }, { cause: error });
}

const EXTENSION_MIME: Record<string, string> = {
  wav: "audio/wav",
  ogg: "audio/ogg",
  opus: "audio/ogg",
  webm: "audio/webm",
  mp3: "audio/mpeg",
  m4a: "audio/m4a",
  mp4: "audio/m4a",
  flac: "audio/flac",
};

function startsWith(audio: Buffer, magic: string | number[]): boolean {
  const bytes = typeof magic === "string" ? Buffer.from(magic, "latin1") : Buffer.from(magic);
  return audio.subarray(0, bytes.length).equals(bytes);
}

/**
 * The MIME type to declare: the first bytes decide where they can (EBML,
 * Ogg, RIFF), then the filename, then `audio/webm` — the browser recorder's
 * format and the same fallback `openrouter.ts` `audioFormatToken` makes.
 * Measured: the server also sniffs, so a wrong label on WAV still worked.
 */
export function geminiAudioMimeType(audio: Buffer, filename: string): string {
  if (startsWith(audio, [0x1a, 0x45, 0xdf, 0xa3])) return "audio/webm";
  if (startsWith(audio, "OggS")) return "audio/ogg";
  if (startsWith(audio, "RIFF")) return "audio/wav";
  const dot = filename.lastIndexOf(".");
  const ext = dot === -1 ? "" : filename.slice(dot + 1).toLowerCase();
  return Object.hasOwn(EXTENSION_MIME, ext) ? EXTENSION_MIME[ext] ?? "audio/webm" : "audio/webm";
}

/** The request body, exported for tests. */
export function geminiTranscribeRequest(
  { audio, mimeType, wordTimestamps }: { audio: Buffer; mimeType: string; wordTimestamps: boolean },
): Record<string, unknown> {
  return {
    model: GEMINI_TRANSCRIBE_MODEL,
    input: [{ type: "audio", data: audio.toString("base64"), mime_type: mimeType }],
    // Verbatim is the default mode; word timing is asked for only when used —
    // it cost 12% more output tokens on a 30-minute run.
    ...(wordTimestamps && {
      generation_config: {
        transcription_config: { mode: { type: "verbatim", timestamp_granularities: ["word"] } },
      },
    }),
    store: false,
  };
}

/** Said once per process, not once per recording. */
let warnedAboutDroppedPrompt = false;

export async function transcribeAudioGemini(
  apiKey: string,
  params: TranscribeAudioParams,
): Promise<TranscriptionResult | DetailedTranscriptionResult> {
  const wordTimestamps = params.options?.wordTimestamps === true;
  if (params.prompt !== undefined && params.prompt !== "" && !warnedAboutDroppedPrompt) {
    warnedAboutDroppedPrompt = true;
    console.warn(
      "[transcription/gemini] context-biasing prompt dropped: Gemini Transcribe takes a term list "
        + "(custom_vocabulary), not free text.",
    );
  }
  const json = geminiTranscribeRequest({
    audio: params.audioBuffer,
    mimeType: geminiAudioMimeType(params.audioBuffer, params.filename),
    wordTimestamps,
  });

  let raw: string;
  try {
    raw = await ky
      .post(GEMINI_INTERACTIONS_URL, {
        headers: { "x-goog-api-key": apiKey },
        // The HQ job owns retries (`classifyHqError`).
        retry: 0,
        // A 60-minute Opus request answered in 35 s; pieces are 30 minutes.
        timeout: 180_000,
        json,
      })
      .text();
  } catch (error) {
    if (isHTTPError(error)) throw await apiErrorFrom(error);
    throw new GeminiTranscribeNetworkError(errorMessage(error));
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch (_e) {
    // ignore: the shape error below names the problem; the body is not JSON.
    throw new GeminiTranscribeShapeError({ problem: "not-json" });
  }
  return shapeGeminiResult(body, { wordTimestamps });
}

interface TextPart {
  text: string;
  annotations: Record<string, unknown>[];
}

/**
 * Turn an Interactions response into the result every transcription caller
 * handles. Exported for tests.
 */
export function shapeGeminiResult(
  body: unknown,
  { wordTimestamps }: { wordTimestamps: boolean },
): TranscriptionResult | DetailedTranscriptionResult {
  if (!isRecord(body)) throw new GeminiTranscribeShapeError({ problem: "not-object" });
  if (body["status"] !== "completed") {
    throw new GeminiTranscribeShapeError({ problem: "not-completed" });
  }
  const parts = textParts(body);
  const text = parts.map((p) => p.text).join(" ").trim();
  const annotations = parts.flatMap((p) => p.annotations);
  const language = dominantLanguage(annotations);
  const words = wordTimestamps ? parseWords(annotations, text) : null;
  const duration = resolveDuration(body, words);
  return words === null ? { text, duration, language } : { text, duration, language, words };
}

/**
 * Every text part under `steps`. No `steps` key at all is silence (the
 * measured shape). Anything else malformed is an error: a broken success
 * must not read as an empty transcript.
 */
function textParts(body: Record<string, unknown>): TextPart[] {
  const steps = body["steps"];
  if (steps === undefined) return [];
  if (!Array.isArray(steps)) throw new GeminiTranscribeShapeError({ problem: "steps-not-array" });
  const parts: TextPart[] = [];
  for (const step of steps) {
    const content = isRecord(step) ? step["content"] : undefined;
    if (!Array.isArray(content)) continue;
    for (const part of content) {
      if (!isRecord(part) || part["type"] !== "text") continue;
      if (typeof part["text"] !== "string") throw new GeminiTranscribeShapeError({ problem: "part-without-text" });
      const annotations = Array.isArray(part["annotations"]) ? part["annotations"].filter(isRecord) : [];
      parts.push({ text: part["text"], annotations });
    }
  }
  if (parts.length === 0) throw new GeminiTranscribeShapeError({ problem: "no-text-part" });
  return parts;
}

/**
 * The language covering the most characters. Measured: a 31-minute English
 * run labeled two 17-character stretches `nso` and `de`.
 */
function dominantLanguage(annotations: Record<string, unknown>[]): string {
  const chars = new Map<string, number>();
  for (const a of annotations) {
    const code = a["language_code"];
    const span = a["text"];
    if (typeof code !== "string" || typeof span !== "string") continue;
    chars.set(code, (chars.get(code) ?? 0) + span.length);
  }
  let best = "";
  let bestChars = -1;
  for (const [code, n] of chars) {
    if (n > bestChars) [best, bestChars] = [code, n];
  }
  return best;
}

/** `"0.080s"` → 0.08; `"5s"` → 5. Null for anything else. */
function parseOffset(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^(\d+(?:\.\d+)?)s$/.exec(value);
  const seconds = match?.[1] === undefined ? NaN : Number(match[1]);
  // A finite number only: an Infinity would serialize as null in the staging manifest.
  return Number.isFinite(seconds) ? seconds : null;
}

/**
 * Word timings, all or nothing. The call-transcript fold
 * (`chat/call-transcript/deliver/fold.ts`) rebuilds speech from `words`
 * whenever a recording has them, so a list missing a word would drop that
 * word from the transcript; without `words` the fold keeps the full text,
 * flagged untimed. Every annotation must carry parseable, ordered offsets, and
 * the annotations' words must reproduce the transcript.
 */
function parseWords(annotations: Record<string, unknown>[], text: string): WordTimestamp[] | null {
  if (text === "") return [];
  const words: WordTimestamp[] = [];
  let lastStart = 0;
  for (const a of annotations) {
    const word = a["text"];
    const start = parseOffset(a["start_offset"]);
    const end = parseOffset(a["end_offset"]);
    if (typeof word !== "string" || start === null || end === null || end < start || start < lastStart) {
      return discardWords("an annotation has no usable timing");
    }
    lastStart = start;
    words.push({ word: word.trim(), start, end });
  }
  const collapse = (s: string) => s.split(/\s+/).filter((w) => w !== "").join(" ");
  if (collapse(words.map((w) => w.word).join(" ")) !== collapse(text)) {
    return discardWords("the timed words do not cover the transcript");
  }
  return words;
}

function discardWords(reason: string): null {
  console.warn(`[transcription/gemini] word timing dropped: ${reason}; the transcript is kept untimed.`);
  return null;
}

/** Audio tokens at the measured rate, else the last word's end, else 0. */
function resolveDuration(body: Record<string, unknown>, words: WordTimestamp[] | null): number {
  const usage = body["usage"];
  const byModality = isRecord(usage) ? usage["input_tokens_by_modality"] : undefined;
  if (Array.isArray(byModality)) {
    for (const entry of byModality) {
      if (isRecord(entry) && entry["modality"] === "audio" && typeof entry["tokens"] === "number") {
        return entry["tokens"] / AUDIO_TOKENS_PER_SECOND;
      }
    }
  }
  return words?.[words.length - 1]?.end ?? 0;
}
