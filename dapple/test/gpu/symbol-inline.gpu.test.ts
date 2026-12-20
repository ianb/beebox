// What docs/draw-symbols.md#the-same-art-inline says, held to: a symbol is
// not pixel-identical to the same nodes inline. Its place rounds to whole
// device pixels, its slanted edges are sampled at four points a pixel, and
// its layer rounds text by at most 1 in 255. Measurements: EXPERIMENTS.md,
// "A symbol against the same nodes inline".
import assert from "node:assert/strict";
import { join } from "node:path";
import { test } from "node:test";
import { Canvas, loadImage } from "@napi-rs/canvas";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { teaRunOptions, tmpDir } from "../helpers.js";

type Art = (d: DrawTools) => Drawing;
type Place = readonly [number, number];

async function render(draw: Art): Promise<Uint8ClampedArray> {
  const dir = tmpDir();
  const module = toTeaModule({ size: { width: 260, height: 80 }, draw: (d: DrawTools) => [d.background("#f4f1ea"), draw(d)] });
  await teaRun(teaRunOptions(module, { outDir: dir }));
  const image = await loadImage(join(dir, "input-0000.png"));
  const canvas = new Canvas(image.width, image.height);
  const ctx = canvas.getContext("2d");
  ctx.drawImage(image, 0, 0);
  return ctx.getImageData(0, 0, image.width, image.height).data;
}

const inline = (art: Art, at: Place): Promise<Uint8ClampedArray> => render((d) => d.group({ translate: at }, art(d)));
const inSymbol = (art: Art, at: Place): Promise<Uint8ClampedArray> => render((d) => d.use(d.symbol({ key: "art" }, () => art(d)), ...at));

/** Pixels with any channel different, and the largest channel difference. */
function differ(a: Uint8ClampedArray, b: Uint8ClampedArray): { pixels: number; max: number } {
  let pixels = 0;
  let max = 0;
  for (let i = 0; i < a.length; i += 4) {
    let d = 0;
    for (let c = 0; c < 4; c += 1) d = Math.max(d, Math.abs((a[i + c] ?? 0) - (b[i + c] ?? 0)));
    if (d > 0) pixels += 1;
    max = Math.max(max, d);
  }
  return { pixels, max };
}

const rect: Art = (d) => d.rect(0, 0, 60, 30, { fill: "#2a9d8f" });
const circle: Art = (d) => d.circle(30, 20, 14, { fill: "#e76f51" });
const label: Art = (d) => d.text("Static label 123", { x: 0, y: 0 }, { fontSize: 16, fill: "#222" });

test("on whole pixels a symbol's grid-aligned fill is the inline fill, its text is within 1 in 255, and a curved edge differs", async () => {
  assert.deepEqual(differ(await inline(rect, [20, 20]), await inSymbol(rect, [20, 20])), { pixels: 0, max: 0 });
  const text = differ(await inline(label, [20, 20]), await inSymbol(label, [20, 20]));
  assert.ok(text.max <= 1, `text differs by at most 1 in 255 (got ${text.max} over ${text.pixels} pixels)`);
  const round = differ(await inline(circle, [20, 20]), await inSymbol(circle, [20, 20]));
  assert.ok(round.pixels > 0 && round.pixels < 200 && round.max <= 96, `a circle's edge differs, within the parity limit (got ${round.pixels} pixels, max ${round.max})`);
});

test("a use rounds its place to whole device pixels; inline art keeps the fraction", async () => {
  const art: Art = (d) => [rect(d), circle(d), label(d)];
  assert.deepEqual(differ(await inSymbol(art, [20.3, 20.7]), await inSymbol(art, [20, 21])), { pixels: 0, max: 0 });
  assert.ok(differ(await inline(art, [20.3, 20.7]), await inline(art, [20, 21])).pixels > 100, "inline art at a fraction is antialiased differently");
  assert.ok(differ(await inline(art, [20.3, 20.7]), await inSymbol(art, [20.3, 20.7])).max > 8, "so the two differ visibly at a fraction");
});
