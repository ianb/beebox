/**
 * The transcription-service vocabulary — the closed sets of service names a
 * box may configure, and the one place they are written down.
 *
 * Extracted to `shared/` (from `core/transcription/index.ts`) after the same
 * lists had drifted into three hand-maintained copies: the engine's, the tRPC
 * router's input schema, and the frontend picker's union. Adding `mai` to the
 * engine left the other two silently disagreeing, which is exactly the failure
 * the closed set is supposed to prevent — the router would have rejected a
 * value the engine accepts. Same reasoning, and the same shape, as
 * `shared/voice-models.ts`.
 *
 * Only the vocabulary lives here — no engine imports — so the frontend picker
 * can use the runtime arrays without pulling the dispatcher into the bundle.
 * The dispatch itself stays in `core/transcription/index.ts`.
 */

import { invariant } from "./invariant.js";

/**
 * The realtime / batch service, used by live dictation and `transcribeAudio`.
 * Streaming-capable values are `voxtral`, `deepgram`, and `openai-realtime`;
 * the non-streaming `whisper` falls back to voxtral on the realtime path, and
 * `openai-realtime` falls back to classic whisper for batch calls.
 */
export const TRANSCRIPTION_SERVICES = ["whisper", "voxtral", "deepgram", "openai-realtime", "fake"] as const;
export type TranscriptionService = (typeof TRANSCRIPTION_SERVICES)[number];

/**
 * One limit on how much audio a single HQ request may carry, on one route
 * (`plan:transcription-length-limits`). A limit is either a duration or an
 * upload size, whichever the provider or the measurement actually states;
 * the HQ job converts each to seconds of 16 kHz mono WAV and cuts pieces at
 * the smallest (`core/voice-recording/hq-job/pieces.ts`, `hqPieceSeconds`).
 * `source` is where the figure comes from: a doc URL or a dated measurement.
 */
export type HqLengthLimit =
  | { kind: "seconds"; maxSeconds: number; route: string; source: string }
  | { kind: "file-bytes"; maxFileBytes: number; route: string; source: string };

const OPENROUTER_JSON_BODY: HqLengthLimit = {
  kind: "seconds",
  maxSeconds: 300,
  route: "OpenRouter, base64 WAV in a JSON body",
  source:
    "Measured 2026-09-10 with mai-diarized on MAI-Transcribe 2 (plan:resilient-voice-recording, incident): 600 s of WAV "
    + "(25.6 MB JSON) rejected with 400, ~6 min (~15 MB JSON) accepted. 300 s (12.8 MB JSON) became the policy. "
    + "Historical for MAI, which now sends Opus (MAI_OPENROUTER_OPUS); kept for the Whisper family, whose OpenRouter "
    + "route was not remeasured. https://openrouter.ai/docs/guides/overview/multimodal/stt (read 2026-12-06): "
    + "\"Multipart uploads are limited to 25 MB\"; base64 JSON past that is rejected except on OpenAI and Groq, which "
    + "accept larger bodies; \"upstream providers time out after 60 seconds per request\".",
};

const OPENAI_DIRECT_UPLOAD: HqLengthLimit = {
  kind: "file-bytes",
  maxFileBytes: 25_000_000,
  route: "OpenAI direct, multipart",
  source: "https://developers.openai.com/api/docs/guides/speech-to-text — \"File uploads are currently limited to 25 MB\".",
};

const MAI_OPENROUTER_OPUS: HqLengthLimit = {
  kind: "seconds",
  maxSeconds: 1_800,
  route: "OpenRouter, MAI-Transcribe 2.5, Ogg Opus 24 kbit/s in a JSON body",
  source:
    "Measured 2026-12-06 with microsoft/mai-transcribe-2.5 on synthetic three-voice speech (plan:mai-compressed-pieces). "
    + "WAV in JSON: 50.9 MB (1194 s) accepted, 76.5 MB (1794 s) dropped by the server after upload; the 2026-09-10 "
    + "rejection at 25.6 MB no longer reproduces. Multipart: 28.8 MB rejected with 400 at the documented 25 MB cap. "
    + "Opus 24 kbit/s: 30 min is 6.7 MB of JSON and answered in 8-34 s; 60 min in 20-29 s; one 45 min request "
    + "took 60 s; 90 min answered once in 68 s and once returned a 524 timeout after 162 s. Diarization worked on 60 and 90 min. Word error rate and "
    + "speaker labels on Opus 12-32 kbit/s differed from WAV only slightly on the same clips. Speaker accuracy per "
    + "5-minute window was alike for 5- to 30-minute pieces and lower for 60. Size no longer binds with Opus; "
    + "processing time varies widely past 30 min, so 1800 s is the policy.",
};

