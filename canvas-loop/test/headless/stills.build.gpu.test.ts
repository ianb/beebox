// The stills build (plan:canvas-loop-tiles, Track 2; tiles,
// plan:canvas-loop-tiles-phase2.subplan, Track 1), on the GPU: a still's tiles
// stitched back equal the same level drawn on one surface, before encoding,
// for a stroke and a shadow that cross tile and chunk edges, and each tile's
// overlap texel is its neighbor's first; the built WebP tiles of a two-level
// still stitched back equal a live render within the encoding's error; a
// mixed build publishes the opaque still's tiles and nothing of the
// transparent one; a fractional edge builds; a still's draw runs under the
// run's guards; the still's placement is drawn inline only when plain, and a
// still holding pictures that raster (a shadow) across chunk edges builds
// equal to the live drawing.
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { before, test } from "node:test";
import { Canvas, Image } from "@napi-rs/canvas";
import type { Drawing, StillView, StillsDecl, View } from "../../src/core/tea.js";
import type { Scene } from "../../src/scene/nodes.js";
import type { GpuHandle } from "../../src/device/open.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import { buildStills, inlineStill, renderStill } from "../../src/headless/stills/build.js";
import type { StillTile } from "../../src/headless/stills/build.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import { stillLevels } from "../../src/scene/stills/decl.js";
import { readStillManifest } from "../../src/scene/stills/manifest.js";
import { toTeaModule } from "../../src/headless/tea-load.js";

let gpu: GpuHandle | undefined;
before(async () => {
  gpu = await sharedGpu();
});

const ground = (scale: number): StillsDecl[string] => ({
  width: 300,
  height: 200,
  scale,
  draw: (v) => [
    v.rect(0, 0, 300, 200, { fill: "#e6efd9" }),
    // Crosses x = 512 texels (128 units at scale 4, 256 at scale 2) and both diagonals of the still.
    v.line(0, 200, 300, 0, { stroke: "#2a6", weight: 5 }),
    v.line(100, 10, 280, 190, { stroke: "#123", weight: 2 }),
    // At scale 4 the rect straddles texel 512 on both axes and its shadow falls past it.
    v.rect(120, 120, 10, 10, { fill: "#345", effects: { shadow: { x: 18, y: 14, blur: 4, color: "rgba(0,0,0,0.6)" } } }),
    v.circle(300, 100, 30, { fill: "#c43" }),
  ],
});

const STILLS: StillsDecl = {
  ground: ground(2),
  veil: { width: 40, height: 40, draw: (v) => v.circle(20, 20, 15, { fill: "#888" }) },
};

const module = (stills: StillsDecl): ReturnType<typeof toTeaModule> => toTeaModule({ init: () => ({}), update: (m: object) => m, draw: () => null, stills });

/** Level `k`'s tiles pasted into one RGBA raster, each tile at its origin; checks each overlap texel against what is already there or comes later. */
function stitch(tiles: readonly StillTile[], level: { k: number; width: number; height: number }): Uint8ClampedArray {
  const out = new Uint8ClampedArray(level.width * level.height * 4);
  for (const t of tiles.filter((x) => x.k === level.k)) {
    for (let y = 0; y < t.height; y++) out.set(t.data.subarray(y * t.width * 4, (y + 1) * t.width * 4), ((t.row * 512 + y) * level.width + t.col * 512) * 4);
  }
  return out;
}

/** The still placed at level `k`'s scale on one surface the size of the level: the live drawing. */
async function live(handle: GpuHandle, a: { stills: StillsDecl; name: string; k: number }): Promise<Uint8Array> {
  const decl = a.stills[a.name];
  assert.ok(decl?.scale !== undefined);
  const level = stillLevels({ ...decl, scale: decl.scale })[a.k];
  assert.ok(level !== undefined);
  const recorder = new SceneRecorder({ width: level.width, height: level.height }, { stills: a.stills, colors: handle.colors });
  const rec = recorder.record((v) => v.at({ matrix: [level.scale, 0, 0, level.scale, 0, 0] }, v.place(v.still(a.name), 0, 0)));
  const renderer = new GpuRenderer(handle);
  try {
    return (await renderer.render({ ...rec.scene, width: level.width, height: level.height }, 1)).data;
  } finally {
    renderer.destroy();
  }
}

