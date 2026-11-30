// A frame image is written when it is captured: the recorder keeps no pixels
// past the capture, so a run's memory does not grow with its capture count.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { FrameRecorder } from "../../../src/headless/recorder/frame-recorder.js";
import type { Pixels } from "../../../src/headless/recorder/capture.js";
import { readTranscript, tmpDir } from "../../helpers.js";

const FRAMES = 50;
const meta = { sketchPath: "sketch.ts", seed: 0, today: "2026-01-01", fps: 60, frames: FRAMES, eventsPath: undefined, width: 64, height: 48 };

function pixels(shade: number): Pixels {
  return { width: 64, height: 48, data: new Uint8ClampedArray(64 * 48 * 4).fill(shade) };
}

/** Capture frame N's pixels; every fifth frame repeats the last one, so it is a reference, not a new file. */
function captureFrame(recorder: FrameRecorder, frame: number): WeakRef<Uint8ClampedArray> {
  const p = pixels(frame % 5 === 4 ? frame - 1 : frame);
  recorder.capture(frame, { pixels: p, lines: [], block: undefined, warnings: [] });
  return new WeakRef(p.data);
}

/** V8's `gc`, which the test runner does not expose by default. */
function collector(): () => void {
  setFlagsFromString("--expose-gc");
  const gc: unknown = runInNewContext("gc");
  if (typeof gc !== "function") throw new Error("no gc");
  return () => void Reflect.apply(gc, undefined, []);
}

test("50 forced captures: each distinct one is on disk when captured, and no pixel buffer stays reachable", async () => {
  const outDir = tmpDir();
  const recorder = new FrameRecorder({ outDir, frames: FRAMES, every: 0, zooms: [{ x: 0, y: 0, w: 8, h: 8, scale: 2 }] });
  const held: WeakRef<Uint8ClampedArray>[] = [];
  for (let frame = 0; frame < FRAMES; frame++) {
    recorder.beginFrame(frame);
    recorder.requestSnapshot(undefined);
    assert.ok(recorder.shouldCapture(frame));
    held.push(captureFrame(recorder, frame));
    if (frame % 5 !== 4) assert.ok(existsSync(join(outDir, `frame-${String(frame).padStart(4, "0")}.png`)), `frame ${frame} written when captured`);
  }
  // A WeakRef holds its target until the current job ends.
  await new Promise((resolve) => setImmediate(resolve));
  collector()();
  assert.deepEqual(held.flatMap((ref, frame) => (ref.deref() === undefined ? [] : [frame])), []);
  const result = recorder.writeOutput(meta);
  assert.equal(result.imageCount, 40);
  const files = readdirSync(outDir);
  assert.equal(files.filter((f) => /^frame-\d{4}\.png$/.test(f)).length, 40);
  assert.equal(files.filter((f) => /^frame-\d{4}-zoom1\.png$/.test(f)).length, 40);
  const transcript = readTranscript(outDir);
  assert.match(transcript, /\(frame-0003\.png\)/);
  assert.doesNotMatch(transcript, /frame-0004\.png/);
});

test("a run with no capture still empties out/ and writes its transcript", () => {
  const outDir = tmpDir();
  const recorder = new FrameRecorder({ outDir: join(outDir, "out"), frames: 1, every: 0 });
  recorder.writeOutput(meta);
  assert.deepEqual(readdirSync(join(outDir, "out")), ["transcript.md"]);
});
