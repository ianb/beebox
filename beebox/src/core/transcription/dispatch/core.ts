/**
 * Audio transcription — dispatches to Whisper, Voxtral, or Deepgram based on
 * box config.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { z } from "zod";
import { transcribeAudioVoxtral } from "../voxtral/core.js";
import { transcribeAudioDeepgram } from "./deepgram.js";
import { transcribeAudioFake } from "./fake.js";
import { withCardLock } from "../../../lib/card-lock.js";
import { errnoCode } from "../../../shared/error-guards.js";
import { getOpenAiThinkingKey } from "../../openai-thinking-key.js";
import {
  HQ_TRANSCRIPTION_SERVICES,
  currentHqServiceName,
  isMaiHqService,
  TRANSCRIPTION_SERVICES,
  wordTimedHqService,
  type HqTranscriptionService,
  type MaiHqService,
  type TranscriptionService,
} from "../../../shared/transcription-services.js";
import { transcribeAudioWhisper } from "./whisper.js";
import { getOpenRouterKey, routeVia } from "../../openrouter.js";
import { transcribeAudioOpenRouter, type OpenRouterHqService } from "./openrouter.js";
import { transcribeAudioGemini } from "./gemini.js";
import { getGeminiApiKey } from "../../gemini-key.js";


/**
 * The box is configured for a MAI HQ pass but holds no OpenRouter key. Unlike
 * the other services this is not "the fallback is unavailable" — MAI has no
 * direct arm, so the key is the only way to reach it. Permanent: no retry
 * produces a credential.
 */
class MissingOpenRouterKeyError extends Error implements TranscriptionError {
  readonly permanent = true;
  readonly code = "missing_openrouter_key";
  constructor({ service }: { service: MaiHqService }) {
    super(
      `HQ transcription service "${service}" needs an OpenRouter key — MAI-Transcribe is reachable no other way. `
        + "Grant the \"openrouter\" secret to this box, or pick a different hqService.",
    );
    this.name = "MissingOpenRouterKeyError";
  }
}

/**
 * The box is configured for the Gemini HQ pass but holds no `gemini` key.
 * Gemini Transcribe has no other route here, so no fallback applies.
 * Permanent: no retry produces a credential.
 */
class MissingGeminiKeyError extends Error implements TranscriptionError {
  readonly permanent = true;
  readonly code = "missing_gemini_key";
  constructor() {
    super(
      'HQ transcription service "gemini" needs a Gemini key. Grant the "gemini" secret to this box, '
        + "or pick a different hqService.",
    );
    this.name = "MissingGeminiKeyError";
  }
}

export interface TranscriptionResult {
  text: string;
  duration: number;
  language: string;
  /**
   * True when the service ran diarization AND returned speaker-labeled
   * segments. False/absent for non-diarized passes or when diarization
   * was requested but produced no usable speaker ids (e.g. mono speaker).
   */
  diarized?: boolean;
  /**
   * The actually-resolved service name that produced this result
   * (retranscription-in-chat plan, Track 2) — set only by
   * {@link transcribeAudioHq}, which is the one caller that can resolve
   * "box default" to a concrete name. The batch `transcribeAudio` dispatch
   * and the individual per-service functions leave it unset.
   */
  service?: string;
}

export interface WordTimestamp {
  word: string;
  start: number;  // seconds
  end: number;    // seconds
  /**
   * Per-word acoustic confidence (0–1), when the backend reports one.
   * Only Deepgram does; absent means "no confidence data backs this
   * word" — not "confident" and not "low confidence".
   */
  confidence?: number;
}

export interface DetailedTranscriptionResult extends TranscriptionResult {
  words: WordTimestamp[];
}

export interface TranscriptionOptions {
  wordTimestamps?: boolean;
}

export interface TranscriptionError extends Error {
  permanent: boolean; // If true, don't retry
  code?: string;
  /**
   * The HTTP status the provider responded with, when the failure reached a
   * response at all (absent for a network error/timeout, or an error thrown
   * before any request — e.g. a missing key). Read by the HQ job
   * (`core/voice-recording/hq-job.ts`) to classify a piece failure via
   * {@link extractHqErrorInput}.
   */
  status?: number;
  /**
   * The response body, already read (and truncated to ≤500 chars) by the arm
   * that threw this. Lets the HQ job tell MAI's 503
   * `diarization_unavailable` apart from any other 503 without re-reading a
   * consumed response stream.
   */
  body?: string;
}

/**
 * Pull the `{status, body, permanent}` triple the HQ job's `classifyHqError`
 * needs out of any HQ arm's thrown error. Every arm (whisper, voxtral,
 * OpenRouter) now populates `status`/`body` on its own `TranscriptionError`
 * subclasses at throw time, so this is a synchronous field read — no arm
 * needs a second, job-side response-body read. An error that isn't a
 * `TranscriptionError` at all (a bug, not an HQ failure) yields `{}`, which
 * `classifyHqError` treats as transient.
 */
