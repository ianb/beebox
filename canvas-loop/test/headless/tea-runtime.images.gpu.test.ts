// A headless run draws a declared image: the captured frame holds the image's
// pixels where it was placed; a bad image ends the run before `init`.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { loadImage, Canvas } from "@napi-rs/canvas";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import type { View } from "../../src/core/tea.js";
import { teaRunOptions, tmpDir } from "../helpers.js";
import { writePng } from "../images/png-write.js";

/** 4×4: red left half, blue right half; the bottom row half-transparent. */
function quads(): Uint8Array {
  const rgba = new Uint8Array(4 * 4 * 4);
  for (let i = 0; i < 16; i++) rgba.set([...(i % 4 < 2 ? [220, 30, 30] : [30, 60, 220]), i >= 12 ? 128 : 255], i * 4);
  return rgba;
}

async function framePixels(file: string): Promise<(x: number, y: number) => number[]> {
  const image = await loadImage(readFileSync(file));
  const ctx = new Canvas(image.width, image.height).getContext("2d");
  ctx.drawImage(image, 0, 0);
  const { data, width } = ctx.getImageData(0, 0, image.width, image.height);
  return (x, y) => [...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];
}

test("a declared PNG is drawn where v.place puts it, with its own pixels", async () => {
  const bytes = new Uint8Array(writePng({ width: 4, height: 4, rgba: quads() }));
  const sketch = toTeaModule({
    canvas: { width: 20, height: 20 },
    images: { quads: bytes },
    init: () => ({}),
    update: (model: object) => model,
    draw: (v: View) => [v.background("#ffffff"), v.place(v.image("quads"), 8, 6)],
  });
  const outDir = tmpDir();
  const result = await teaRun(teaRunOptions(sketch, { outDir, frames: 1, every: 1 }));
  assert.deepEqual(result.errors, []);
  const at = await framePixels(join(outDir, "frame-0000.png"));
  assert.deepEqual(at(8, 6), [220, 30, 30, 255], "top-left: red");
  assert.deepEqual(at(11, 7), [30, 60, 220, 255], "right half: blue");
  // Half-transparent red over white: (220 + 255) / 2 and so on, within a level of rounding.
  const blended = at(8, 9);
  for (const [k, want] of [238, 143, 143].entries()) assert.ok(Math.abs((blended[k] ?? 0) - want) <= 1, `bottom row blends over white: ${blended.join(",")}`);
  assert.deepEqual(at(7, 6), [255, 255, 255, 255], "outside the image: the background");
});

test("an image that does not decode ends the run before init, in the transcript", async () => {
  let inits = 0;
  const sketch = toTeaModule({
    images: { photo: new Uint8Array([1, 2, 3, 4]) },
    init: () => {
      inits++;
      return {};
    },
    update: (model: object) => model,
    draw: () => null,
  });
  const outDir = tmpDir();
  const result = await teaRun(teaRunOptions(sketch, { outDir, frames: 2, every: 1 }));
  assert.equal(inits, 0);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0] ?? "", /images: SketchUsageError: Sketch API misuse: image "photo" cannot be read: it is not a PNG, WebP, AVIF or JPEG file/);
  const transcript = readFileSync(result.transcriptPath, "utf8");
  assert.match(transcript, /^# canvas-loop transcript/);
  assert.match(transcript, /image "photo" cannot be read/);
});
