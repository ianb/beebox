/**
 * OpenAI's transcription endpoint, as a sibling of `voxtral.ts` and
 * `deepgram.ts` rather than a passenger in the dispatcher.
 *
 * Three models share one endpoint and each takes its own response format:
 * `whisper-1` returns `verbose_json` with duration, language, and optional
 * word timing; `gpt-transcribe` refuses that format and returns `json` with
 * the language and billed seconds; `gpt-4o-transcribe-diarize` returns
 * `diarized_json`, whose segments each name a speaker. The first two are also
 * reachable through OpenRouter (`openrouter.ts`); `core.ts` picks the route.
 */

import ky, { isHTTPError } from "ky";
import { z } from "zod";
import { buildMultipartForm, type MultipartPart } from "../../../lib/multipart.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { getOpenAiThinkingKey } from "../../openai-thinking-key.js";
import type {
  DetailedTranscriptionResult,
  TranscribeAudioParams,
  TranscriptionError,
  TranscriptionResult,
} from "./core.js";
import { buildDiarizedText } from "../voxtral-text.js";
import { readUpstreamErrorBody, truncateUpstreamBody } from "../upstream-body.js";

const OPENAI_ENDPOINT = "https://api.openai.com/v1/audio/transcriptions";

class MissingWhisperKeyError extends Error implements TranscriptionError {
  readonly permanent = true;
  readonly code = "missing_api_key";
  constructor() {
    super(
      'No OpenAI key for transcription — ask the boxholder to grant the "openai-thinking" ' +
        "secret to this box",
    );
    this.name = "MissingWhisperKeyError";
  }
}

class WhisperNetworkError extends Error implements TranscriptionError {
  readonly permanent = false;
  readonly code = "network_error";
  constructor(cause: string) {
    super(`Network error: ${cause}`);
    this.name = "WhisperNetworkError";
  }
}

/** A successful answer without usable text. Asking again would not change it. */
class OpenAiTranscriptionShapeError extends Error implements TranscriptionError {
  readonly permanent = true;
  readonly code = "bad_response_shape";
  constructor(cause: z.ZodError) {
    super(`OpenAI transcription response is unusable: ${z.prettifyError(cause)}`, { cause });
    this.name = "OpenAiTranscriptionShapeError";
  }
}

class WhisperApiError extends Error implements TranscriptionError {
  readonly permanent: boolean;
  readonly code: string;
  readonly status: number;
  readonly body: string;
  constructor(
    { status, statusText, details }: { status: number; statusText: string; details: string },
    meta: { permanent: boolean; code: string },
  ) {
    super(`Whisper API error: ${status} ${statusText} - ${details}`);
    this.name = "WhisperApiError";
    this.permanent = meta.permanent;
    this.code = meta.code;
    this.status = status;
    this.body = truncateUpstreamBody(details);
  }
}

interface OpenAiModel {
  model: string;
  responseFormat: "verbose_json" | "json" | "diarized_json";
  timeoutMs: number;
}

const OPENAI_MODELS = {
  whisper: { model: "whisper-1", responseFormat: "verbose_json", timeoutMs: 120_000 },
  "gpt-transcribe": { model: "gpt-transcribe", responseFormat: "json", timeoutMs: 120_000 },
  // Takes about half the audio's length to answer (measured 2026-12-23), and
  // `bbx chat retranscribe --file` sends a whole recording in one request.
  "gpt-diarized": { model: "gpt-4o-transcribe-diarize", responseFormat: "diarized_json", timeoutMs: 600_000 },
} as const satisfies Record<string, OpenAiModel>;
export type OpenAiHqService = keyof typeof OPENAI_MODELS;

const openAiTranscriptSchema = z.object({
  text: z.string(),
  duration: z.number().nullish(),
  language: z.string().nullish(),
  words: z.array(z.object({ word: z.string(), start: z.number(), end: z.number() })).nullish(),
  /** `gpt-transcribe` only: the languages it heard, most likely first. */
  languages: z.array(z.object({ code: z.string() })).nullish(),
  usage: z.object({ seconds: z.number().nullish() }).nullish(),
  /** `gpt-4o-transcribe-diarize` only. */
  segments: z.array(z.object({ text: z.string(), speaker: z.string().nullish() })).nullish(),
});

/** Turn any of the three models' answers into the shape every caller handles. */
export function shapeOpenAiResult(
  body: unknown,
  { variant, wordTimestamps }: { variant: OpenAiHqService; wordTimestamps: boolean },
): TranscriptionResult | DetailedTranscriptionResult {
  const { data: parsed, error } = openAiTranscriptSchema.safeParse(body);
  if (parsed === undefined) throw new OpenAiTranscriptionShapeError(error);
  const result = {
    text: parsed.text,
    duration: parsed.duration ?? parsed.usage?.seconds ?? 0,
    language: parsed.language ?? parsed.languages?.[0]?.code ?? "",
  };
  if (variant === "gpt-diarized") {
    // "@" is the letter before "A": the model's mark for speech it gave no one.
    const segments = parsed.segments?.map(({ text, speaker }) => ({
      text,
      speaker_id: speaker === "@" ? null : speaker ?? null,
    }));
    const labeled = buildDiarizedText(segments);
    return { ...result, text: labeled ?? result.text, diarized: labeled !== null };
  }
  if (wordTimestamps && parsed.words) {
    return { ...result, words: parsed.words } satisfies DetailedTranscriptionResult;
  }
  return result;
}

