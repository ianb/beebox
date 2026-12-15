// cli animate: a run directory (transcript + frame PNGs) to an animated WebP.
// Each case decodes the file and composites its frames as a player would, so
// a wrong offset, blend bit, duration or hold shows up as wrong pixels or time.
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Canvas } from "@napi-rs/canvas";
import { animate, durationMs, timeline } from "../../../src/headless/animation/animate.js";
import { muxAnimation, riffChunks } from "../../../src/headless/animation/webp.js";
import { decodeAnimation } from "./decode.js";

type Px = readonly (readonly [number, number, number, number])[];

/** A run directory: a transcript saying `frames` at `fps`, and a PNG per given frame number (3 × 2 pixels, row-major). */
function runDir(...args: [frames: number, fps: number, pngs: Readonly<Record<number, Px>>]): string {
  const [frames, fps, pngs] = args;
  const dir = mkdtempSync(join(tmpdir(), "dapple-animate-"));
  writeFileSync(join(dir, "transcript.md"), `# dapple transcript\n\n- sketch: \`x.ts\`\n- seed: 42\n- tick rate: ${fps}\n- ticks: ${frames}\n- logical size: 3x2\n`);
  for (const [n, px] of Object.entries(pngs)) {
    const c = new Canvas(3, 2);
    const ctx = c.getContext("2d");
    const image = ctx.createImageData(3, 2);
    for (const [i, p] of px.entries()) image.data.set(p, i * 4);
    ctx.putImageData(image, 0, 0);
    writeFileSync(join(dir, `tick-${n.padStart(4, "0")}.png`), c.encodeSync("png"));
  }
  return dir;
}

const R = [200, 40, 30, 255] as const;
const B = [20, 60, 220, 255] as const;
const CLEAR = [0, 0, 0, 0] as const;
const at = (data: Uint8ClampedArray, [x, y, w]: readonly [number, number, number]): number[] => [...data.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)];

test("timeline: frames with no PNG of their own hold the newest one before them, through the last frame", () => {
  assert.deepEqual(timeline([0, 2, 3], 6), [{ file: 0, count: 2 }, { file: 2, count: 1 }, { file: 3, count: 3 }]);
  assert.throws(() => timeline([1, 2], 4), /tick-0000\.png not found/u);
});

test("durations are rounded so their sum stays on frames ÷ fps", () => {
  const ds = [0, 1, 2, 3, 4, 5].map((k) => durationMs(k, 1, 12));
  assert.deepEqual(ds, [83, 84, 83, 83, 84, 83]);
  assert.equal(ds.reduce((a, b) => a + b, 0), 500);
});

test("an opaque run becomes a lossless animation: deltas blend, holds last, nearest enlargement keeps hard pixels", async () => {
  const f0: Px = [R, R, R, R, R, R];
  const f2: Px = [R, B, R, R, R, R];
  const dir = runDir(4, 10, { 0: f0, 2: f2 });
  const out = join(dir, "a.webp");
  const r = await animate({ dir, out, scale: 2, nearest: true });
  assert.deepEqual([r.width, r.height, r.frames, r.shown], [6, 4, 4, 2]);
  const d = await decodeAnimation(readFileSync(out));
  assert.equal(d.flags & 0x02, 0x02, "animation flag");
  assert.deepEqual([d.width, d.height, d.loops], [6, 4, 0]);
  assert.deepEqual(d.frames.map((f) => [f.durationMs, f.blend]), [[200, false], [200, true]], "frame 0 holds frames 0–1; the delta holds 2–3");
  const last = d.frames[1]?.pixels ?? new Uint8ClampedArray(0);
  // Source pixel (1, 0) is blue: enlarged, it covers (2..3, 0..1); its neighbors stay red.
  for (const [x, y] of [[2, 0], [3, 0], [2, 1], [3, 1]] as const) assert.deepEqual(at(last, [x, y, 6]), [...B], `blue at ${x},${y}`);
  for (const [x, y] of [[1, 0], [4, 1], [2, 2], [0, 3]] as const) assert.deepEqual(at(last, [x, y, 6]), [...R], `red at ${x},${y}`);
});

test("a run with transparency writes whole frames that replace, so a pixel can turn clear", async () => {
  const dir = runDir(2, 10, { 0: [R, R, R, R, R, R], 1: [CLEAR, R, R, R, R, R] });
  const out = join(dir, "a.webp");
  await animate({ dir, out, fps: 5 });
  const d = await decodeAnimation(readFileSync(out));
  assert.deepEqual(d.frames.map((f) => [f.durationMs, f.blend]), [[200, false], [200, false]], "--fps 5 overrides the run's 10");
  assert.equal(at(d.frames[1]?.pixels ?? new Uint8ClampedArray(0), [0, 0, 3])[3], 0, "the pixel that went clear is clear");
});

