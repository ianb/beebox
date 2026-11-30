// The stills build (plan:canvas-loop-tiles, Track 2), on the GPU: a still
// rendered in chunks equals the same still rendered on one surface, before
// encoding, for a diagonal line, a shadow that falls into another chunk and a
// mark cut at the still's edge; an opaque still is written as a WebP with no
// alpha and listed in the manifest; a transparent one is live only with why;
// a still's draw runs under the run's guards.
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, test } from "node:test";
import { Canvas, Image } from "@napi-rs/canvas";
import type { StillsDecl, View } from "../../src/core/tea.js";
import type { GpuHandle } from "../../src/device/open.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import { buildStills, renderStill } from "../../src/headless/stills/build.js";
import { readStillManifest } from "../../src/scene/stills/manifest.js";
import { toTeaModule } from "../../src/headless/tea-load.js";

let gpu: GpuHandle | undefined;
before(async () => {
  gpu = await sharedGpu();
});

const STILLS: StillsDecl = {
  ground: {
    width: 300,
    height: 200,
    draw: (v) => [
      v.rect(0, 0, 300, 200, { fill: "#e6efd9" }),
      v.line(0, 200, 300, 0, { stroke: "#2a6", weight: 5 }),
      // At scale 2 with 128-pixel chunks, the rect sits in one chunk and its shadow falls in the next ones.
      v.rect(52, 52, 10, 10, { fill: "#345", effects: { shadow: { x: 18, y: 14, blur: 4, color: "rgba(0,0,0,0.6)" } } }),
      v.circle(300, 100, 30, { fill: "#c43" }),
    ],
  },
  veil: { width: 40, height: 40, draw: (v) => v.circle(20, 20, 15, { fill: "#888" }) },
};

const module = (stills: StillsDecl): ReturnType<typeof toTeaModule> => toTeaModule({ init: () => ({}), update: (m: object) => m, draw: () => null, stills });

test("a still rendered in chunks equals the same still rendered on one surface", async (t) => {
  if (gpu === undefined) return t.skip("Dawn found no GPU adapter on this machine");
  const stills = module(STILLS).stills ?? {};
  const chunked = await renderStill({ gpu, stills, name: "ground", chunk: 128 });
  const whole = await renderStill({ gpu, stills, name: "ground", chunk: 1024 });
  assert.deepEqual([chunked.canvas.width, chunked.canvas.height], [600, 400]);
  assert.equal(chunked.transparent, 0);
  const a = chunked.canvas.getContext("2d").getImageData(0, 0, 600, 400).data;
  const b = whole.canvas.getContext("2d").getImageData(0, 0, 600, 400).data;
  let differ = 0;
  let worst = 0;
  for (const [i, value] of a.entries()) {
    const d = Math.abs(value - (b[i] ?? 0));
    if (d > 0) differ++;
    worst = Math.max(worst, d);
  }
  assert.ok(worst === 0, `chunked and single-surface differ in ${differ} channels, by up to ${worst}/255`);
  // The shadow reaches past the first chunk (x and y 128 and on), and the circle stops at the still's edge.
  const px = (x: number, y: number): number[] => [...chunked.canvas.getContext("2d").getImageData(x, y, 1, 1).data];
  assert.ok((px(140, 135)[0] ?? 255) < 200, "the shadow, in the second chunk");
  assert.deepEqual(px(599, 200).slice(0, 3), [204, 68, 51], "the circle, cut at the edge");
});

test("buildStills writes an opaque still as a WebP without alpha, a transparent one as live only, and the manifest", async (t) => {
  if (gpu === undefined) return t.skip("Dawn found no GPU adapter on this machine");
  const dir = join(await mkdtemp(join(tmpdir(), "stills-build-")), "set");
  const lines: string[] = [];
  const manifest = await buildStills({ module: module(STILLS), dir, progress: (line) => lines.push(line) });
  assert.deepEqual(manifest.stills["ground"], { built: true, width: 600, height: 400, scale: 2, file: "ground.webp" });
  const veil = manifest.stills["veil"];
  assert.ok(veil?.built === false);
  assert.match(veil.why, /^\d+\.\d% of pixels are transparent \(\d+ of 6400\); paint every pixel/u);
  assert.deepEqual(readStillManifest(await readFile(join(dir, "manifest.json"), "utf8")), manifest);
  assert.deepEqual((await readdir(dir)).toSorted(), ["ground.webp", "manifest.json"]);
  const webp = await readFile(join(dir, "ground.webp"));
  assert.equal(webp.subarray(8, 12).toString("latin1"), "WEBP");
  assert.equal(webp.includes("ALPH"), false, "no alpha chunk");
  const image = new Image();
  image.src = webp;
  await image.decode();
  assert.deepEqual([image.width, image.height], [600, 400]);
  assert.equal(lines.length, 2);
  assert.match(lines[0] ?? "", /^ground: 600×400 texels, \d+ bytes, \d+ ms$/u);
  assert.match(lines[1] ?? "", /^veil: live only, 80×80 texels, \d+ ms: /u);
});

test("a still's draw runs under the run's guards", async (t) => {
  if (gpu === undefined) return t.skip("Dawn found no GPU adapter on this machine");
  const stills = module({ noisy: { width: 10, height: 10, draw: (v) => v.rect(0, 0, 10, 10, { fill: `hsl(${Math.random() * 360}, 50%, 50%)` }) } }).stills ?? {};
  await assert.rejects(renderStill({ gpu, stills, name: "noisy" }), /Math\.random/u);
});

test("a still that places a declared image builds with the image", async (t) => {
  if (gpu === undefined) return t.skip("Dawn found no GPU adapter on this machine");
  const photo = new Canvas(8, 8);
  const ctx = photo.getContext("2d");
  ctx.fillStyle = "#2050c0";
  ctx.fillRect(0, 0, 8, 8);
  const png = new Uint8Array(await photo.encode("png"));
  const loaded = toTeaModule({ init: () => ({}), update: (m: object) => m, draw: () => null, images: { photo: png }, stills: { tiled: { width: 16, height: 8, scale: 1, draw: (v: View) => [v.place(v.image("photo"), 0, 0), v.place(v.image("photo"), 8, 0)] } } });
  const dir = join(await mkdtemp(join(tmpdir(), "stills-image-")), "set");
  const manifest = await buildStills({ module: loaded, dir });
  assert.deepEqual(manifest.stills["tiled"], { built: true, width: 16, height: 8, scale: 1, file: "tiled.webp" });
});