const MISTRAL_DURATION: HqLengthLimit = {
  kind: "seconds",
  maxSeconds: 3_600,
  route: "Mistral direct",
  source:
    "https://docs.mistral.ai/resources/known-limitations — \"Maximum audio duration: 60 minutes\" (no model named; "
    + "the legacy Voxtral Mini Transcribe 2 page says 3 hours). Measured 2026-11-18 with voxtral-mini-latest: "
    + "60 min succeeds diarized, word-timed, and plain; 75 and 90 min succeed diarized; 30, 60, and 90 min "
    + "also saw intermittent 429 backend_out_of_capacity that cleared on a later try; 175 min refused 4 of 4 "
    + "(plan:transcription-length-limits). 3600 s is the planning cap.",
};

const MISTRAL_UPLOAD: HqLengthLimit = {
  kind: "file-bytes",
  maxFileBytes: 500_000_000,
  route: "Mistral direct",
  source: "https://docs.mistral.ai/resources/known-limitations — \"Maximum file size: 500 MB\".",
};

const GEMINI_DIRECT_OPUS: HqLengthLimit = {
  kind: "seconds",
  maxSeconds: 1_800,
  route: "Gemini API direct (Interactions endpoint), Ogg Opus 24 kbit/s inline in a JSON body",
  source:
    "https://aistudio.google.com/docs/audio (read 2026-12-12): \"Maximum request size is 20 MB total\"; "
    + "https://aistudio.google.com/docs/models/gemini-transcribe-1: up to 8 hours per request with word timestamps. "
    + "Measured 2026-12-12 with gemini-transcribe-1 on synthetic speech (plan:gemini-transcribe-hq): WAV bodies of "
    + "17.9-80.5 MB JSON (7-31 min) all answered 200, so the 20 MB figure was not enforced; Opus 30 min (7.4 MB JSON) "
    + "answered in 17.6 s and 60 min (14.8 MB) in 34.6 s, both word-timed to the end. 1800 s keeps a piece well under "
    + "the documented 20 MB and matches MAI's policy.",
};

const OPENAI_DIARIZED_TIME: HqLengthLimit = {
  kind: "seconds",
  maxSeconds: 300,
  route: "OpenAI direct, gpt-4o-transcribe-diarize",
  source:
    "Measured 2026-12-23 on synthetic two-voice speech: the answer takes about half the audio's length "
    + "(20 s in 8 s, 60 s in 35 s, 120 s in 66 s), so time binds long before the 25 MB upload does.",
};

/**
 * The HQ pass every voice message gets — non-streaming services only.
 *
 * - `gpt-transcribe`: OpenAI's `gpt-transcribe`. The default. Text, language
 *   and duration; no word timings.
 * - `gpt-diarized`: OpenAI's `gpt-4o-transcribe-diarize`, direct only, in the
 *   same speaker-prefixed shape as `voxtral-diarized`. Too slow for every
 *   message (see its limit), so the picker leaves it out; `bbx chat
 *   retranscribe --diarize` reaches it.
 * - `whisper`: OpenAI's classic `whisper-1`, kept for word timings, which no
 *   newer OpenAI model returns (`wordTimedHqService`).
 * - `voxtral`: Mistral's Voxtral non-streaming model.
 * - `voxtral-diarized`: Voxtral with diarization on — output is
 *   speaker-prefixed lines ("Speaker 0: …\nSpeaker 1: …").
 * - `mai`: Microsoft's MAI-Transcribe 2.5, over OpenRouter only.
 * - `mai-diarized`: the same model with speaker labels, in the same
 *   speaker-prefixed shape `voxtral-diarized` produces.
 * - `gemini`: Google's Gemini Transcribe 1 (`gemini-transcribe-1`), direct
 *   with the box's `gemini` key, verbatim, word timings when asked. Not the
 *   TTS backend of the same name (`shared/tts-backends.ts`).
 *
 * `lengthLimits` lists the limits on every route the service can take. The
 * OpenAI models go direct or through OpenRouter, chosen per call by which
 * key the box holds, so both routes' limits apply and the smaller binds.
 */