export async function transcribeAudioWhisper(
  params: TranscribeAudioParams,
  opts?: { variant: OpenAiHqService },
): Promise<TranscriptionResult | DetailedTranscriptionResult> {
  opts = opts ?? { variant: "whisper" };
  const { audioBuffer, filename, prompt, options } = params;
  // The same `openai-thinking` resolver its siblings use (voxtral, deepgram):
  // the machine secret store first, then the env var. `boxRoot` is optional on
  // `TranscribeAudioParams`, and a caller that omits it gets the env path only
  // — there is no box to check grants for.
  const apiKey = await getOpenAiThinkingKey(params.boxRoot, { observe: true });
  if (!apiKey) {
    throw new MissingWhisperKeyError();
  }
  const { model, responseFormat, timeoutMs } = OPENAI_MODELS[opts.variant];
  const wordTimestamps = responseFormat === "verbose_json" && options?.wordTimestamps === true;

  // Detect content type from extension
  const ext = filename.split(".").pop()?.toLowerCase();
  const contentType = getContentType(ext);

  // Build multipart form data
  const parts: MultipartPart[] = [
    {
      kind: "file",
      file: { name: "file", filename, contentType, data: audioBuffer },
    },
    { kind: "field", field: { name: "model", value: model } },
    { kind: "field", field: { name: "response_format", value: responseFormat } },
  ];

  if (wordTimestamps) {
    parts.push({ kind: "field", field: { name: "timestamp_granularities[]", value: "word" } });
  }
  // The diarizing model requires a chunking strategy past 30 s and refuses a prompt.
  if (responseFormat === "diarized_json") {
    parts.push({ kind: "field", field: { name: "chunking_strategy", value: "auto" } });
  } else if (prompt) {
    parts.push({ kind: "field", field: { name: "prompt", value: prompt } });
  }

  const { body, boundary } = buildMultipartForm(parts);

  try {
    const answer = await ky
      .post(OPENAI_ENDPOINT, {
        body,
        headers: {
          Authorization: `Bearer ${apiKey}`,
          "Content-Type": `multipart/form-data; boundary=${boundary}`,
        },
        retry: 2,
        timeout: timeoutMs,
      })
      .json<unknown>();
    return shapeOpenAiResult(answer, { variant: opts.variant, wordTimestamps });
  } catch (error) {
    if (isTranscriptionError(error)) {
      throw error;
    }

    // ky HTTPError — parse the response for error details
    if (isHTTPError(error)) {
      throw await parseErrorResponse(error.response);
    }

    // Network or other errors are intermittent
    throw new WhisperNetworkError(errorMessage(error));
  }
}


/** Audio extension → MIME type. `openrouter.ts` derives its accepted formats from these keys. */
export const AUDIO_CONTENT_TYPES: Readonly<Record<string, string>> = {
  webm: "audio/webm",
  mp3: "audio/mpeg",
  m4a: "audio/m4a",
  wav: "audio/wav",
  ogg: "audio/ogg",
  flac: "audio/flac",
};

function getContentType(ext: string | undefined): string {
  const contentType = ext === undefined ? undefined : AUDIO_CONTENT_TYPES[ext];
  return contentType ?? "audio/webm";
}

const whisperErrorBodySchema = z.object({
  error: z.object({ message: z.string().optional(), code: z.string().optional() }).optional(),
});

async function parseErrorResponse(response: Response): Promise<TranscriptionError> {
  const { text, json } = await readUpstreamErrorBody(response);
  const errorJson = whisperErrorBodySchema.safeParse(json).data;
  const errorDetails = errorJson?.error?.message ?? text;
  const errorCode = errorJson?.error?.code;

  // Determine if error is permanent
  const permanent = isPermanentError(response.status, errorCode);

  return new WhisperApiError(
    { status: response.status, statusText: response.statusText, details: errorDetails },
    { permanent, code: errorCode ?? `http_${response.status}` }
  );
}

function isPermanentError(status: number, code: string | undefined): boolean {
  // 4xx errors (except 429 rate limit) are usually permanent
  if (status >= 400 && status < 500 && status !== 429) {
    return true;
  }

  // Specific permanent error codes
  const permanentCodes = ["invalid_api_key", "invalid_request_error", "invalid_file_format"];
  return code !== undefined && permanentCodes.includes(code);
}

function isTranscriptionError(error: unknown): error is TranscriptionError {
  return (
    typeof error === "object" &&
    error !== null &&
    "message" in error &&
    "permanent" in error
  );
}
