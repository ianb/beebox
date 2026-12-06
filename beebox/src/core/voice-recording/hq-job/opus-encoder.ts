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
import { errnoCode } from "../../../shared/error-guards.js";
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
  | { kind: "spawn"; reason: string; errno: string | undefined }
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

/** A spawn that fails for want of a missing or unrunnable binary fails the same way next time. */
const PERMANENT_SPAWN_ERRNOS = new Set(["ENOENT", "EACCES"]);

/**
 * ffmpeg could not be started, failed, or ran past its deadline. Permanent
 * when the same PCM through the same binary would fail the same way, so the
 * HQ job stops and records the message instead of retrying for a day. A
 * spawn refused for want of resources (`EAGAIN`, `EMFILE`, as when
 * several recordings resume at startup) is transient: the job backs off and
 * tries the piece again.
 */
export class OpusEncoderError extends Error implements TranscriptionError {
  readonly permanent: boolean;
  readonly code = "opus_encode_failed";
  constructor(failure: OpusEncoderFailure, options?: ErrorOptions) {
    super(`Opus encoder (ffmpeg) failed: ${describe(failure)}`, options);
    this.name = "OpusEncoderError";
    this.permanent = failure.kind !== "spawn" || failure.errno === undefined || PERMANENT_SPAWN_ERRNOS.has(failure.errno);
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
  // Listen for the child's `error` before anything else: a spawn that fails
  // (ENOENT, EMFILE) emits it, and an unheard `error` crashes the process.
  const exited = new Promise<{ error: Error } | { code: number | null }>((resolve) => {
    child.once("error", (error) => { resolve({ error }); });
    child.once("close", (code) => { resolve({ code }); });
  });
  const out: Buffer[] = [];
  let stderr = "";
  const deadlineMs = opts?.deadlineMs ?? ENCODE_DEADLINE_MS;
  const state = { timedOut: false };
  const deadline = setTimeout(() => {
    state.timedOut = true;
    child.kill("SIGKILL");
  }, deadlineMs);
  // A child with no pid never started; its pipes may be missing, and its
  // `error` already settles `exited`.
  if (child.pid !== undefined) {
    child.stdout.on("data", (data: Buffer) => { out.push(data); });
    child.stderr.on("data", (data: Buffer) => {
      stderr = (stderr + data.toString()).slice(-STDERR_TAIL_CHARS);
    });
    // Writes to a child that has died fail with EPIPE; the exit below reports it.
    child.stdin.on("error", (e) => { console.debug("[hq-job] ffmpeg stdin closed early:", e.message); });
    child.stdin.end(pcm);
  }
  const exit = await exited;
  clearTimeout(deadline);

  if ("error" in exit) {
    throw new OpusEncoderError({ kind: "spawn", reason: exit.error.message, errno: errnoCode(exit.error) }, { cause: exit.error });
  }
  if (state.timedOut) throw new OpusEncoderError({ kind: "deadline", ms: deadlineMs });
  if (exit.code !== 0) throw new OpusEncoderError({ kind: "exit", code: exit.code, stderr: stderr.trim() });
  return Buffer.concat(out);
}
