/**
 * bbx chat — audio subcommands.
 *
 * - `bbx chat get-last-audio` fetches the original recording of the voice
 *   message addressed by `--message <id>` from the connected browser tab and
 *   writes it to a temp file (the browser caches recent segments' WAVs; the
 *   server relays the request over the event bus — see
 *   chat-last-audio-routes.ts).
 * - `bbx chat ask-about-audio "<question>"` goes one step further: fetch the
 *   recording (or take `--file`) and put the question to an audio-capable
 *   model (Claude cannot listen to audio; Gemini can — see
 *   core/audio-question.ts), printing its answer.
 * - `bbx chat retranscribe` re-runs the recording through the HQ
 *   transcription pass — for a message that kept its live transcript, or, with
 *   `--diarize`, to learn who said what.
 *
 * Registered on the `bbx chat` command in chat.ts.
 */

import * as fs from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { Command } from "commander";
import { askAudioQuestion } from "../../../core/audio-question.js";
import { getGeminiApiKey } from "../../../core/gemini-key.js";
import { routeVia } from "../../../core/openrouter.js";
import {
  defaultHqService,
  loadTranscriptionConfig,
  HQ_TRANSCRIPTION_SERVICES,
  type HqTranscriptionService,
} from "../../../core/transcription/dispatch/core.js";
import { serviceCapabilities } from "../../../core/model-capabilities.js";
import { pickDiarizingService } from "../../../core/transcription/diarizing-service.js";
import { transcribeWholeRecording } from "../../../core/voice-recording/whole-recording.js";
import { resolveChatSessionId } from "../../../core/chat/session/id-file.js";
import { diarizedVariant, isDiarizedHqService } from "../../../shared/transcription-services.js";
import { findBoxRoot } from "../../../lib/paths/core.js";
import {
  audioExtension,
  audioMimeType,
  fetchLastAudio,
  requireMessageId,
} from "./audio-fetch.js";
import {
  buildConsultedReport,
  buildRetranscriptionReport,
  postAudioReviewReport,
  retranscriptionFooter,
} from "./audio-report.js";

export { audioMimeType, missingMessageIdError } from "./audio-fetch.js";

const HQ_SERVICE_SET = new Set<string>(HQ_TRANSCRIPTION_SERVICES);
/** Type guard for the `--service` option against the known HQ services. */
function isHqTranscriptionService(value: string): value is HqTranscriptionService {
  return HQ_SERVICE_SET.has(value);
}

interface GetLastAudioOptions {
  out?: string;
  timeout?: string;
  message?: string;
}

export const getLastAudioCommand = new Command("get-last-audio")
  .description("Fetch the recording of a specific voice message (--message <id>, required) from the connected chat tab")
  .option("--out <path>", "Write the audio to this path (default: a fresh temp file)")
  .option("--message <id>", "The message-id (read off message-id=\"…\" on the <speech> wrapper of the message you mean) to fetch the recording for")
  .option("--timeout <seconds>", "How long to wait for a browser tab to answer (default 10)")
  .action(async (options: GetLastAudioOptions) => {
    const label = "bbx chat get-last-audio";
    const messageId = requireMessageId(label, options.message);
    const fetched = await fetchLastAudio({
      commandLabel: label,
      timeoutSeconds: options.timeout !== undefined ? Number(options.timeout) : 10,
      messageId,
    });

    let outPath: string;
    if (options.out !== undefined) {
      outPath = path.resolve(options.out);
    } else {
      const dir = await fs.mkdtemp(path.join(os.tmpdir(), "bbx-last-audio-"));
      outPath = path.join(dir, `last-message.${audioExtension(fetched.contentType)}`);
    }
    await fs.writeFile(outPath, fetched.audio);

    // Path first so callers can take line 1; metadata lines identify which
    // message the recording belongs to.
    console.log(outPath);
    if (fetched.recordedAt !== null) console.log(`recorded-at: ${fetched.recordedAt}`);
    if (fetched.text !== null) console.log(`text: ${fetched.text}`);
  });

interface AskAboutAudioOptions {
  file?: string;
  timeout?: string;
  context?: string;
  transcript?: string;
  message?: string;
}

