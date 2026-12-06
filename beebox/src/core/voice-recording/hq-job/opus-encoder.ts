/**
 * One HQ piece's 16 kHz mono s16le PCM in, Ogg Opus out, for MAI-Transcribe
 * (`plan:mai-compressed-pieces`). At 24 kbit/s a 30-minute piece is about
 * 5 MB, where the same piece as WAV is 57.6 MB; measured 2026-12-06, MAI's
 * word error rate and speaker labels on Opus match WAV on the same clips.
 *
 * One `ffmpeg` child per piece. ffmpeg is a required runtime tool already
 * (`deploy/deploy.sh` checks it at deploy; `core/tts/mp3-encoder.ts` uses it
 * the same way). `-compression_level 5` halves the encode time of the default
 * 10 with no measured accuracy change: about 8 s for 30 minutes of speech on
 * the dev Mac, and about twice that on production's 3-core server.
 */

import { spawn } from "node:child_process";
import type { TranscriptionError } from "../../transcription/dispatch/core.js";

const FFMPEG_ARGS = [
  "-hide_banner", "-loglevel", "error",
  "-f", "s16le", "-ar", "16000", "-ac", "1", "-i", "pipe:0",
  "-c:a", "libopus", "-b:a", "24k", "-application", "voip", "-compression_level", "5",
  "-f", "ogg", "pipe:1",
];

/** The longest tail of ffmpeg's stderr carried into an error. */
const STDERR_TAIL_CHARS = 500;

/** A piece that takes longer than this to encode is killed: something is wrong with the child, not the audio. */
const ENCODE_DEADLINE_MS = 180_000;

type OpusEncoderFailure =
  | { kind: "spawn"; reason: string }
  | { kind: "deadline"; ms: number }
  | { kind: "exit"; code: number | null; stderr: string };

function describe(failure: OpusEncoderFailure): string {
  switch (failure.kind) {
    case "spawn":
      return `could not start: ${failure.reason}`;
    case "deadline":
      return `no result within ${String(failure.ms)} ms`;
    case "exit":
      return `exited with code ${String(failure.code)}${failure.stderr === "" ? "" : `: ${failure.stderr}`}`;
  }
}

/**
 * ffmpeg could not be started, failed, or ran past its deadline. Permanent:
 * the same PCM through the same binary fails the same way, so the HQ job
 * stops and records the message instead of retrying for a day.
 */
export class OpusEncoderError extends Error implements TranscriptionError {
  readonly permanent = true;
  readonly code = "opus_encode_failed";
  constructor(failure: OpusEncoderFailure, options?: ErrorOptions) {
    super(`Opus encoder (ffmpeg) failed: ${describe(failure)}`, options);
    this.name = "OpusEncoderError";
  }
}

/**
 * Encode `pcm` (16-bit little-endian mono 16 kHz) to one Ogg Opus buffer.
 * `command` and `deadlineMs` are test seams.
 */
export async function encodePcmToOggOpus(
  pcm: Buffer,
  opts?: { command?: string; deadlineMs?: number },
): Promise<Buffer> {
  const child = spawn(opts?.command ?? "ffmpeg", FFMPEG_ARGS, { stdio: ["pipe", "pipe", "pipe"] });
  const out: Buffer[] = [];
  let stderr = "";
  child.stdout.on("data", (data: Buffer) => { out.push(data); });
  child.stderr.on("data", (data: Buffer) => {
    stderr = (stderr + data.toString()).slice(-STDERR_TAIL_CHARS);
  });
  // Writes to a child that has died fail with EPIPE; the exit below reports it.
  child.stdin.on("error", (e) => { console.debug("[hq-job] ffmpeg stdin closed early:", e.message); });

  const deadlineMs = opts?.deadlineMs ?? ENCODE_DEADLINE_MS;
  const state = { timedOut: false };
  const deadline = setTimeout(() => {
    state.timedOut = true;
    child.kill("SIGKILL");
  }, deadlineMs);

  const exit = await new Promise<{ error: Error } | { code: number | null }>((resolve) => {
    child.once("error", (error) => { resolve({ error }); });
    child.once("close", (code) => { resolve({ code }); });
    child.stdin.end(pcm);
  });
  clearTimeout(deadline);

  if ("error" in exit) throw new OpusEncoderError({ kind: "spawn", reason: exit.error.message }, { cause: exit.error });
  if (state.timedOut) throw new OpusEncoderError({ kind: "deadline", ms: deadlineMs });
  if (exit.code !== 0) throw new OpusEncoderError({ kind: "exit", code: exit.code, stderr: stderr.trim() });
  return Buffer.concat(out);
}
