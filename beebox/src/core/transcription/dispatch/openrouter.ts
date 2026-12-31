/**
 * The HQ transcription pass over OpenRouter. Two kinds of service arrive here:
 *
 * - **The Whisper family**, which `whisper.ts` also calls directly. OpenRouter
 *   is used whenever the box holds its key (`core/openrouter.ts` decides).
 * - **MAI-Transcribe-2** (`mai`, `mai-diarized`), which has NO direct arm — the
 *   box holds no Azure credential and the model is served nowhere else we
 *   reach — so an OpenRouter key is its requirement.
 *   It is also the box's only speaker-labeling route over OpenRouter.
 *
 * **Voxtral does not route here**, and that is a measured limit rather than a
 * scoping choice. Checked against the live API on
 * 2026-09-06: `mistralai/voxtral-mini-transcribe` rejects `verbose_json` with a
 * 400 and answers `json` alone — no segments, no words, no language, and no
 * speaker labels. Mistral's `diarize` flag sent through OpenRouter's
 * provider-option passthrough changed nothing: byte-identical output and
 * identical cost, which is exactly how a silently-dropped passthrough behaves.
 * So `voxtral-diarized` over OpenRouter could not diarize at all, and plain
 * `voxtral` would quietly lose word timing and language detection. A box on
 * voxtral HQ with no Mistral key gets today's "not configured" error instead —
 * visibly unconfigured beats invisibly worse. `openai/whisper-1`, by contrast,
 * returns duration, language, and word timings identical to the direct call.
 *
 * **Only the HQ pass routes here.** `transcribeAudio` — the capture and
 * quick-capture path — can carry a `prompt` that biases the model toward
 * a card's existing content (Whisper's `prompt`, Voxtral's `context_bias`), and
 * this route does not pass it on (OpenRouter lists a `prompt` parameter as of
 * 2026-12-23; untested here). A dropped bias is a quality regression nobody
 * would see, so the batch path stays direct and this one warns if a prompt
 * ever reaches it.
 *
 * **The request is JSON, not multipart — but JSON is not size-unbounded.**
 * Measured 2026-09-10 against this same route: two synthetic two-voice WAVs
 * sent as JSON were rejected with 400 in 3–4 s, before any transcription —
 * 19.2 MB WAV (~25.6 MB as base64 JSON) and 21.1 MB WAV (~28.2 MB JSON). A
 * ~6-minute recording (~15 MB JSON) succeeds. So the JSON path has a size
 * ceiling, not "no cap" (the incident this measurement traces to:
 * `plan:resilient-voice-recording`, "The incident this plan answers"). Each
 * service that can route here carries a limit in its `lengthLimits`
 * (`shared/transcription-services.ts`), and the HQ job
 * (`core/voice-recording/hq-job/core.ts`) cuts pieces to it, to stay under
 * this ceiling. Remeasured 2026-12-06 (`plan:mai-compressed-pieces`): 51 MB
 * of JSON was accepted, so the 2026-09-10 rejection no longer reproduces; a
 * 76.5 MB request was dropped after upload, cause unknown. Multipart is
 * capped at 25 MB. MAI pieces are sent as Ogg Opus, 30 minutes to a piece (about 6.7 MB
 * of JSON); the Whisper family keeps 300 s of WAV.
 *
 * **Every request is pinned** (`openRouterProvider`) to the one company that
 * serves the model, with no data collection. The endpoint enforces both
 * (measured 2026-12-31: another `only` answers 404). On 2026-09-06 it took no
 * routing preferences, so requests before this change went unpinned. No model
 * here has a zero-retention endpoint.
 */