export const askAboutAudioCommand = new Command("ask-about-audio")
  .description("Ask an audio-capable model a question about a specific voice message (--message <id>, required unless --file is given)")
  .argument("<question>", "Question to answer about the audio (e.g. pronunciation critique, what's said, background sounds)")
  .option("--file <path>", "Ask about this audio file instead of fetching a voice message")
  .option("--message <id>", "The message-id (read off message-id=\"…\" on the <speech> wrapper of the message you mean) to fetch the recording for — required unless --file is given")
  .option("--context <text>", "Conversational context for the model — what the recording is in response to, what the user is working on")
  .option("--transcript <text>", "Known transcription of the recording, for the model to verify against the audio (defaults to the system's own transcript when fetching the last voice message)")
  .option("--timeout <seconds>", "How long to wait for a browser tab to answer (default 10)")
  .action(async (question: string, options: AskAboutAudioOptions) => {
    const label = "bbx chat ask-about-audio";
    if (!question.trim()) {
      console.error(`${label}: question is empty`);
      process.exit(1);
    }
    // Fail before bothering the browser when the model isn't reachable anyway.
    const questionBoxRoot = await findBoxRoot(process.cwd());
    const route = await routeVia({
      boxRoot: questionBoxRoot ?? undefined,
      purpose: "gemini-audio-question",
      directKey: () => getGeminiApiKey(questionBoxRoot ?? undefined, {
        purpose: "gemini-audio-question",
        observe: true,
      }),
      observe: true,
    });
    if (route === null) {
      console.error(
        `${label}: no key reaches the audio model. Ask the boxholder to grant the "openrouter" or "gemini" secret to this box`,
      );
      process.exit(1);
    }

    let audio: Buffer;
    let mimeType: string;
    let recordedAt: string | null = null;
    let transcript: string | null = options.transcript ?? null;
    // Only set when the audio came from a targeted fetch (not --file) — the
    // consulted report needs both to address the message.
    let fetchedSessionId: string | null = null;
    let fetchedMessageId: string | null = null;
    if (options.file !== undefined) {
      const filePath = path.resolve(options.file);
      const mime = audioMimeType(filePath);
      if (mime === null) {
        console.error(`${label}: unrecognized audio extension on ${filePath}`);
        process.exit(1);
      }
      mimeType = mime;
      try {
        audio = await fs.readFile(filePath);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error(`${label}: cannot read ${filePath}: ${msg}`);
        process.exit(1);
      }
    } else {
      const messageId = requireMessageId(label, options.message);
      const fetched = await fetchLastAudio({
        commandLabel: label,
        timeoutSeconds: options.timeout !== undefined ? Number(options.timeout) : 10,
        messageId,
      });
      audio = fetched.audio;
      mimeType = fetched.contentType || "audio/wav";
      recordedAt = fetched.recordedAt;
      // The system's own transcript rides along automatically so the model
      // can flag transcription flaws; an explicit --transcript wins.
      transcript = transcript ?? fetched.text;
      // A recording made before its new chat had an id names no session.
      fetchedSessionId = fetched.sessionId ?? (await resolveChatSessionId({ waitMs: 0 }));
      fetchedMessageId = fetched.messageId;
    }

    try {
      const { answer, model } = await askAudioQuestion(route, {
        audio,
        mimeType,
        question,
        context: options.context,
        transcript: transcript ?? undefined,
      });
      console.log(answer.trim());
      // Footer identifies which recording was analyzed and by what.
      console.log("--");
      if (recordedAt !== null) console.log(`recorded-at: ${recordedAt}`);
      if (transcript !== null) console.log(`transcript: ${transcript}`);
      console.log(`model: ${model}`);

      // Best-effort trace that the recording was consulted — skips silently
      // for --file runs or old tabs that never echoed an id.
      const report = buildConsultedReport({ sessionId: fetchedSessionId, messageId: fetchedMessageId, question });
      if (report !== null) await postAudioReviewReport(report);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(`${label}: audio model request failed: ${msg}`);
      process.exit(1);
    }
  });

interface RetranscribeOptions {
  service?: string;
  file?: string;
  timeout?: string;
  diarize?: boolean;
  timestamps?: boolean;
  message?: string;
}

/** The speaker-labeling service `--diarize` means here; prints why and exits when there is none. */
async function resolveDiarizingService(opts: {
  label: string;
  boxRoot: string | null;
  requested: HqTranscriptionService | undefined;
}): Promise<HqTranscriptionService> {
  const { label, boxRoot, requested } = opts;
  if (requested !== undefined) {
    const variant = diarizedVariant(requested);
    if (variant !== null) return variant;
    console.error(`${label}: --service ${requested} cannot label speakers; leave --service out to let the box choose`);
    process.exit(1);
  }
  if (boxRoot === null) {
    console.error(`${label}: --diarize needs a box to find a key in; run it inside one`);
    process.exit(1);
  }
  const { hqService } = await loadTranscriptionConfig(boxRoot);
  const service = pickDiarizingService(hqService, (await serviceCapabilities(boxRoot)).hq);
  if (service !== null) return service;
  console.error(
    `${label}: no key on this box reaches a service that labels speakers. `
      + 'Ask the boxholder to grant the "openrouter", "mistral" or "openai-thinking" secret to this box',
  );
  process.exit(1);
}

