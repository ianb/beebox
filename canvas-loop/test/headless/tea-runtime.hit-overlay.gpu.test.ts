// `run --hits` end to end: off, the frame is the plain run's bytes; on, a named rect carries its tint, its pad band
// the hatch, its edge on all four sides, and its label inside the frame; the transcript names it; a second captured
// frame shows where the rect moved; a canvas wider than 4096 px draws its overlay in pieces.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Canvas, loadImage } from "@napi-rs/canvas";
import type { Drawing, Msg, View } from "../../src/core/tea.js";
import { EDGE, TINT, colorOf } from "../../src/headless/scene/hit-overlay.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { readTranscript, teaRunOptions, tmpDir } from "../helpers.js";

type Rgba = readonly number[];

async function framePixels(file: string): Promise<(x: number, y: number) => Rgba> {
  const image = await loadImage(readFileSync(file));
  const ctx = new Canvas(image.width, image.height).getContext("2d");
  ctx.drawImage(image, 0, 0);
  const { data, width } = ctx.getImageData(0, 0, image.width, image.height);
  return (x, y) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
}

/** A white canvas with a gray rect named "box" (30..90 × 30..50, hitPad 4), moved 40 px right each frame, and a named rect at y = 0. */
const sketch = (size: { width: number; height: number }) => toTeaModule({
  canvas: size,
  init: () => ({ frame: 0 }),
  update: (model: { frame: number }, msg: Msg) => (msg.type === "tick" ? { frame: msg.frame } : model),
  draw: (v: View, model: { frame: number }): Drawing => [
    v.background("#ffffff"),
    v.rect(30 + model.frame * 40, 30, 60, 20, { fill: "#808080", name: "box", hitPad: 4 }),
    v.rect(size.width - 60, 0, 40, 6, { fill: "#808080", name: "top" }),
  ],
});

/** `over` blended with `color` at `alpha` (0..255), unpremultiplied, as the overlay is drawn. */
const blend = (over: Rgba, a: { color: string; alpha: number }): number[] => [1, 3, 5].map((i, k) => Math.round((over[k] ?? 0) * (1 - a.alpha / 255) + Number.parseInt(a.color.slice(i, i + 2), 16) * (a.alpha / 255)));
const near = (got: Rgba, want: readonly number[]): boolean => want.every((w, k) => Math.abs((got[k] ?? 0) - w) <= 3);

test("--hits draws tint, hatch, edge and label over each captured frame; off, the frame is unchanged", async () => {
  const size = { width: 200, height: 100 };
  const runs = new Map<string, string>();
  for (const [what, hits] of [["plain", undefined], ["off", false], ["on", true]] as const) {
    const outDir = tmpDir();
    await teaRun(teaRunOptions(sketch(size), { outDir, frames: 2, every: 1, ...(hits === undefined ? {} : { hits }) }));
    runs.set(what, outDir);
  }
  const dir = (what: string): string => runs.get(what) ?? "";
  assert.ok(readFileSync(join(dir("off"), "frame-0000.png")).equals(readFileSync(join(dir("plain"), "frame-0000.png"))), "without --hits the frame is the plain run's");
  const [plain, on] = [await framePixels(join(dir("plain"), "frame-0000.png")), await framePixels(join(dir("on"), "frame-0000.png"))];
  const color = colorOf('"box"');
  assert.ok(near(on(60, 40), blend(plain(60, 40), { color, alpha: TINT })), `inside the rect, the tint: ${on(60, 40).join(",")}`);
  // The pad band runs from x 26 to 29: (27, 41) is on a hatch diagonal (27 + 41 = 68), (28, 41) is not.
  assert.ok(near(on(27, 41), blend(plain(27, 41), { color, alpha: TINT })), `the hatch in the pad band: ${on(27, 41).join(",")}`);
  assert.deepEqual(on(28, 41), plain(28, 41), "the pad band between hatch lines");
  for (const [x, y] of [[26, 40], [94, 40], [80, 26], [60, 54]] as const) assert.ok(near(on(x, y), blend(plain(x, y), { color, alpha: EDGE })), `the edge at (${x}, ${y}): ${on(x, y).join(",")}`);
  // The label of "top" (its region at y = 0) is clamped inside the frame: its dark box covers the white under the rect.
  assert.ok((on(size.width - 55, 9)[0] ?? 255) < 140, `the label box at y 0: ${on(size.width - 55, 9).join(",")}`);
  const lines = readTranscript(dir("on")).match(/hits: [^\n]*/g) ?? [];
  assert.equal(lines.length, 2, "one line per captured frame");
  assert.match(lines[0] ?? "", /^hits: "box" 1,281 px \(\+\d+ by hitPad\); "top" \d+ px; map \d+ ms$/);
  const moved = await framePixels(join(dir("on"), "frame-0001.png"));
  const plainMoved = await framePixels(join(dir("plain"), "frame-0001.png"));
  assert.ok(near(moved(100, 40), blend(plainMoved(100, 40), { color, alpha: TINT })), "frame 1: the tint where the rect moved");
  assert.deepEqual(moved(45, 40), plainMoved(45, 40), "frame 1: nothing where it was");
});

test("--hits on a 4,200 px wide canvas draws its overlay in pieces", async () => {
  const size = { width: 4200, height: 60 };
  const outDir = tmpDir();
  await teaRun(teaRunOptions(toTeaModule({ canvas: size, init: () => ({}), update: (m: object) => m, draw: (v: View): Drawing => [v.background("#ffffff"), v.rect(4100, 10, 80, 40, { fill: "#808080", name: "far" })] }), { outDir, frames: 1, hits: true }));
  const px = await framePixels(join(outDir, "frame-0000.png"));
  assert.ok(near(px(4140, 30), blend([128, 128, 128], { color: colorOf('"far"'), alpha: TINT })), `the tint past x 4096: ${px(4140, 30).join(",")}`);
});