const worst = (a: ArrayLike<number>, b: ArrayLike<number>): { worst: number; mean: number } => {
  let most = 0;
  let sum = 0;
  for (const [i, value] of Array.from(a).entries()) {
    const d = Math.abs(value - (b[i] ?? 0));
    most = Math.max(most, d);
    sum += d;
  }
  return { worst: most, mean: sum / a.length };
};

test("a still's tiles stitched back equal the level drawn on one surface, at any chunk size; each overlap texel is the neighbor's first", async (t) => {
  const handle = gpu;
  if (handle === undefined) return t.skip("Dawn found no GPU adapter on this machine");
  const stills = module({ ground: ground(4) }).stills ?? {};
  const levels = stillLevels({ width: 300, height: 200, scale: 4 });
  assert.deepEqual(levels.map((l) => [l.width, l.height, l.cols, l.rows]), [[1200, 800, 3, 2], [600, 400, 2, 1], [300, 200, 1, 1]]);
  const by = async (chunk: number): Promise<StillTile[]> => {
    const tiles: StillTile[] = [];
    const drawn = await renderStill({ gpu: handle, stills, name: "ground", chunk, onTile: (tile) => void tiles.push(tile) });
    assert.equal(drawn.transparent, undefined);
    return tiles;
  };
  const small = await by(512);
  const big = await by(1024);
  assert.equal(small.length, 6 + 2 + 1);
  assert.deepEqual(small.map((x) => [x.k, x.col, x.row, x.width, x.height]).toSorted(), big.map((x) => [x.k, x.col, x.row, x.width, x.height]).toSorted());
  assert.deepEqual(small.find((x) => x.k === 0 && x.col === 0 && x.row === 0)?.width, 513, "a tile with a right neighbor carries its first column");
  for (const level of levels) {
    const whole = await live(handle, { stills, name: "ground", k: level.k });
    for (const tiles of [small, big]) {
      const diff = worst(stitch(tiles, level), whole);
      assert.equal(diff.worst, 0, `level ${String(level.k)}: stitched tiles and one surface differ by up to ${String(diff.worst)}/255`);
    }
  }
  // Overlap: tile (0, 0)'s last column is tile (1, 0)'s first, and its last row is tile (0, 1)'s first.
  const tile = (col: number, row: number): StillTile => small.find((x) => x.k === 0 && x.col === col && x.row === row) ?? assert.fail("no tile");
  const px = (x: StillTile, at: { x: number; y: number }): number[] => [...x.data.subarray((at.y * x.width + at.x) * 4, (at.y * x.width + at.x) * 4 + 4)];
  for (let y = 0; y < 512; y += 7) assert.deepEqual(px(tile(0, 0), { x: 512, y }), px(tile(1, 0), { x: 0, y }));
  for (let x = 0; x < 512; x += 7) assert.deepEqual(px(tile(0, 0), { x, y: 512 }), px(tile(0, 1), { x, y: 0 }));
  // The shadow reaches past texel 512 on both axes: the second tile of each axis holds it.
  assert.ok((px(tile(1, 1), { x: 560 - 512, y: 545 - 512 })[0] ?? 255) < 200, "the shadow, in tile (1, 1)");
});

test("a two-level still's WebP tiles stitched back equal the live drawing within the encoding's error; a mixed build publishes only the opaque still", async (t) => {
  if (gpu === undefined) return t.skip("Dawn found no GPU adapter on this machine");
  const dir = join(await mkdtemp(join(tmpdir(), "stills-build-")), "set");
  const lines: string[] = [];
  const loaded = module(STILLS);
  const manifest = await buildStills({ module: loaded, dir, progress: (line) => lines.push(line) });
  assert.deepEqual(manifest.stills["ground"], { built: true, width: 600, height: 400, scale: 2, tile: 512, levels: 2, dir: "ground" });
  const veil = manifest.stills["veil"];
  assert.ok(veil?.built === false);
  assert.match(veil.why, /^\d+\.\d% of pixels are transparent \(\d+ of 6400\); paint every pixel/u);
  assert.deepEqual(readStillManifest(await readFile(join(dir, "manifest.json"), "utf8")), manifest);
  assert.deepEqual((await readdir(dir, { recursive: true })).toSorted(), ["ground", "ground/0", "ground/0/0-0.webp", "ground/0/1-0.webp", "ground/1", "ground/1/0-0.webp", "manifest.json"]);
  assert.equal(lines.length, 2);
  assert.match(lines[0] ?? "", /^ground: 600×400 texels in 2 levels, 3 tiles, \d+ bytes, \d+ ms$/u);
  assert.match(lines[1] ?? "", /^veil: live only, 80×80 texels, \d+ ms: /u);
  const decoded: StillTile[] = [];
  for (const [k, col, w, h] of [[0, 0, 513, 400], [0, 1, 88, 400], [1, 0, 300, 200]] as const) {
    const webp = await readFile(join(dir, "ground", String(k), `${String(col)}-0.webp`));
    assert.equal(webp.subarray(8, 12).toString("latin1"), "WEBP");
    assert.equal(webp.includes("ALPH"), false, "no alpha chunk");
    const image = new Image();
    image.src = webp;
    await image.decode();
    assert.deepEqual([image.width, image.height], [w, h]);
    const canvas = new Canvas(w, h);
    canvas.getContext("2d").drawImage(image, 0, 0);
    decoded.push({ k, col, row: 0, width: w, height: h, data: canvas.getContext("2d").getImageData(0, 0, w, h).data });
  }
  for (const level of stillLevels({ width: 300, height: 200, scale: 2 })) {
    const diff = worst(stitch(decoded, level), await live(gpu, { stills: loaded.stills ?? {}, name: "ground", k: level.k }));
    assert.ok(diff.mean < 1.5 && diff.worst < 64, `level ${String(level.k)}: WebP tiles differ from live by ${diff.mean.toFixed(2)} on average, ${String(diff.worst)} at most`);
  }
});

