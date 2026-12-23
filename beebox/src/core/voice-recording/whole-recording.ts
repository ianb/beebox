/**
 * Transcribe a finished recording now, for `bbx chat retranscribe`. A staged
 * voice message is one WAV however long it ran, so it goes out in the pieces
 * its service accepts, like the HQ job's. Unlike the job nothing is persisted
 * or retried: the caller is waiting and sees the error.
 */

import { buildWavHeader } from "../../shared/wav.js";
import type { HqTranscriptionService } from "../../shared/transcription-services.js";
import { transcribeAudioHq, type WordTimestamp } from "../transcription/dispatch/core.js";
import { encodePiece, joinPieceTexts } from "./hq-job/piece-files.js";
import { hqPieceSeconds, PCM_BYTES_PER_SECOND, planPieces } from "./hq-job/pieces.js";

export interface WholeRecordingTranscript {
  text: string;
  service: string;
  language: string;
  diarized: boolean;
  /** Null when the service returned no word timing. */
  words: WordTimestamp[] | null;
}

/** The PCM of a WAV our own staging wrote (16 kHz mono), or null for any other file. */
export function stagedWavPcm(audio: Buffer): Buffer | null {
  const header = Buffer.from(buildWavHeader({ sampleRate: 16_000, channels: 1, byteLength: 0 }));
  const pcm = audio.subarray(header.length);
  const expected = Buffer.from(buildWavHeader({ sampleRate: 16_000, channels: 1, byteLength: pcm.length }));
  return pcm.length > 0 && audio.subarray(0, header.length).equals(expected) ? pcm : null;
}

interface Upload {
  audioBuffer: Buffer;
  filename: string;
  startSeconds: number;
}

/** The files to send: the original when it fits the service or is not ours to cut. */
async function planUploads(opts: { audio: Buffer; filename: string; service: HqTranscriptionService }): Promise<Upload[]> {
  const { audio, filename, service } = opts;
  const pcm = stagedWavPcm(audio);
  const pieces = pcm === null ? [] : planPieces(pcm.length, hqPieceSeconds(service));
  if (pcm === null || pieces.length < 2) return [{ audioBuffer: audio, filename, startSeconds: 0 }];
  return Promise.all(pieces.map(async ({ startByte, endByte }, index) => ({
    ...(await encodePiece({ service, pcm: pcm.subarray(startByte, endByte), pieceNumber: index + 1 })),
    startSeconds: startByte / PCM_BYTES_PER_SECOND,
  })));
}

export async function transcribeWholeRecording(
  opts: {
    audio: Buffer;
    filename: string;
    service: HqTranscriptionService;
    boxRoot: string | undefined;
    /** The chat the message is in, so speaker letters continue from it. */
    sessionId: string | null;
    wordTimestamps: boolean;
  },
  /** Injectable so a test needs no provider. */
  deps?: { transcribe: typeof transcribeAudioHq },
): Promise<WholeRecordingTranscript> {
  const { service, boxRoot, sessionId, wordTimestamps } = opts;
  const transcribe = deps?.transcribe ?? transcribeAudioHq;
  const results = [];
  const words: WordTimestamp[] = [];
  let untimed = false;
  for (const { audioBuffer, filename, startSeconds } of await planUploads(opts)) {
    const result = await transcribe(
      { audioBuffer, filename, ...(boxRoot !== undefined && { boxRoot }), options: { wordTimestamps } },
      { service },
    );
    results.push(result);
    if ("words" in result && result.words.length > 0) {
      words.push(...result.words.map((w) => ({ ...w, start: startSeconds + w.start, end: startSeconds + w.end })));
    } else if (result.text.trim() !== "") {
      untimed = true;
    }
  }
  const joined = await joinPieceTexts({ pieces: results, boxRoot, targetSessionId: sessionId, service });
  return {
    text: joined.text.trim(),
    service,
    language: results.find((r) => r.language !== "")?.language ?? "",
    diarized: joined.diarized,
    words: untimed || words.length === 0 ? null : words,
  };
}