export function extractHqErrorInput(error: unknown): { status?: number; body?: string; permanent?: boolean } {
  if (!isTranscriptionErrorShape(error)) return {};
  return {
    ...(error.status !== undefined && { status: error.status }),
    ...(error.body !== undefined && { body: error.body }),
    permanent: error.permanent,
  };
}

function isTranscriptionErrorShape(error: unknown): error is TranscriptionError {
  return error instanceof Error && "permanent" in error;
}

/**
 * Parameters for transcribeAudio
 */
export interface TranscribeAudioParams {
  audioBuffer: Buffer;
  filename: string;
  prompt?: string;
  options?: TranscriptionOptions;
  boxRoot?: string;
}

// The vocabulary itself lives in `shared/` so the frontend picker and the tRPC
// input schema read the same closed set this dispatcher does; re-exported here
// because this module is what most callers already import.
export {
  HQ_TRANSCRIPTION_SERVICES,
  isMaiHqService,
  type HqTranscriptionService,
  type MaiHqService,
  type TranscriptionService,
} from "../../../shared/transcription-services.js";

export interface TranscriptionConfig {
  /**
   * Realtime / batch service used by the live transcription path and the
   * existing batch `transcribeAudio` call. Streaming-capable values:
   * `voxtral`, `deepgram`, `openai-realtime`. The non-streaming `whisper`
   * falls back to voxtral on the realtime path. The `openai-realtime`
   * service (OpenAI gpt-realtime-whisper) is realtime-only — batch calls
   * fall back to classic whisper.
   */
  service: TranscriptionService;
  /**
   * Service used by the HQ pass every voice message gets. Independent from
   * `service` so a box can stream with one provider and run HQ with another.
   * Defaults to `gpt-transcribe` when not stored.
   */
  hqService: HqTranscriptionService;
}

const storedTranscriptionConfigSchema = z.object({
  service: z.enum(TRANSCRIPTION_SERVICES).optional(),
  hqService: z.preprocess(currentHqServiceName, z.enum(HQ_TRANSCRIPTION_SERVICES).optional()),
});
type StoredTranscriptionConfig = z.infer<typeof storedTranscriptionConfigSchema>;

export async function loadTranscriptionConfig(boxRoot?: string): Promise<TranscriptionConfig> {
  const defaults: TranscriptionConfig = { service: "voxtral", hqService: "gpt-transcribe" };
  if (!boxRoot) return defaults;
  const configPath = path.join(boxRoot, "_config/transcription.json");
  let content: string;
  try {
    content = await fs.readFile(configPath, "utf-8");
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return defaults;
    // Permissions / I/O failures are not the same as "no config" — surface
    // them rather than silently returning defaults.
    throw e;
  }
  // JSON parse / schema errors are real bugs (corrupted config); let them bubble.
  const stored = storedTranscriptionConfigSchema.parse(JSON.parse(content));
  return {
    service: stored.service ?? defaults.service,
    hqService: stored.hqService ?? defaults.hqService,
  };
}

/**
 * Persist a partial config update, merging with whatever's on disk.
 */
export async function updateTranscriptionConfig(
  boxRoot: string,
  updates: Partial<StoredTranscriptionConfig>,
): Promise<TranscriptionConfig> {
  const configPath = path.join(boxRoot, "_config/transcription.json");
  // Serialize the read-merge-write so concurrent setService/setHqService
  // updates can't both read the old config and drop one's change.
  return withCardLock(configPath, async () => {
    let current: StoredTranscriptionConfig = {};
    let content: string | null = null;
    try {
      content = await fs.readFile(configPath, "utf-8");
    } catch (e) {
      if (errnoCode(e) !== "ENOENT") throw e;
      // No file yet — start fresh.
    }
    if (content !== null) {
      // Parse / schema errors are a real bug — let them bubble rather than
      // silently overwriting a corrupted config.
      current = storedTranscriptionConfigSchema.parse(JSON.parse(content));
    }
    const merged: StoredTranscriptionConfig = { ...current, ...updates };
    await fs.mkdir(path.dirname(configPath), { recursive: true });
    await fs.writeFile(configPath, JSON.stringify(merged, null, 2) + "\n");
    return loadTranscriptionConfig(boxRoot);
  });
}

/**
 * Transcribe audio using the configured service (Whisper or Voxtral).
 *
 * @param params - Parameters object
 * @returns Transcription result
 * @throws TranscriptionError on failure
 */
