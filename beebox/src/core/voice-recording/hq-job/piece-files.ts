/**
 * One piece of a recording on its way out and back: encoded as the file its
 * service takes, then joined with the others. Shared by the HQ job (`core.ts`)
 * and `bbx chat retranscribe` (`../whole-recording.ts`).
 */

import { buildWavHeader } from "../../../shared/wav.js";
import { isMaiHqService, type HqTranscriptionService } from "../../../shared/transcription-services.js";
import type { VoiceHqResult } from "../../capture/staging-schema.js";
import { readSessionLogTail } from "../../chat/session/log-tail.js";
import type { WordTimestamp } from "../../transcription/dispatch/core.js";
import { encodePcmToOggOpus } from "../../transcription/opus-encoder.js";
import { findLastSpeakerLetter, nextSpeakerLetter, relabelDiarizedSpeakers } from "../../transcription/voxtral/core.js";
import { joinPieceWords } from "./pieces.js";

/** One transcribed piece, before joining. `words` are timed from the piece's own start. */
export interface PieceTranscription {
  text: string;
  diarized?: boolean;
  words?: WordTimestamp[];
}

/**
 * One piece as the file the service is sent. MAI gets Ogg Opus: about a twelfth
 * of the WAV's size, so a 30-minute piece fits OpenRouter's request body with
 * room to spare, at no measured cost in accuracy (`plan:mai-compressed-pieces`).
 * Gemini gets Ogg Opus too: a 30-minute piece is 7.4 MB of JSON, under its
 * documented 20 MB request size (`plan:gemini-transcribe-hq`). Every other
 * service gets WAV, as before. Inside the attempt's `try`, so an
 * encoder failure is classified and recorded like any other.
 */
export async function encodePiece(opts: {
  service: HqTranscriptionService;
  pcm: Buffer;
  pieceNumber: number;
}): Promise<{ audioBuffer: Buffer; filename: string }> {
  const { service, pcm, pieceNumber } = opts;
  if (isMaiHqService(service) || service === "gemini") {
    return { audioBuffer: await encodePcmToOggOpus(pcm), filename: `piece-${String(pieceNumber)}.ogg` };
  }
  const header = buildWavHeader({ sampleRate: 16_000, channels: 1, byteLength: pcm.length });
  return { audioBuffer: Buffer.concat([Buffer.from(header), pcm]), filename: `piece-${String(pieceNumber)}.wav` };
}

/**
 * Join every piece's text into one `VoiceHqResult`. Non-diarized pieces join
 * with a blank line (matching the multi-clip join the existing HQ route
 * uses elsewhere). Diarized pieces each get the NEXT speaker letter — seeded
 * from the target session's log tail, exactly as the narration-mode HQ route
 * does for a single recording (boxholder decision 2) — and, when there is
 * more than one piece, a `— part N of M —` marker precedes each. With no
 * session yet (the first message of a new chat) there is no prior letter,
 * so lettering starts fresh.
 */
export async function joinPieceResults(opts: {
  pieces: (PieceTranscription & { startByte: number })[];
  boxRoot: string | undefined;
  targetSessionId: string | null;
  service: string;
}): Promise<VoiceHqResult> {
  const result = await joinPieceTexts(opts);
  const timed = opts.pieces.flatMap(({ startByte, words }) => (words === undefined ? [] : [{ startByte, words }]));
  // Words only when every piece has them: a partial timeline would misplace the untimed pieces' speech.
  return timed.length === opts.pieces.length && timed.length > 0 ? { ...result, words: joinPieceWords(timed) } : result;
}

export async function joinPieceTexts(opts: {
  pieces: PieceTranscription[];
  boxRoot: string | undefined;
  targetSessionId: string | null;
  service: string;
}): Promise<VoiceHqResult> {
  const { pieces, boxRoot, targetSessionId, service } = opts;
  const diarized = pieces.some((p) => p.diarized === true);
  if (!diarized) {
    return { text: pieces.map((p) => p.text).join("\n\n"), diarized: false, service, pieces: pieces.length };
  }
  const priorText = targetSessionId === null || boxRoot === undefined ? "" : await readSessionLogTail(boxRoot, targetSessionId);
  let letter = nextSpeakerLetter(findLastSpeakerLetter(priorText));
  const parts: string[] = [];
  for (const [index, piece] of pieces.entries()) {
    const relabeled = relabelDiarizedSpeakers(piece.text, letter);
    parts.push(pieces.length > 1 ? `— part ${String(index + 1)} of ${String(pieces.length)} —\n${relabeled}` : relabeled);
    letter = nextSpeakerLetter(letter);
  }
  return { text: parts.join("\n\n"), diarized: true, service, pieces: pieces.length };
}
