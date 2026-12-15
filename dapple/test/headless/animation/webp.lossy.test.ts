// Lossy cli animate: libwebp's animation encoder through sharp. Each case reads
// the file back with sharp, as a player would, so a lost frame, a changed time
// or a wrong pixel shows up in the decoded pages.
import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Canvas, type SKRSContext2D } from "@napi-rs/canvas";
import Sharp from "sharp";
import { animate } from "../../../src/headless/animation/animate.js";
import { checkPixelBudget, muxAnimation, riffChunks, splitHold } from "../../../src/headless/animation/webp.js";

const W = 96;
const H = 64;

function png(...args: [paint: (ctx: SKRSContext2D) => void, size?: readonly [number, number]]): Uint8Array {
  const [paint, size] = args;
  const c = new Canvas(size?.[0] ?? W, size?.[1] ?? H);
  paint(c.getContext("2d"));
  return c.encodeSync("png");
}

/** A run directory: a transcript saying `frames` at `fps`, and the given PNG per frame number. */
function runDir(...args: [frames: number, fps: number, pngs: Readonly<Record<number, Uint8Array>>]): string {
  const [frames, fps, pngs] = args;
  const dir = mkdtempSync(join(tmpdir(), "dapple-lossy-"));
  writeFileSync(join(dir, "transcript.md"), `# dapple transcript\n\n- sketch: \`x.ts\`\n- seed: 42\n- tick rate: ${fps}\n- ticks: ${frames}\n`);
  for (const [n, bytes] of Object.entries(pngs)) writeFileSync(join(dir, `tick-${n.padStart(4, "0")}.png`), bytes);
  return dir;
}

const solid = (rgb: string): ((ctx: SKRSContext2D) => void) => (ctx) => {
  ctx.fillStyle = rgb;
  ctx.fillRect(0, 0, 16, 16);
};

/** Frame i: a gradient floor on the bottom half, clear above; a square moving across; a translucent patch moving the other way; a block at top right through frame 5, then clear. */
function scene(i: number): Uint8Array {
  return png((ctx) => {
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, "#2f55a0");
    g.addColorStop(1, "#e2a72e");
    ctx.fillStyle = g;
    ctx.fillRect(0, H / 2, W, H / 2);
    ctx.fillStyle = "#e0452e";
    ctx.fillRect(4 + i * 6, 38, 12, 12);
    ctx.fillStyle = "rgba(20, 140, 60, 0.5)";
    ctx.fillRect(80 - i * 6, 20, 14, 30);
    if (i <= 5) {
      ctx.fillStyle = "#2a2420";
      ctx.fillRect(70, 2, 20, 14);
    }
  });
}

