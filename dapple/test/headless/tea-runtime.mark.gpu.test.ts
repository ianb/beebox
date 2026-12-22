// `teaRun`'s `mark`: a ring around the point, its middle and the rest of the image untouched.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { Canvas, loadImage } from "@napi-rs/canvas";
import type { DrawTools } from "../../src/core/tea.js";
import { toTeaModule } from "../../src/headless/tea-load.js";
import { teaRun } from "../../src/headless/tea-runtime/runner.js";
import { teaRunOptions, tmpDir } from "../helpers.js";

const figure = toTeaModule({
  accepts: { time: "always" },
  size: { width: 200, height: 100 },
  init: () => ({}),
  update: (model: object) => model,
  draw: (d: DrawTools) => [d.background("#ffffff"), d.rect(90, 40, 20, 20, { fill: "#0000ff" })],
});

test("mark rings the point and leaves what is under it visible", async () => {
  const outDir = tmpDir();
  await teaRun(teaRunOptions(figure, { outDir, ticks: 1, every: 1, mark: [100, 50] }));
  const image = await loadImage(readFileSync(join(outDir, "tick-0000.png")));
  const ctx = new Canvas(image.width, image.height).getContext("2d");
  ctx.drawImage(image, 0, 0);
  const at = (x: number, y: number): number[] => [...ctx.getImageData(x, y, 1, 1).data];
  assert.deepEqual(at(100, 50), [0, 0, 255, 255], "the middle is clear");
  // The ring's radius is 8 here (the smallest).
  const [r = 0, g = 255, b = 255] = at(108, 50);
  assert.ok(r > 180 && g < 80 && b < 100, `red on the ring (${r}, ${g}, ${b})`);
  assert.deepEqual(at(20, 20), [255, 255, 255, 255], "elsewhere unchanged");
});
