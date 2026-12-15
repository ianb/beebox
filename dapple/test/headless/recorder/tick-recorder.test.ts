// A snapshot is written when it is captured: the recorder keeps no pixels
// past the capture, so a run's memory does not grow with its capture count.
import assert from "node:assert/strict";
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { TickRecorder } from "../../../src/headless/recorder/tick-recorder.js";
import type { Pixels } from "../../../src/headless/recorder/capture.js";
import { readTranscript, tmpDir } from "../../helpers.js";

const TICKS = 50;
const meta = { sketchPath: "sketch.ts", seed: 0, today: "2026-01-01", tickRate: 60, ticks: TICKS, inputsPath: undefined, width: 64, height: 48 };

function pixels(shade: number): Pixels {
  return { width: 64, height: 48, data: new Uint8ClampedArray(64 * 48 * 4).fill(shade) };
}

/** Capture tick N's pixels; every fifth tick repeats the last one, so it is a reference, not a new file. */
function captureTick(recorder: TickRecorder, tick: number): WeakRef<Uint8ClampedArray> {
  const p = pixels(tick % 5 === 4 ? tick - 1 : tick);
  recorder.capture(tick, { pixels: p, lines: [], block: undefined, warnings: [] });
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
  const recorder = new TickRecorder({ outDir, ticks: TICKS, every: 0, zooms: [{ x: 0, y: 0, w: 8, h: 8, scale: 2 }] });
  const held: WeakRef<Uint8ClampedArray>[] = [];
  for (let tick = 0; tick < TICKS; tick++) {
    recorder.beginTick(tick);
    recorder.requestSnapshot(undefined);
    assert.ok(recorder.shouldCapture(tick));
    held.push(captureTick(recorder, tick));
    if (tick % 5 !== 4) assert.ok(existsSync(join(outDir, `tick-${String(tick).padStart(4, "0")}.png`)), `tick ${tick} written when captured`);
  }
  // A WeakRef holds its target until the current job ends.
  await new Promise((resolve) => setImmediate(resolve));
  collector()();
  assert.deepEqual(held.flatMap((ref, tick) => (ref.deref() === undefined ? [] : [tick])), []);
  const result = recorder.writeOutput(meta);
  assert.equal(result.imageCount, 40);
  assert.equal(result.imageFiles.length, 80);
  assert.deepEqual(result.imageFiles.slice(6, 9), ["tick-0003.png", "tick-0003-zoom1.png", "tick-0005.png"]);
  const files = readdirSync(outDir);
  assert.equal(files.filter((f) => /^tick-\d{4}\.png$/.test(f)).length, 40);
  assert.equal(files.filter((f) => /^tick-\d{4}-zoom1\.png$/.test(f)).length, 40);
  const transcript = readTranscript(outDir);
  for (const file of result.imageFiles) assert.ok(transcript.includes(file), file);
  assert.match(transcript, /\(tick-0003\.png\)/);
  assert.doesNotMatch(transcript, /tick-0004\.png/);
});

test("a run with no capture still empties out/ and writes its transcript", () => {
  const outDir = tmpDir();
  const recorder = new TickRecorder({ outDir: join(outDir, "out"), ticks: 1, every: 0 });
  recorder.writeOutput(meta);
  assert.deepEqual(readdirSync(join(outDir, "out")), ["captures.json", "transcript.md"]);
});

/** Drive `ticks` ticks through the capture decision; `snapshots` maps a tick to its labels; `logs` are ticks with a log line. Returns the captured ticks and the result. */
function drive(deps: { ticks: number; every: number; snapshotsOnly?: boolean }, script: { snapshots?: Record<number, string[]>; logs?: number[]; shade?: (tick: number) => number }) {
  const recorder = new TickRecorder({ outDir: tmpDir(), ...deps });
  const captured: number[] = [];
  for (let tick = 0; tick < deps.ticks; tick++) {
    recorder.beginTick(tick);
    for (const label of script.snapshots?.[tick] ?? []) recorder.requestSnapshot(label === "" ? undefined : label);
    if (script.logs?.includes(tick) === true) recorder.recordLog({ level: "log", message: "x" });
    if (!recorder.shouldCapture(tick)) continue;
    captured.push(tick);
    recorder.capture(tick, { pixels: pixels(script.shade?.(tick) ?? tick), lines: [], block: undefined, warnings: [] });
  }
  return { captured, result: recorder.writeOutput({ ...meta, ticks: deps.ticks }) };
}

test("snapshotsOnly: only snapshot ticks are captured, not the first, last, or logged ones", () => {
  const { captured, result } = drive({ ticks: 20, every: 0, snapshotsOnly: true }, { snapshots: { 5: ["a"], 12: ["b", "c"] }, logs: [0, 3, 19] });
  assert.deepEqual(captured, [5, 12]);
  assert.deepEqual(result.captures, [
    { tick: 5, labels: ["a"], file: "tick-0005.png", unchanged: false },
    { tick: 12, labels: ["b", "c"], file: "tick-0012.png", unchanged: false },
  ]);
});

test("snapshotsOnly: a run with no snapshot captures only its last tick; `every` still adds ticks", () => {
  assert.deepEqual(drive({ ticks: 10, every: 0, snapshotsOnly: true }, { logs: [2] }).captured, [9]);
  assert.deepEqual(drive({ ticks: 10, every: 4, snapshotsOnly: true }, { snapshots: { 3: [""] } }).captured, [0, 3, 4, 8]);
});

test("snapshotsOnly: an unchanged snapshot names the earlier tick's file", () => {
  const { result } = drive({ ticks: 10, every: 0, snapshotsOnly: true }, { snapshots: { 2: ["first"], 7: ["again"] }, shade: () => 9 });
  assert.deepEqual(result.captures, [
    { tick: 2, labels: ["first"], file: "tick-0002.png", unchanged: false },
    { tick: 7, labels: ["again"], file: "tick-0002.png", unchanged: true },
  ]);
  assert.equal(result.imageCount, 1);
});

test("without snapshotsOnly: the first, last, every Nth, logged and snapshot ticks, as before", () => {
  const { captured, result } = drive({ ticks: 20, every: 8 }, { snapshots: { 5: [""] }, logs: [11] });
  assert.deepEqual(captured, [0, 5, 8, 11, 16, 19]);
  assert.deepEqual(result.captures.find((c) => c.tick === 5)?.labels, []);
});

test("each SVG is listed in write order even when a capture reuses an earlier PNG", () => {
  const outDir = tmpDir();
  const recorder = new TickRecorder({ outDir, ticks: 2, every: 1 });
  for (const tick of [0, 1]) {
    recorder.beginTick(tick);
    recorder.capture(tick, { pixels: pixels(1), lines: [], warnings: [], block: undefined, svg: { text: "<svg/>", elements: 1, unsupported: [] } });
  }
  const { imageFiles } = recorder.writeOutput(meta);
  assert.deepEqual(imageFiles, ["tick-0000.png", "tick-0000.svg", "tick-0001.svg"]);
  const transcript = readTranscript(outDir);
  for (const file of imageFiles) assert.ok(transcript.includes(file), file);
});