export const retranscribeCommand = new Command("retranscribe")
  .description("Re-run a specific voice message (--message <id>, required unless --file is given) through high-quality transcription")
  .option("--service <name>", `HQ service to use: ${HQ_TRANSCRIPTION_SERVICES.join(", ")} (default: the box's hqService config)`)
  .option("--diarize", "Label who is speaking, with whichever service this box has a key for")
  .option("--file <path>", "Transcribe this audio file instead of fetching a voice message")
  .option("--message <id>", "The message-id (read off message-id=\"…\" on the <speech> wrapper of the message you mean) to fetch the recording for — required unless --file is given")
  .option("--timeout <seconds>", "How long to wait for a browser tab to answer (default 10)")
  .option("--timestamps", "Request word-level timing and write it to a `<audio>.words.json` sidecar (uses Whisper when the box's service returns none)")
  .action(async (options: RetranscribeOptions) => {
    const label = "bbx chat retranscribe";
    let service: HqTranscriptionService | undefined;
    if (options.service !== undefined) {
      if (!isHqTranscriptionService(options.service)) {
        console.error(`${label}: unknown --service ${options.service} (expected one of: ${HQ_TRANSCRIPTION_SERVICES.join(", ")})`);
        process.exit(1);
      }
      service = options.service;
    }
    // No service's answer carries both: word timing would replace the labels.
    if (options.timestamps === true && (options.diarize === true || (service !== undefined && isDiarizedHqService(service)))) {
      console.error(`${label}: --timestamps cannot be combined with speaker labels; run it once for each`);
      process.exit(1);
    }
    const boxRoot = await findBoxRoot(process.cwd());
    if (options.diarize === true) service = await resolveDiarizingService({ label, boxRoot, requested: service });

    let audio: Buffer;
    let filename: string;
    // Where the audio lives on disk; the word-timestamp sidecar is written
    // alongside it. For a fetched last-message there's no source file, so we
    // anchor the sidecar in the cwd under the synthesized filename.
    let audioPath: string;
    let recordedAt: string | null = null;
    let realtimeTranscript: string | null = null;
    // Only set when the audio came from a targeted fetch (not --file) — the
    // retranscription report needs both to address the message.
    let fetchedSessionId: string | null = null;
    let fetchedMessageId: string | null = null;
    if (options.file !== undefined) {
      const filePath = path.resolve(options.file);
      try {
        audio = await fs.readFile(filePath);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        console.error(`${label}: cannot read ${filePath}: ${msg}`);
        process.exit(1);
      }
      filename = path.basename(filePath);
      audioPath = filePath;
    } else {
      const messageId = requireMessageId(label, options.message);
      const fetched = await fetchLastAudio({
        commandLabel: label,
        timeoutSeconds: options.timeout !== undefined ? Number(options.timeout) : 10,
        messageId,
      });
      audio = fetched.audio;
      filename = `last-message.${audioExtension(fetched.contentType)}`;
      audioPath = path.resolve(filename);
      recordedAt = fetched.recordedAt;
      realtimeTranscript = fetched.text;
      // A recording made before its new chat had an id names no session.
      fetchedSessionId = fetched.sessionId ?? (await resolveChatSessionId({ waitMs: 0 }));
      fetchedMessageId = fetched.messageId;
    }

    try {
      const wordTimestamps = options.timestamps === true;
      const box = boxRoot === null ? {} : { boxRoot };
      const result = await transcribeWholeRecording({
        audio,
        filename,
        service: service ?? (await defaultHqService({ ...box, options: { wordTimestamps } })),
        boxRoot: boxRoot ?? undefined,
        sessionId: fetchedSessionId,
        wordTimestamps,
      });
      console.log(result.text);

      // When asked, write word-level timing to a sidecar next to the audio
      // rather than inlining it into the transcript body.
      let sidecarPath: string | null = null;
      if (options.timestamps === true) {
        if (result.words !== null) {
          sidecarPath = `${audioPath}.words.json`;
          await fs.writeFile(sidecarPath, JSON.stringify(result.words, null, 2) + "\n");
        } else {
          console.error(`${label}: --timestamps requested but service ${result.service} returned no word timing`);
        }
      }

      // Footer: what produced this, and the realtime transcript it replaces
      // so the caller can see what the live pass got wrong.
      for (const line of retranscriptionFooter({
        service: result.service,
        language: result.language,
        diarized: result.diarized,
        sidecarPath,
        recordedAt,
        realtimeTranscript,
        newText: result.text,
      })) console.log(line);

      // Best-effort report of the correction — skips silently for --file
      // runs, old tabs that never echoed an id, and garbled text. `newText` is the exact
      // string just printed (post relabel/diarization processing).
      const report = buildRetranscriptionReport({
        sessionId: fetchedSessionId,
        messageId: fetchedMessageId,
        newText: result.text,
        service: result.service,
        diarized: result.diarized,
        recordedAt,
        realtimeTranscript,
      });
      if (report !== null) await postAudioReviewReport(report);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      console.error(`${label}: transcription failed: ${msg}`);
      process.exit(1);
    }
  });
