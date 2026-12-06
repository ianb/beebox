// # Encoding audio for MAI as Ogg Opus
//
// MAI pieces are sent as Ogg Opus (plan:mai-compressed-pieces).
// `encodePcmToOggOpus` (`src/core/transcription/opus-encoder.ts`) runs an HQ
// piece's 16 kHz mono PCM through `ffmpeg`; `transcodeToOggOpus` does the same
// for a whole file in a container MAI refuses, such as WebM. These examples
// use the real `ffmpeg`, a declared runtime dependency of the server.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { spawnSync } from "node:child_process";
import { encodePcmToOggOpus, transcodeToOggOpus, OpusEncoderError } from "../../../src/core/transcription/opus-encoder.js";

/** `seconds` of a 440 Hz tone as 16-bit little-endian mono 16 kHz PCM. */
function tone(seconds: number) {
  const samples = Math.round(16000 * seconds);
  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) pcm.writeInt16LE(Math.round(8000 * Math.sin((2 * Math.PI * 440 * i) / 16000)), i * 2);
  return pcm;
}

// ## Ten seconds of PCM becomes a much smaller Ogg file
//
// The output starts with the Ogg page marker. At 24 kbit/s ten seconds is
// about 30 KB, against 320 KB of PCM.
void test("Ten seconds of PCM becomes a much smaller Ogg file", async (t) => {
  const pcm = tone(10);
  const ogg = await encodePcmToOggOpus(pcm);
  t.check({ magic: ogg.subarray(0, 4).toString("latin1"), underAFifth: ogg.length < pcm.length / 5 }, { magic: "OggS", underAFifth: true });
});

/** `seconds` of tone as Opus-in-WebM, the container a browser recording uses. */
function webm(seconds: number) {
  const made = spawnSync(
    "ffmpeg",
    ["-hide_banner", "-loglevel", "error", "-f", "s16le", "-ar", "16000", "-ac", "1", "-i", "pipe:0", "-c:a", "libopus", "-f", "webm", "pipe:1"],
    { input: tone(seconds), maxBuffer: 16 * 1024 * 1024 },
  );
  if (made.status !== 0) throw new Error(`could not make WebM: ${made.stderr.toString()}`);
  return made.stdout;
}

// ## A WebM recording becomes an Ogg file
//
// The input starts with the EBML marker of WebM; the output with the Ogg page
// marker, and its audio starts at zero. A WebM Opus track starts a few
// milliseconds early, and MAI rejects an Ogg that keeps that negative start. A
// file ffmpeg cannot read is a permanent failure.
void test("A WebM recording becomes an Ogg file", async (t) => {
  const input = webm(3);
  const ogg = await transcodeToOggOpus(input);
  const garbage = await transcodeToOggOpus(Buffer.from("not audio")).then(
    () => "encoded",
    (e: unknown) => (e instanceof OpusEncoderError ? `permanent: ${String(e.permanent)}` : String(e)),
  );
  const probe = (audio: Buffer) =>
    spawnSync("ffprobe", ["-v", "error", "-show_entries", "format=start_time", "-of", "csv=p=0", "pipe:0"], { input: audio }).stdout.toString().trim();
  t.check(
    {
      inputMagic: input.subarray(0, 4).toString("hex"),
      outputMagic: ogg.subarray(0, 4).toString("latin1"),
      outputStart: probe(ogg),
      garbage,
    },
    { inputMagic: "1a45dfa3", outputMagic: "OggS", outputStart: "0.000000", garbage: "permanent: true" },
  );
});

// ## A gap in the WebM's timestamps stays a gap
//
// Four seconds of tone with seconds 1–3 dropped, so the WebM holds two
// seconds of audio timed across four. The Ogg is four seconds long, the gap
// filled with silence, so words after the gap keep the original file's times.
void test("A gap in the WebM's timestamps stays a gap", async (t) => {
  const made = spawnSync(
    "ffmpeg",
    ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "sine=f=440:d=4:r=16000", "-af", "aselect='not(between(t,1,3))'", "-c:a", "libopus", "-f", "webm", "pipe:1"],
    { maxBuffer: 16 * 1024 * 1024 },
  );
  const ogg = await transcodeToOggOpus(made.stdout);
  // Decoded back to 16 kHz 16-bit PCM: 32,000 bytes a second.
  const decoded = spawnSync(
    "ffmpeg",
    ["-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-f", "s16le", "-ar", "16000", "-ac", "1", "pipe:1"],
    { input: ogg, maxBuffer: 16 * 1024 * 1024 },
  );
  const duration = decoded.stdout.length / 32000;
  t.check({ status: made.status, aboutFourSeconds: Math.abs(duration - 4) < 0.1 }, { status: 0, aboutFourSeconds: true });
});

// ## A missing ffmpeg, a failing one, and a stuck one each fail permanently
//
// Each is an `OpusEncoderError` with `permanent: true`, so the HQ job stops
// with the message instead of retrying for a day. `false` exits 1 without
// output. `yes` never exits, so the deadline kills it.
void test("A missing ffmpeg, a failing one, and a stuck one each fail permanently", async (t) => {
  const outcome = async (opts: { command: string; deadlineMs?: number }) => {
    try {
      await encodePcmToOggOpus(tone(1), opts);
      return "encoded";
    } catch (e) {
      return e instanceof Error && "permanent" in e ? `${e.message} (permanent: ${String(e.permanent)})` : String(e);
    }
  };
  t.check(
    {
      missing: await outcome({ command: "/nonexistent/ffmpeg" }),
      failing: await outcome({ command: "false" }),
      stuck: await outcome({ command: "yes", deadlineMs: 200 }),
    },
    {
      missing: "Opus encoder (ffmpeg) failed: could not start: spawn /nonexistent/ffmpeg ENOENT (permanent: true)",
      failing: "Opus encoder (ffmpeg) failed: exited with code 1 (permanent: true)",
      stuck: "Opus encoder (ffmpeg) failed: no result within 200 ms (permanent: true)",
    },
  );
});

// ## A spawn refused for want of resources is transient
//
// Several recordings can resume at once after a restart. A spawn refused with
// `EAGAIN` or `EMFILE` should back off and retry, not fail the recording for
// good; a missing binary (`ENOENT`) stays permanent.
void test("A spawn refused for want of resources is transient", async (t) => {
  const permanent = (errno: string) => new OpusEncoderError({ kind: "spawn", reason: `spawn ffmpeg ${errno}`, errno }).permanent;
  t.check({ EAGAIN: permanent("EAGAIN"), EMFILE: permanent("EMFILE"), ENOENT: permanent("ENOENT") }, { EAGAIN: false, EMFILE: false, ENOENT: true });
});