import ky, { isHTTPError, type HTTPError } from "ky";
import { isRecord } from "../../../shared/is-record.js";
import { errorMessage } from "../../../shared/error-guards.js";
import { isMaiHqService } from "../../../shared/transcription-services.js";
import { OPENROUTER_BASE_URL, openRouterProvider } from "../../openrouter.js";
import { buildDiarizedText, joinSegmentTexts, labeledSpeakers, repairMissingSentenceSpaces } from "../voxtral-text.js";
import { readUpstreamErrorBody, truncateUpstreamBody } from "../upstream-body.js";
import { transcodeToOggOpus } from "../opus-encoder.js";
import type {
  DetailedTranscriptionResult,
  TranscribeAudioParams,
  TranscriptionError,
  TranscriptionResult,
  WordTimestamp,
} from "./core.js";
import type { MaiHqService } from "./core.js";
import { AUDIO_CONTENT_TYPES } from "../audio-content-type.js";
import type { OpenAiHqService } from "./whisper.js";

/**
 * OpenRouter answered, but not with a transcript. Permanent: a response
 * missing its own required field is a contract change, and retrying the same
 * request will produce the same non-answer.
 */
class OpenRouterTranscriptionShapeError extends Error implements TranscriptionError {
  readonly permanent = true;
  readonly code = "bad_response_shape";
  constructor({ missing }: { missing: "object" | "text" }) {
    super(`OpenRouter transcription response is unusable: expected ${missing}`);
    this.name = "OpenRouterTranscriptionShapeError";
  }
}

/**
 * OpenRouter rejected the request with an HTTP error. Carries `status` and a
 * truncated `body` so the HQ job's `classifyHqError`
 * (`core/voice-recording/classify.ts`) can tell a size-rejection 400 apart
 * from a rate limit, and a permanent 4xx apart from a transient 5xx, without
 * re-reading the (already-consumed) response stream. `cause` keeps the
 * original `HTTPError` reachable for anyone inspecting the stack.
 */
class OpenRouterApiError extends Error implements TranscriptionError {
  readonly permanent: boolean;
  readonly code: string;
  readonly status: number;
  readonly body: string;
  constructor(
    { status, statusText, details }: { status: number; statusText: string; details: string },
    { permanent, code, cause }: { permanent: boolean; code: string; cause: unknown },
  ) {
    super(`OpenRouter transcription error: ${status} ${statusText} - ${details}`, { cause });
    this.name = "OpenRouterApiError";
    this.permanent = permanent;
    this.code = code;
    this.status = status;
    this.body = truncateUpstreamBody(details);
  }
}

/** Network error/timeout that never reached a response — always worth retrying. */
class OpenRouterNetworkError extends Error implements TranscriptionError {
  readonly permanent = false;
  readonly code = "network_error";
  constructor(cause: string) {
    super(`Network error: ${cause}`);
    this.name = "OpenRouterNetworkError";
  }
}

/** 4xx (except 429) is permanent; 5xx and 429 are worth retrying. Mirrors whisper.ts/voxtral-errors.ts. */
function isPermanentOpenRouterError(status: number): boolean {
  return status >= 400 && status < 500 && status !== 429;
}

export async function parseOpenRouterErrorResponse(error: Pick<HTTPError, "response">): Promise<OpenRouterApiError> {
  const { response } = error;
  const { text, json } = await readUpstreamErrorBody(response);
  // Compact JSON before truncation keeps MAI's `diarization_unavailable` code
  // inside the 500 characters the job classifies on.
  const details = json === undefined ? text : JSON.stringify(json);
  const permanent = isPermanentOpenRouterError(response.status);
  return new OpenRouterApiError(
    { status: response.status, statusText: response.statusText, details },
    { permanent, code: `http_${response.status}`, cause: error },
  );
}

/** What one HQ service needs from OpenRouter's transcription endpoint. */
interface OpenRouterSttModel {
  model: string;
  /** The only company the request may reach, by its OpenRouter tag. */
  provider: "openai" | "azure";
  /**
   * Whether the model answers `verbose_json`. The two LLM audio models do not —
   * the same limitation they have when called directly, where the direct arm
   * fills duration and language with empty defaults for exactly this reason.
   */
  verbose: boolean;
  /** Present when this service wants speaker labels: the options that ask for them. */
  diarize?: Record<string, unknown>;
}