test("a fractional edge builds: only texels wholly inside the declared rectangle must be opaque, and a cut texel shows the still's color", async (t) => {
  if (gpu === undefined) return t.skip("Dawn found no GPU adapter on this machine");
  const dir = join(await mkdtemp(join(tmpdir(), "stills-edge-")), "set");
  const manifest = await buildStills({ module: module({ edge: { width: 1025, height: 10, scale: 1, draw: (v) => v.rect(0, 0, 1025, 10, { fill: "#2050c0" }) } }), dir });
  assert.deepEqual(manifest.stills["edge"], { built: true, width: 1025, height: 10, scale: 1, tile: 512, levels: 3, dir: "edge" });
  // Level 1 is 512.5 units of texels: its last texel is half inside, and shows the fill.
  const image = new Image();
  image.src = await readFile(join(dir, "edge", "1", "1-0.webp"));
  await image.decode();
  const canvas = new Canvas(image.width, image.height);
  canvas.getContext("2d").drawImage(image, 0, 0);
  const [r, g, b] = canvas.getContext("2d").getImageData(0, 0, 1, 1).data;
  assert.deepEqual([image.width, image.height], [1, 5]);
  assert.ok(Math.abs((r ?? 0) - 0x20) < 12 && Math.abs((g ?? 0) - 0x50) < 12 && Math.abs((b ?? 0) - 0xc0) < 12, `the cut texel is the fill, got ${String([r, g, b])}`);
});

test("a still with no texel wholly inside its rectangle stays live; transparent texels are counted once across chunk overlaps", async (t) => {
  if (gpu === undefined) return t.skip("Dawn found no GPU adapter on this machine");
  const dir = join(await mkdtemp(join(tmpdir(), "stills-narrow-")), "set");
  const manifest = await buildStills({ module: module({ narrow: { width: 0.5, height: 100, scale: 1, draw: () => null }, wide: { width: 1025, height: 1, scale: 1, draw: () => null } }), dir });
  assert.deepEqual(manifest.stills["narrow"], { built: false, why: "no texel lies wholly inside its rectangle at scale 1; raise scale or widen the still to build an image" });
  const wide = manifest.stills["wide"];
  assert.ok(wide?.built === false);
  assert.match(wide.why, /^100\.0% of pixels are transparent \(1025 of 1025\)/u);
  assert.deepEqual(await readdir(dir), ["manifest.json"]);
});

test("a still's draw runs under the run's guards", async (t) => {
  if (gpu === undefined) return t.skip("Dawn found no GPU adapter on this machine");
  const stills = module({ noisy: { width: 10, height: 10, draw: (v) => v.rect(0, 0, 10, 10, { fill: `hsl(${Math.random() * 360}, 50%, 50%)` }) } }).stills ?? {};
  await assert.rejects(renderStill({ gpu, stills, name: "noisy", onTile: () => {} }), /Math\.random/u);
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
  assert.deepEqual(manifest.stills["tiled"], { built: true, width: 16, height: 8, scale: 1, tile: 512, levels: 1, dir: "tiled" });
});