const HQ_SERVICE_DEFINITIONS = [
  { id: "gpt-transcribe", lengthLimits: [OPENAI_DIRECT_UPLOAD, OPENROUTER_JSON_BODY] },
  { id: "gpt-diarized", lengthLimits: [OPENAI_DIARIZED_TIME, OPENAI_DIRECT_UPLOAD] },
  { id: "whisper", lengthLimits: [OPENAI_DIRECT_UPLOAD, OPENROUTER_JSON_BODY] },
  { id: "voxtral", lengthLimits: [MISTRAL_DURATION, MISTRAL_UPLOAD] },
  { id: "voxtral-diarized", lengthLimits: [MISTRAL_DURATION, MISTRAL_UPLOAD] },
  { id: "mai", lengthLimits: [MAI_OPENROUTER_OPUS] },
  { id: "mai-diarized", lengthLimits: [MAI_OPENROUTER_OPUS] },
  { id: "gemini", lengthLimits: [GEMINI_DIRECT_OPUS] },
] as const satisfies readonly { id: string; lengthLimits: readonly [HqLengthLimit, ...HqLengthLimit[]] }[];

export type HqTranscriptionService = (typeof HQ_SERVICE_DEFINITIONS)[number]["id"];
export const HQ_TRANSCRIPTION_SERVICES = HQ_SERVICE_DEFINITIONS.map((definition) => definition.id);

/** The length limits for one HQ service. */
export function hqLengthLimits(service: HqTranscriptionService): readonly HqLengthLimit[] {
  const definition = HQ_SERVICE_DEFINITIONS.find((d) => d.id === service);
  invariant(definition !== undefined, `no definition for HQ service ${service}`);
  return definition.lengthLimits;
}

/**
 * The HQ services served by Microsoft's MAI-Transcribe-2, which the box can
 * reach ONLY through OpenRouter — it holds no Azure credential and the model is
 * served nowhere else we call.
 */
export type MaiHqService = "mai" | "mai-diarized";

export function isMaiHqService(service: HqTranscriptionService): service is MaiHqService {
  return service === "mai" || service === "mai-diarized";
}

/**
 * The HQ services that label speakers. A native client keeps the HQ pass on
 * the box for these instead of transcribing on the device, because Apple's
 * on-device model cannot separate speakers (mobile contract §4.4a).
 */
export function isDiarizedHqService(service: HqTranscriptionService): boolean {
  return diarizedVariant(service) === service;
}

/** The service that labels speakers with the same provider's model, or null when it has none. */
export function diarizedVariant(service: HqTranscriptionService): HqTranscriptionService | null {
  switch (service) {
    case "gpt-transcribe":
    case "gpt-diarized":
      return "gpt-diarized";
    case "voxtral":
    case "voxtral-diarized":
      return "voxtral-diarized";
    case "mai":
    case "mai-diarized":
      return "mai-diarized";
    case "whisper":
    case "gemini":
      return null;
  }
}

/**
 * The service to use when the caller needs word timings: the given one, or
 * `whisper` (same keys) for the OpenAI models that return none.
 */
export function wordTimedHqService(service: HqTranscriptionService): HqTranscriptionService {
  return service === "gpt-transcribe" || service === "gpt-diarized" ? "whisper" : service;
}

/**
 * Names a box's config or a staged recording may still hold for the OpenAI
 * models `gpt-transcribe` replaced on 2026-12-23. Delete once no box's
 * `_config/transcription.json` has one.
 */
export function currentHqServiceName(stored: unknown): unknown {
  return stored === "whisper-llm" || stored === "whisper-llm-mini" ? "gpt-transcribe" : stored;
}