/**
 * Diarization is not a normalized OpenRouter parameter, so it travels as
 * provider-specific option passthrough. Verified honored on 2026-09-06: the
 * `speaker` field comes back only when this block is sent — never with the flag
 * false, a bogus option key, or an empty options object.
 */
const AZURE_DIARIZATION = { azure: { diarization: { enabled: true } } } as const;

/** The HQ services this route serves: OpenAI's two, which can also go direct, and MAI, which cannot. */
export type OpenRouterHqService = Exclude<OpenAiHqService, "gpt-diarized"> | MaiHqService;

const OPENROUTER_STT_MODELS: Record<OpenRouterHqService, OpenRouterSttModel> = {
  whisper: { model: "openai/whisper-1", provider: "openai", verbose: true },
  "gpt-transcribe": { model: "openai/gpt-transcribe", provider: "openai", verbose: false },
  mai: { model: "microsoft/mai-transcribe-2.5", provider: "azure", verbose: true },
  "mai-diarized": { model: "microsoft/mai-transcribe-2.5", provider: "azure", verbose: true, diarize: AZURE_DIARIZATION },
};

/** Said once per process, not once per recording. */
let warnedAboutDroppedPrompt = false;

/**
 * The formats the direct Whisper arm recognizes, and therefore the ones this
 * one does. OpenRouter takes a bare format token where the direct arm sends a
 * MIME type, but the mapping from a filename must agree: the same recording
 * must not be read as webm on one route and something else on the other.
 */
const AUDIO_FORMATS: ReadonlySet<string> = new Set(Object.keys(AUDIO_CONTENT_TYPES));

/**
 * `memo.wav` → `wav`. An unrecognized or absent extension falls back to `webm`
 * — the same guess `audioContentType` makes, and the format the
 * browser recorder actually produces.
 */
export function audioFormatToken(filename: string): string {
  const dot = filename.lastIndexOf(".");
  const ext = dot === -1 ? "" : filename.slice(dot + 1).toLowerCase();
  // An `.mp4` recording is the same container as `.m4a`, which has a token.
  if (ext === "mp4") return "m4a";
  return AUDIO_FORMATS.has(ext) ? ext : "webm";
}

/** The EBML header every WebM and Matroska file begins with. */
const EBML_MAGIC = Buffer.from([0x1a, 0x45, 0xdf, 0xa3]);
/** The page marker every Ogg file begins with. */
const OGG_MAGIC = Buffer.from("OggS", "latin1");

function startsWith(audio: Buffer, magic: Buffer): boolean {
  return audio.subarray(0, magic.length).equals(magic);
}

/**
 * The format token and bytes to send. MAI answers WebM with 400
 * `invalid_audio` (measured 2026-12-06; it takes ogg, opus, mp3, m4a, flac,
 * and wav), so for MAI the first bytes decide before the name does: WebM is
 * transcoded to Ogg Opus whatever its name, Ogg (a `.opus` file included) is
 * sent as `ogg` unchanged, and anything else whose name gives `webm` (an
 * unknown extension falls back to it) is transcoded too. The HQ job's pieces
 * are already WAV or Ogg and pass through untouched.
 */
export async function audioForModel(
  variant: OpenRouterHqService,
  { audio, filename }: { audio: Buffer; filename: string },
): Promise<{ data: Buffer; format: string }> {
  const format = audioFormatToken(filename);
  if (!isMaiHqService(variant)) return { data: audio, format };
  if (startsWith(audio, EBML_MAGIC)) return { data: await transcodeToOggOpus(audio), format: "ogg" };
  if (startsWith(audio, OGG_MAGIC)) return { data: audio, format: "ogg" };
  if (format === "webm") return { data: await transcodeToOggOpus(audio), format: "ogg" };
  return { data: audio, format };
}

