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

/** Drive `frames` frames through the capture decision; `snapshots` maps a frame to its labels; `logs` are frames with a log line. Returns the captured frames and the result. */
function drive(deps: { frames: number; every: number; snapshotsOnly?: boolean }, script: { snapshots?: Record<number, string[]>; logs?: number[]; shade?: (frame: number) => number }) {
  const recorder = new FrameRecorder({ outDir: tmpDir(), ...deps });
  const captured: number[] = [];
  for (let frame = 0; frame < deps.frames; frame++) {
    recorder.beginFrame(frame);
    for (const label of script.snapshots?.[frame] ?? []) recorder.requestSnapshot(label === "" ? undefined : label);
    if (script.logs?.includes(frame) === true) recorder.recordLog({ level: "log", message: "x" });
    if (!recorder.shouldCapture(frame)) continue;
    captured.push(frame);
    recorder.capture(frame, { pixels: pixels(script.shade?.(frame) ?? frame), lines: [], block: undefined, warnings: [] });
  }
  return { captured, result: recorder.writeOutput({ ...meta, frames: deps.frames }) };
}

test("snapshotsOnly: only snapshot frames are captured, not the first, last, or logged ones", () => {
  const { captured, result } = drive({ frames: 20, every: 0, snapshotsOnly: true }, { snapshots: { 5: ["a"], 12: ["b", "c"] }, logs: [0, 3, 19] });
  assert.deepEqual(captured, [5, 12]);
  assert.deepEqual(result.captures, [
    { frame: 5, labels: ["a"], file: "frame-0005.png", unchanged: false },
    { frame: 12, labels: ["b", "c"], file: "frame-0012.png", unchanged: false },
  ]);
});

test("snapshotsOnly: a run with no snapshot captures only its last frame; `every` still adds frames", () => {
  assert.deepEqual(drive({ frames: 10, every: 0, snapshotsOnly: true }, { logs: [2] }).captured, [9]);
  assert.deepEqual(drive({ frames: 10, every: 4, snapshotsOnly: true }, { snapshots: { 3: [""] } }).captured, [0, 3, 4, 8]);
});

test("snapshotsOnly: an unchanged snapshot names the earlier frame's file", () => {
  const { result } = drive({ frames: 10, every: 0, snapshotsOnly: true }, { snapshots: { 2: ["first"], 7: ["again"] }, shade: () => 9 });
  assert.deepEqual(result.captures, [
    { frame: 2, labels: ["first"], file: "frame-0002.png", unchanged: false },
    { frame: 7, labels: ["again"], file: "frame-0002.png", unchanged: true },
  ]);
  assert.equal(result.imageCount, 1);
});

test("without snapshotsOnly: the first, last, every Nth, logged and snapshot frames, as before", () => {
  const { captured, result } = drive({ frames: 20, every: 8 }, { snapshots: { 5: [""] }, logs: [11] });
  assert.deepEqual(captured, [0, 5, 8, 11, 16, 19]);
  assert.deepEqual(result.captures.find((c) => c.frame === 5)?.labels, []);
});