test("the muxer keeps the encoder's ICC profile once, pads odd chunks, and refuses chunks a frame cannot carry", () => {
  const c = new Canvas(3, 3);
  c.getContext("2d").fillRect(0, 0, 2, 1);
  const still = c.encodeSync("webp", 100);
  const file = muxAnimation([{ webp: still, durationMs: 50, blend: false }, { webp: still, durationMs: 50, blend: true }], { width: 3, height: 3 });
  assert.equal(new DataView(file.buffer).getUint32(4, true), file.length - 8, "RIFF size");
  const top = riffChunks(file).map((x) => x.fourcc);
  const hasIcc = riffChunks(still).some((x) => x.fourcc === "ICCP");
  assert.deepEqual(top, ["VP8X", ...(hasIcc ? ["ICCP"] : []), "ANIM", "ANMF", "ANMF"]);
  for (const anmf of riffChunks(file).filter((x) => x.fourcc === "ANMF")) {
    const inner = riffChunks(new Uint8Array([...new TextEncoder().encode("RIFF"), 0xff, 0xff, 0xff, 0x7f, ...new TextEncoder().encode("WEBP"), ...anmf.data.subarray(16)]));
    assert.ok(inner.every((x) => x.fourcc !== "ICCP" && x.fourcc !== "VP8X"), "frames carry only image chunks");
  }
  const exif = new Uint8Array([...new TextEncoder().encode("RIFF"), 14, 0, 0, 0, ...new TextEncoder().encode("WEBPEXIF"), 1, 0, 0, 0, 7, 0]);
  assert.throws(() => muxAnimation([{ webp: exif, durationMs: 1, blend: false }], { width: 1, height: 1 }), /EXIF chunk/u);
  assert.throws(() => muxAnimation([{ webp: still, durationMs: 2 ** 24, blend: false }], { width: 3, height: 3 }), /duration/u);
});

test("animate refuses a fractional nearest scale and a directory without a transcript", async () => {
  const dir = runDir(1, 10, { 0: [R, R, R, R, R, R] });
  await assert.rejects(animate({ dir, out: join(dir, "a.webp"), scale: 1.5, nearest: true }), /whole-number --scale/u);
  await assert.rejects(animate({ dir: mkdtempSync(join(tmpdir(), "dapple-empty-")), out: join(dir, "b.webp") }), /transcript\.md not found/u);
});

test("animate refuses a failed run, and frames that change size", async () => {
  const failed = runDir(120, 10, { 0: [R, R, R, R, R, R] });
  writeFileSync(join(failed, "transcript.md"), `${readFileSync(join(failed, "transcript.md"), "utf8")}\ntick 2: error in draw: TypeError: x is undefined\n`);
  await assert.rejects(animate({ dir: failed, out: join(failed, "a.webp") }), /the run failed/u);
  const dir = runDir(2, 10, { 0: [R, R, R, R, R, R] });
  const wide = new Canvas(4, 2);
  wide.getContext("2d").fillRect(0, 0, 4, 2);
  writeFileSync(join(dir, "tick-0001.png"), wide.encodeSync("png"));
  await assert.rejects(animate({ dir, out: join(dir, "a.webp") }), /4x2 after scaling, but the first frame is 3x2/u);
});

test("frames the same after scaling merge into one longer frame; very short frames warn", async () => {
  const dir = runDir(3, 10, { 0: [R, R, R, R, R, R], 1: [R, R, R, R, R, R], 2: [B, R, R, R, R, R] });
  const out = join(dir, "a.webp");
  const r = await animate({ dir, out, fps: 200 });
  assert.equal(r.shown, 2);
  const d = await decodeAnimation(readFileSync(out));
  assert.deepEqual(d.frames.map((f) => f.durationMs), [10, 5]);
  assert.match(r.warnings.join(" "), /2 frames last 10 ms or less/u);
});

test("the alpha flag is set only when a frame carries alpha", async () => {
  const dir = runDir(2, 10, { 0: [R, R, R, R, R, R], 1: [B, R, R, R, R, R] });
  await animate({ dir, out: join(dir, "lossy.webp"), quality: 80 });
  assert.equal((await decodeAnimation(readFileSync(join(dir, "lossy.webp")))).flags & 0x10, 0, "opaque lossy frames: no alpha");
  await animate({ dir, out: join(dir, "delta.webp") });
  assert.equal((await decodeAnimation(readFileSync(join(dir, "delta.webp")))).flags & 0x10, 0x10, "a delta frame is transparent where nothing changed");
});

test("a logged message that mentions an error does not count as a failed run", async () => {
  const dir = runDir(1, 10, { 0: [R, R, R, R, R, R] });
  writeFileSync(join(dir, "transcript.md"), `${readFileSync(join(dir, "transcript.md"), "utf8")}\n**[tick 0]** log: parser output:\nerror in draw: sample diagnostic\n`);
  const r = await animate({ dir, out: join(dir, "a.webp") });
  assert.equal(r.shown, 1);
});