export async function transcribeAudio(
  params: TranscribeAudioParams
): Promise<TranscriptionResult | DetailedTranscriptionResult> {
  const config = await loadTranscriptionConfig(params.boxRoot);
  if (config.service === "fake") {
    return transcribeAudioFake(params);
  }
  if (config.service === "voxtral") {
    return transcribeAudioVoxtral(params);
  }
  if (config.service === "deepgram") {
    return transcribeAudioDeepgram(params);
  }
  // openai-realtime is streaming-only; fall back to classic whisper for
  // file-based batch transcription.
  return transcribeAudioWhisper(params);
}

/**
 * The HQ transcription pass. Uses the `hqService` config field (any
 * non-deepgram service — deepgram is realtime-only), unless the caller picks a
 * service explicitly (`bbx chat retranscribe --service ...`). A caller that
 * asks for word timings without picking gets a service that returns them.
 * Same shape as `transcribeAudio` so callers can use either interchangeably.
 */
export async function transcribeAudioHq(
  params: TranscribeAudioParams,
  overrides?: { service?: HqTranscriptionService | undefined }
): Promise<TranscriptionResult | DetailedTranscriptionResult> {
  const service = overrides?.service ?? (await defaultHqService(params));
  const result = await dispatchHqTranscription(params, service);
  // Stamp the resolved name on the result — the one place that knows it,
  // since callers only ever pass in the unresolved `overrides?.service`.
  return { ...result, service };
}

export async function defaultHqService({ boxRoot, options }: Pick<TranscribeAudioParams, "boxRoot" | "options">): Promise<HqTranscriptionService> {
  const { hqService } = await loadTranscriptionConfig(boxRoot);
  return options?.wordTimestamps === true ? wordTimedHqService(hqService) : hqService;
}

/**
 * Which HQ services can fall back to OpenRouter, and how each is reached.
 *
 * `whisper` and `gpt-transcribe` can: `openai/whisper-1` through OpenRouter
 * returns the same text, duration, language, and word timings as the direct
 * call, and `openai/gpt-transcribe` the same text and duration. `gpt-diarized`
 * is direct only: a box with an OpenRouter key has the faster `mai-diarized`.
 * **Voxtral cannot** — measured
 * against the live API on 2026-09-06, `mistralai/voxtral-mini-transcribe`
 * refuses `verbose_json` and cannot diarize at all through OpenRouter
 * (`transcription/openrouter.ts` records the evidence). A box on voxtral HQ
 * with no Mistral key therefore gets the direct arm's "not configured" error,
 * which is the honest answer.
 *
 * **Gemini cannot either**: `gemini-transcribe-1` is called directly with the
 * box's `gemini` key, and a box without one gets `missing_gemini_key`.
 *
 * Only the HQ pass gets the fallback at all. `transcribeAudio` can carry a
 * context-biasing prompt that OpenRouter's transcription request cannot
 * express, so it stays on the direct arms.
 */
export function hqRoutesThroughOpenRouter(
  service: HqTranscriptionService,
): service is OpenRouterHqService {
  return service !== "gpt-diarized" && service !== "voxtral" && service !== "voxtral-diarized" && service !== "gemini";
}

async function dispatchHqTranscription(
  params: TranscribeAudioParams,
  service: HqTranscriptionService,
): Promise<TranscriptionResult | DetailedTranscriptionResult> {
  if (service === "voxtral") {
    return transcribeAudioVoxtral(params);
  }
  if (service === "voxtral-diarized") {
    return transcribeAudioVoxtral(params, { diarization: true });
  }
  if (service === "gemini") {
    const key = await getGeminiApiKey(params.boxRoot, { purpose: "transcription", observe: true });
    if (key === null) throw new MissingGeminiKeyError();
    return transcribeAudioGemini(key, params);
  }
  if (isMaiHqService(service)) {
    // No fallback to weigh: MAI has no direct arm at all, so this is the one
    // HQ service that simply requires an OpenRouter key.
    const key = await getOpenRouterKey(params.boxRoot, { purpose: "transcription", observe: true });
    if (key === null) throw new MissingOpenRouterKeyError({ service });
    return transcribeAudioOpenRouter(key, { ...params, variant: service });
  }
  if (service === "gpt-diarized") return transcribeAudioWhisper(params, { variant: service });
  // The direct key is resolved here only to pick the route; the direct arm
  // resolves it again for itself, which keeps its own error and legacy
  // handling where it already lives.
  const route = await routeVia({
    boxRoot: params.boxRoot,
    purpose: "transcription",
    directKey: await getOpenAiThinkingKey(params.boxRoot, { observe: false }),
  });
  return route?.via === "openrouter"
    ? transcribeAudioOpenRouter(route.apiKey, { ...params, variant: service })
    : transcribeAudioWhisper(params, { variant: service });
}
