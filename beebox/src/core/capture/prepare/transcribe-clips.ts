/**
 * Transcription step of the capture preparation worker.
 *
 * For each audio card in the capture's attach scope without a `transcript`, run
 * the configured transcription service with word timestamps, write the
 * transcript + duration back onto the card, and drop a
 * `<basename>.timing.json` sidecar in the clip's attach scope (the timeline
 * assembler reads it). Per-clip failures are collected, never aborting the
 * batch (pattern from the retired `bbx transcribe-captures`); the worker decides
 * what to do when every clip fails.
 *
 * Idempotent: a clip that already has a transcript is skipped, so a re-run
 * after a crash resumes without re-billing the service.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { readAssetContent } from "../../../lib/asset-content.js";
import { describeAbsentContent } from "../../../lib/annex-pointer.js";
import { renderFrontmatterBlock } from "../../../exports/cards.js";
import { cardFields, parseCardText, serializeCardText } from "../../card-io.js";
import { createCardSchemaMap } from "../../../schemas.js";
import { type AudioFields, AudioSchema } from "../../../schemas/audio.js";
import { transcribeAudio } from "../../transcription/dispatch/core.js";
import { transcriptionErrorFields } from "../../preactions/transcribe.js";
import { getBoxTimeISO } from "../../../lib/time.js";
import { attachDirFor, resolveAttachRef } from "../../../shared/attach-path.js";

async function loadAudioCard(cardPath: string): Promise<AudioFields> {
  const content = await fs.readFile(cardPath, "utf-8");
  const parsed = parseCardText(content, { source: cardPath, schemas: await createCardSchemaMap() });
  return cardFields(parsed, AudioSchema);
}

async function saveAudioCard(cardPath: string, fields: AudioFields): Promise<void> {
  const parsed = parseCardText(renderFrontmatterBlock(fields), {
    source: cardPath,
    schemas: await createCardSchemaMap(),
  });
  await fs.writeFile(cardPath, serializeCardText({ schema: parsed.schema, fields: parsed.fields }));
}

export interface TranscribeClipsResult {
  /** Number of audio cards in the capture. */
  total: number;
  /** Clips now transcribed (this run plus any already done). */
  transcribed: number;
  /** Per-clip failures this run (message per clip). */
  errors: string[];
  /** Summed duration (seconds) across transcribed clips. */
  durationSeconds: number;
  /** Transcript of the first clip (for the capture summary), if transcribed. */
  firstTranscript: string | undefined;
}

/**
 * Transcribe every untranscribed audio clip in the capture's attach scope.
 */
export async function transcribeCaptureClips(opts: {
  boxRoot: string;
  captureAttachDir: string;
}): Promise<TranscribeClipsResult> {
  const { boxRoot, captureAttachDir } = opts;
  const entries = await fs.readdir(captureAttachDir);
  const audioCards = entries.filter((f) => f.endsWith(".audio.card")).toSorted();

  const errors: string[] = [];
  let transcribed = 0;
  let durationSeconds = 0;
  let firstTranscript: string | undefined;

  for (const cardFile of audioCards) {
    const cardPath = path.join(captureAttachDir, cardFile);
    let fields: AudioFields;
    try {
      fields = await loadAudioCard(cardPath);
    } catch (e) {
      errors.push(`${cardFile}: ${e instanceof Error ? e.message : String(e)}`);
      continue;
    }

    const durationOf = (f: AudioFields): number => parseDurationSeconds(f.filename.duration);
    if (fields.transcript !== undefined) {
      transcribed += 1;
      durationSeconds += durationOf(fields);
      // Summary comes from the first clip that has text, not clip 0 — clip 0
      // may have failed, or may hold no speech.
      if (firstTranscript === undefined && fields.transcript.trim() !== "") firstTranscript = fields.transcript;
      continue;
    }

    const audioPath = resolveAttachRef(cardPath, fields.filename.ref);
    if (audioPath === null) {
      errors.push(`${cardFile}: ref does not use attach/ prefix: ${fields.filename.ref}`);
      continue;
    }

    try {
      const audio = await readAssetContent(audioPath);
      if (!audio.ok) {
        // 101 bytes of pointer text is not audio. Without this the clip goes
        // to the transcription service and comes back as garbage or an opaque
        // API error, with nothing pointing at the real cause.
        const absent = describeAbsentContent(audio.error.pointer, path.basename(audioPath));
        errors.push(`${cardFile}: ${absent}`);
        await recordClipFailure({ cardPath, fields, error: absent, boxRoot });
        continue;
      }
      const audioBuffer = Buffer.from(audio.value);
      const result = await transcribeAudio({
        audioBuffer,
        filename: path.basename(audioPath),
        options: { wordTimestamps: true },
        boxRoot,
      });
      // `wordTimestamps: true` is requested above, but not every service
      // honors it (e.g. whisper-llm variants never return word timing) — the
      // return type reflects that reality with `words` genuinely optional
      // rather than asserting it away.
      const words = "words" in result ? result.words : undefined;

      fields.transcript = result.text;
      fields.filename.duration = `${String(Math.round(result.duration))}s`;
      delete fields["transcription-error"];
      await saveAudioCard(cardPath, fields);
      if (firstTranscript === undefined && result.text.trim() !== "") firstTranscript = result.text;

      const audioBasename = cardFile.replace(/\.audio\.card$/, "");
      const audioCardAttachDir = attachDirFor(cardPath);
      await fs.mkdir(audioCardAttachDir, { recursive: true });
      const timingPath = path.join(audioCardAttachDir, `${audioBasename}.timing.json`);
      const timingData = { words, duration: result.duration, language: result.language };
      await fs.writeFile(timingPath, JSON.stringify(timingData, null, 2) + "\n");

      transcribed += 1;
      durationSeconds += result.duration;
    } catch (e) {
      errors.push(`${cardFile}: ${e instanceof Error ? e.message : String(e)}`);
      await recordClipFailure({ cardPath, fields, error: e, boxRoot });
    }
  }

  return { total: audioCards.length, transcribed, errors, durationSeconds, firstTranscript };
}

/**
 * Record a failed attempt on the clip's own card, so the clip says why it has
 * no transcript. The batch's error list already carries the failure; a card
 * that can't be written is logged, not raised.
 */
async function recordClipFailure(opts: { cardPath: string; fields: AudioFields; error: unknown; boxRoot: string }): Promise<void> {
  const { cardPath, fields, error, boxRoot } = opts;
  try {
    await saveAudioCard(cardPath, { ...fields, "transcription-error": transcriptionErrorFields(error, getBoxTimeISO(boxRoot)) });
  } catch (e) {
    console.warn(`transcribe-clips: could not record the failure on ${cardPath}:`, e);
  }
}

/** Parse an audio card's `filename.duration` ("42s") back to seconds. */
function parseDurationSeconds(duration: string | undefined): number {
  if (duration === undefined) return 0;
  const match = /^(\d+)s$/.exec(duration);
  return match ? Number(match[1]) : 0;
}