test("the still's placement is drawn inline only when that draws the same pixels: plain, at the origin, no background of its own, nothing reading its surroundings", () => {
  const rect = (v: StillView): Drawing => v.rect(0, 0, 10, 10, { fill: "#123" });
  const stills: StillsDecl = {
    g: { width: 10, height: 10, draw: rect },
    bg: { width: 10, height: 10, draw: (v) => [v.background("#456"), rect(v)] },
    nested: { width: 10, height: 10, draw: (v) => v.place(v.picture({ key: "p", width: 10, height: 10 }, () => [v.background("#456"), rect(v)]), 0, 0) },
    wash: { width: 10, height: 10, draw: (v) => v.group({ effects: { wash: { bleed: 1 } } }, rect(v)) },
  };
  const rec = (name: string, opts?: { opacity?: number; at?: number; shift?: number }): Scene =>
    new SceneRecorder({ width: 20, height: 20 }, { stills }).record((v) => v.at({ matrix: [2, 0, 0, 2, opts?.shift ?? 0, 0] }, v.place(v.still(name), opts?.at ?? 0, 0, opts?.opacity === undefined ? undefined : { opacity: opts.opacity }))).scene;
  const inner = (scene: Scene): string | undefined => {
    const top = scene.children[0];
    return top?.kind === "at" ? top.children[0]?.kind : top?.kind;
  };
  assert.equal(inner(inlineStill(rec("g"))), "at", "plain: the placement becomes its body");
  assert.equal(inner(inlineStill(rec("nested"))), "at", "a background inside a placed picture is that picture's own");
  assert.equal(inner(inlineStill(rec("g", { opacity: 0.5 }))), "place", "opacity: kept");
  assert.equal(inner(inlineStill(rec("g", { at: 3 }))), "place", "moved: kept");
  assert.equal(inner(inlineStill(rec("g", { shift: 0.5 }))), "place", "a fractional chunk translation: kept");
  assert.equal(inner(inlineStill(rec("bg"))), "place", "its own background paints relative to the picture: kept");
  assert.equal(inner(inlineStill(rec("wash"))), "place", "a wash reads past the chunk: kept");
  const other = new SceneRecorder({ width: 20, height: 20 }).record((v) => v.at({ matrix: [1, 0, 0, 1, 0, 0] }, v.place(v.picture({ key: "p", width: 10, height: 10 }, () => v.rect(0, 0, 10, 10, { fill: "#123" })), 0, 0)));
  assert.equal(inner(inlineStill(other.scene)), "place", "not a still: kept");
});

test("a still holding pictures that raster (a shadow) across chunk edges builds equal to the live drawing", async (t) => {
  const handle = gpu;
  if (handle === undefined) return t.skip("Dawn found no GPU adapter on this machine");
  // Four 150-unit pictures with shadows, at scale 4 crossing texel 512 and the 512-texel raster tiles both ways.
  const draw = (v: StillView): Drawing => [
    v.rect(0, 0, 300, 200, { fill: "#e6efd9" }),
    ...[0, 1, 2, 3].map((i) => v.place(v.picture({ key: "tree", deps: [i], width: 150, height: 100 }, () => [v.circle(60 + i * 5, 50, 30, { fill: "#2a6", stroke: "#123", weight: 3, effects: { shadow: { x: 6, y: 5, blur: 5, color: "rgba(0,0,0,0.5)" } } })]), (i % 2) * 140, Math.floor(i / 2) * 95)),
  ];
  const stills = module({ trees: { width: 300, height: 200, scale: 4, draw } }).stills ?? {};
  const tiles: StillTile[] = [];
  await renderStill({ gpu: handle, stills, name: "trees", onTile: (tile) => void tiles.push(tile) });
  for (const level of stillLevels({ width: 300, height: 200, scale: 4 })) {
    const diff = worst(stitch(tiles, level), await live(handle, { stills, name: "trees", k: level.k }));
    assert.ok(diff.worst <= 2, `level ${String(level.k)}: stitched tiles and the live drawing differ by up to ${String(diff.worst)}/255 (mean ${diff.mean.toFixed(4)})`);
  }
});

test("a raster tile side that is not a whole number of at least 64 device px is refused, not a grid that draws nothing", (t) => {
  const handle = gpu;
  if (handle === undefined) return t.skip("Dawn found no GPU adapter on this machine");
  for (const rasterTile of [0, 32, 100.5, Number.NaN]) assert.throws(() => new GpuRenderer(handle, { rasterTile }), /rasterTile is a whole number of device px, at least 64/u);
});
