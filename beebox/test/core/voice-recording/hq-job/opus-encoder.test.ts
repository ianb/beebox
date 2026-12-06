// # Encoding an HQ piece to Ogg Opus
//
// MAI pieces are sent as Ogg Opus (plan:mai-compressed-pieces).
// `encodePcmToOggOpus` (`src/core/voice-recording/hq-job/opus-encoder.ts`)
// runs the piece's 16 kHz mono PCM through `ffmpeg`. These examples use the
// real `ffmpeg`, a declared runtime dependency of the server.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { encodePcmToOggOpus, OpusEncoderError } from "../../../../src/core/voice-recording/hq-job/opus-encoder.js";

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