async function pages(file: string): Promise<{ data: Buffer; page: number; count: number; delay: number[] }> {
  const meta = await Sharp(file, { animated: true }).metadata();
  const { data, info } = await Sharp(file, { animated: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, page: info.width * (info.pageHeight ?? info.height) * 4, count: meta.pages ?? 1, delay: meta.delay ?? [] };
}

test("a lossy export is much smaller than whole lossy frames, and its frames stay close to the sources", async () => {
  const frames = Array.from({ length: 12 }, (_, i) => scene(i));
  const dir = runDir(12, 12, Object.fromEntries(frames.map((f, i) => [i, f])));
  const out = join(dir, "a.webp");
  const r = await animate({ dir, out, quality: 80 });
  const whole: Uint8Array[] = [];
  for (const f of frames) {
    const c = new Canvas(W, H);
    c.getContext("2d").drawImage(await (await import("@napi-rs/canvas")).loadImage(f), 0, 0);
    whole.push(c.encodeSync("webp", 80));
  }
  const wholeBytes = muxAnimation(whole.map((webp) => ({ webp, durationMs: 83, blend: false })), { width: W, height: H }).length;
  assert.ok(r.bytes < wholeBytes, `lossy ${r.bytes} bytes should be under whole frames' ${wholeBytes}`);
  const d = await pages(out);
  assert.equal(d.count, 12);
  for (const [i, f] of frames.entries()) {
    const src = await Sharp(f).ensureAlpha().raw().toBuffer();
    const got = d.data.subarray(i * d.page, (i + 1) * d.page);
    let colorErr = 0, colorN = 0, alphaErr = 0;
    for (let p = 0; p < src.length; p += 4) {
      alphaErr = Math.max(alphaErr, Math.abs((src[p + 3] ?? 0) - (got[p + 3] ?? 0)));
      if ((src[p + 3] ?? 0) > 200) for (let c = 0; c < 3; c++) { colorErr += Math.abs((src[p + c] ?? 0) - (got[p + c] ?? 0)); colorN++; }
    }
    assert.ok(alphaErr <= 12, `frame ${i}: alpha off by ${alphaErr}`);
    assert.ok(colorErr / colorN <= 10, `frame ${i}: mean color error ${(colorErr / colorN).toFixed(1)}`);
  }
  const blockCenter = ((9 * W) + 80) * 4 + 3;
  assert.ok((d.data[5 * d.page + blockCenter] ?? 0) > 240, "the block is there in frame 5");
  assert.ok((d.data[8 * d.page + blockCenter] ?? 255) < 12, "and clear in frame 8");
});

test("holds of different lengths keep their times", async () => {
  const dir = runDir(4, 12, { 0: png(solid("#e0452e"), [16, 16]), 1: png(solid("#2f55a0"), [16, 16]), 3: png(solid("#e2a72e"), [16, 16]) });
  const r = await animate({ dir, out: join(dir, "a.webp"), quality: 75 });
  assert.equal(r.shown, 3);
  assert.deepEqual((await pages(join(dir, "a.webp"))).delay, [83, 167, 83]);
});

test("one distinct frame writes a one-frame animation", async () => {
  const dir = runDir(3, 12, { 0: png(solid("#e0452e"), [16, 16]) });
  const r = await animate({ dir, out: join(dir, "a.webp"), quality: 75 });
  assert.equal(r.shown, 1);
  assert.equal(riffChunks(readFileSync(join(dir, "a.webp"))).filter((c) => c.fourcc === "ANMF").length, 1);
});

test("a hold longer than sharp's 65,535 ms is split into equal pieces and the loop keeps its length", async () => {
  assert.deepEqual(splitHold(65_535), [65_535]);
  assert.deepEqual(splitHold(65_536), [32_768, 32_768]);
  assert.deepEqual(splitHold(131_071), [43_691, 43_690, 43_690]);
  const dir = runDir(65_636, 1000, { 0: png(solid("#e0452e"), [16, 16]), 65_536: png(solid("#2f55a0"), [16, 16]) });
  await animate({ dir, out: join(dir, "a.webp"), quality: 75 });
  const { delay } = await pages(join(dir, "a.webp"));
  // sharp takes the two equal pieces and libwebp joins them back into one 65,536 ms frame.
  assert.deepEqual(delay, [65_536, 100]);
});

test("frames the encoder folds into a still are written whole instead, with a warning", async () => {
  const dir = runDir(2, 10, { 0: png(solid("rgb(200, 40, 30)"), [16, 16]), 1: png(solid("rgb(201, 40, 30)"), [16, 16]) });
  const r = await animate({ dir, out: join(dir, "a.webp"), quality: 75 });
  assert.match(r.warnings.join(" "), /folded the frames into a still/u);
  assert.equal(riffChunks(readFileSync(join(dir, "a.webp"))).filter((c) => c.fourcc === "ANMF").length, 2);
});

test("a refused lossy export leaves the destination as it was and no temporary file behind", async () => {
  const dir = runDir(3, 200, { 0: png(solid("#e0452e"), [16, 16]), 1: png(solid("#2f55a0"), [16, 16]), 2: png(solid("#e2a72e"), [16, 16]) });
  const out = join(dir, "a.webp");
  writeFileSync(out, "keep");
  await assert.rejects(animate({ dir, out, quality: 75 }), /changed the loop's length from 15 ms/u);
  assert.equal(readFileSync(out, "utf8"), "keep");
  assert.deepEqual(readdirSync(dir).filter((n) => n.startsWith(".animate-")), []);
});

test("an export too large for the encoder's memory is refused before encoding", () => {
  assert.doesNotThrow(() => checkPixelBudget({ pieces: 300, width: 1000, height: 1000 }));
  assert.throws(() => checkPixelBudget({ pieces: 301, width: 1000, height: 1000 }), /lower --scale/u);
  assert.throws(() => checkPixelBudget({ pieces: 100_001, width: 1, height: 1 }), /raise --fps/u);
});