export async function transcribeAudioOpenRouter(
  apiKey: string,
  { variant, ...params }: TranscribeAudioParams & { variant: OpenRouterHqService },
): Promise<TranscriptionResult | DetailedTranscriptionResult> {
  const { model, provider, verbose, diarize } = OPENROUTER_STT_MODELS[variant];
  const diarization = diarize !== undefined;
  const wordTimestamps = params.options?.wordTimestamps === true;

  if (params.prompt !== undefined && params.prompt !== "" && !warnedAboutDroppedPrompt) {
    warnedAboutDroppedPrompt = true;
    console.warn(
      "[transcription/openrouter] context-biasing prompt dropped: the OpenRouter route does not " +
        "send one.",
    );
  }

  const audio = await audioForModel(variant, { audio: params.audioBuffer, filename: params.filename });

  let body: unknown;
  try {
    body = await ky
      .post("audio/transcriptions", {
        prefixUrl: OPENROUTER_BASE_URL,
        headers: { Authorization: `Bearer ${apiKey}` },
        retry: 2,
        timeout: 120_000,
        json: {
          model,
          input_audio: { data: audio.data.toString("base64"), format: audio.format },
          response_format: verbose ? "verbose_json" : "json",
          // MAI returns segments — and so speaker labels — only when word
          // granularity is asked for, so diarization implies it.
          ...(verbose && (wordTimestamps || diarization) && { timestamp_granularities: ["word"] }),
          provider: { ...openRouterProvider(provider), ...(diarize !== undefined && { options: diarize }) },
        },
      })
      .json<unknown>();
  } catch (error) {
    if (isHTTPError(error)) throw await parseOpenRouterErrorResponse(error);
    throw new OpenRouterNetworkError(errorMessage(error));
  }

  return shapeOpenRouterResult(body, { diarization, wordTimestamps, segmented: verbose });
}

interface ParsedSegment {
  text: string;
  /** Segment end in seconds, when the provider timed it — the duration ladder's last rung. */
  end?: number;
  /**
   * Renamed from OpenRouter's numeric `speaker` so the shared
   * `buildDiarizedText` — written against Voxtral's string ids — keeps
   * producing the same "Speaker 0:" lines from either backend.
   */
  speaker_id?: string | null;
}

/**
 * Turn OpenRouter's normalized response into the shape every transcription
 * caller already handles. Mirrors the direct arms' precedence — word timestamps
 * win, then segment rejoining, then the raw text — so a box switching routes
 * sees the same transcript structure it saw before.
 */
export function shapeOpenRouterResult(
  body: unknown,
  { diarization, wordTimestamps, segmented }: {
    diarization: boolean;
    wordTimestamps: boolean;
    /** False for a model that answers with plain text, which is already spaced and is kept as it is. */
    segmented?: boolean;
  },
): TranscriptionResult | DetailedTranscriptionResult {
  if (!isRecord(body)) throw new OpenRouterTranscriptionShapeError({ missing: "object" });
  throwIfErrorEnvelope(body);
  if (typeof body["text"] !== "string") {
    throw new OpenRouterTranscriptionShapeError({ missing: "text" });
  }
  const rawText = body["text"];
  // Empty, not "unknown", when the model did not report one: `whisper.ts` fills
  // `""` in the same case. GPT Transcribe names a language on the direct route
  // and none here (measured 2026-12-31), so its transcripts carry no language.
  const language = typeof body["language"] === "string" ? body["language"] : "";
  const segments = parseSegments(body["segments"]);
  const words = parseWords(body["words"]);
  const duration = resolveDuration(body, { segments, words });

  // Word timing wins over speaker labels when both are asked for, matching
  // `shapeVoxtralResult` — two diarized services must not disagree about what
  // `--timestamps` returns. MAI could in principle serve both at once (it puts
  // a `speaker` on every word), but `WordTimestamp` has nowhere to carry one,
  // so honoring the existing precedence beats inventing a divergence here.
  if (wordTimestamps && words !== null) {
    return { text: rawText, duration, language, words } satisfies DetailedTranscriptionResult;
  }

  // Diarized output is speaker-prefixed lines, the shape `voxtral-diarized`
  // already produces, so a reader downstream cannot tell the backends apart.
  // A provider-option passthrough the provider ignores fails silently by
  // construction. With no label at all, say so rather than let the caller
  // believe diarization ran — the same guard `warnIfDiarizationUnlabeled` gives
  // the direct Voxtral arm. One labeled speaker is a real answer, not a failure.
  if (diarization && labeledSpeakers(segments ?? []).size === 0) {
    console.warn(
      "[transcription/openrouter] diarization requested but no speaker labels came back. Either the recording has "
        + "one speaker, or the provider did not honor the diarization option.",
    );
  }
  const labeledText = diarization ? buildDiarizedText(segments) : null;
  const text = labeledText ?? joinSegmentTexts(segments) ?? (segmented === false ? rawText : repairMissingSentenceSpaces(rawText));
  return { text, duration, language, ...(diarization && { diarized: labeledText !== null }) };
}

/**
 * OpenRouter can answer HTTP 200 with an error in the body. Measured
 * 2026-12-06: a 90-minute MAI request returned
 * `{"error":{"message":"Provider returned 524","code":524}}` with status 200
 * after 162 s. Treated as the status it names, so the HQ job retries a
 * provider timeout instead of failing it as a malformed response.
 */
function throwIfErrorEnvelope(body: Record<string, unknown>): void {
  const error = body["error"];
  if (!isRecord(error) || typeof error["code"] !== "number") return;
  const status = error["code"];
  throw new OpenRouterApiError(
    { status, statusText: "(error in a 200 response)", details: JSON.stringify(error) },
    { permanent: isPermanentOpenRouterError(status), code: `http_${String(status)}`, cause: body },
  );
}

/**
 * Duration, in the order the answer is most likely to be right: the top-level
 * field, then the seconds of audio OpenRouter says it billed for, then the end
 * of the last thing it timed. Mirrors the direct Voxtral arm's ladder
 * (`voxtral-request.ts`) rather than reporting `0s` for a successful pass —
 * duration lands in a card's frontmatter, where a zero reads as fact.
 */
function resolveDuration(
  body: Record<string, unknown>,
  { segments, words }: { segments: ParsedSegment[] | undefined; words: WordTimestamp[] | null },
): number {
  if (typeof body["duration"] === "number") return body["duration"];
  const usage = body["usage"];
  if (isRecord(usage) && typeof usage["seconds"] === "number") return usage["seconds"];
  return segments?.[segments.length - 1]?.end ?? words?.[words.length - 1]?.end ?? 0;
}

function parseSegments(raw: unknown): ParsedSegment[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const segments: ParsedSegment[] = [];
  for (const item of raw) {
    if (!isRecord(item) || typeof item["text"] !== "string") continue;
    const speaker = item["speaker"];
    segments.push({
      text: item["text"],
      ...(typeof item["end"] === "number" && { end: item["end"] }),
      ...(typeof speaker === "number" && { speaker_id: `speaker_${String(speaker)}` }),
    });
  }
  return segments.length === 0 ? undefined : segments;
}

/**
 * Null rather than an empty list when the provider returned no word timing, so
 * the caller falls through to the plain result instead of promising a
 * `DetailedTranscriptionResult` with nothing in it.
 */
function parseWords(raw: unknown): WordTimestamp[] | null {
  if (!Array.isArray(raw)) return null;
  const words: WordTimestamp[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    const { word, start, end } = item;
    if (typeof word !== "string" || typeof start !== "number" || typeof end !== "number") continue;
    words.push({ word: word.trim(), start, end });
  }
  return words.length === 0 ? null : words;
}
