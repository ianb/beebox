// Kept picture rasters and clips, run by renderer.gpu.test.ts: memory stays
// inside the raster budget, a walk cycle's poses are drawn once, a picture
// that reads its surroundings draws as one layer, a tile placed twice in a
// frame is drawn once, and a clip to a path whose contours overlap keeps
// winding coverage.
import assert from "node:assert/strict";
import type { PathCommand, Vec2 } from "../../src/core/paint.js";
import type { Drawing, View } from "../../src/core/tea.js";
import type { GpuHandle } from "../../src/device/open.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import type { Pixels } from "../../src/gpu/renderer.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import { emit } from "../../src/core/motion/emit.js";
import { alphaAt, renderOnce, rgbaAt } from "./render.js";

function maxDiff(a: Uint8Array, b: Uint8Array): number {
  let most = 0;
  for (const [i, x] of a.entries()) most = Math.max(most, Math.abs(x - (b[i] ?? 0)));
  return most;
}

/** A picture whose size grows every frame: idle versions' textures stay within the 32 MB idle budget, the oldest destroyed first. */
export async function rasterMemory(handle: GpuHandle): Promise<void> {
  const size = { width: 1000, height: 1000 };
  const rec = new SceneRecorder(size);
  const renderer = new GpuRenderer(handle, { meshes: false });
  try {
    let most = 0;
    for (let f = 0; f < 8; f++) {
      const scene = rec.record((v) => v.place(v.picture({ key: "grow", width: 800 + f * 10, height: 800 }, () => v.rect(0, 0, 800 + f * 10, 800, { fill: "#3a6a9a" })), 10, 10)).scene;
      await renderer.render(scene, 2);
      most = Math.max(most, renderer.held.tileBytes);
    }
    const tile = (800 + 7 * 10) * 2 * 800 * 2 * 4;
    assert.ok(most <= 32 * 1024 * 1024 + 2 * tile, `kept raster bytes (most ${most}) stay within the idle budget and two live tiles`);
    assert.ok(renderer.held.tiles < 8, `old versions' tiles are destroyed (${renderer.held.tiles} kept)`);
  } finally {
    renderer.destroy();
  }
}

/** A walk cycle: four poses, each shown three frames in turn, are drawn once each; when a pose comes back its tile is reused. */
export async function poseCycleReuse(handle: GpuHandle): Promise<void> {
  const rec = new SceneRecorder({ width: 200, height: 100 });
  const renderer = new GpuRenderer(handle, { meshes: false });
  try {
    let drawn = 0;
    for (let f = 0; f < 36; f++) {
      const pose = Math.floor(f / 3) % 4;
      const scene = rec.record((v) => v.place(v.picture({ key: "walker", width: 40, height: 60, deps: [pose] }, () => v.rect(pose * 5, 0, 20, 60, { fill: "#8a4f9a" })), 20 + f, 20)).scene;
      await renderer.render(scene, 1);
      drawn += renderer.stats.tilesDrawn;
    }
    assert.equal(drawn, 4, "one tile per pose, over three cycles");
  } finally {
    renderer.destroy();
  }
}

/** A smudge crossing the tile edge (x = 2048) carries paint across it: the picture draws as one layer, as the group does. */
export async function smudgeAcrossTiles(handle: GpuHandle): Promise<void> {
  const size = { width: 2200, height: 80 };
  const body = (v: View): Drawing => {
    const out: Drawing[] = [];
    for (let x = 1900; x < 2200; x += 40) out.push(v.rect(x, 0, 20, 80, { fill: x % 80 === 20 ? "#c84a3a" : "#3a6a9a" }));
    out.push(v.curve([[1960, 40], [2050, 44], [2150, 38]], false, { stroke: "#000", weight: 18, brush: "smudge", gesture: { pressure: "even", wobble: 0 } }));
    return out;
  };
  const placed = await renderOnce(handle, { size, draw: (v) => v.place(v.picture({ key: "smudged", width: 2200, height: 80 }, () => body(v)), 0, 0) });
  const group = await renderOnce(handle, { size, draw: (v) => v.group({}, body(v)) });
  const most = maxDiff(placed.data, group.data);
  assert.ok(most <= 1, `a placed picture smudged across the tile edge matches the group (largest difference ${most})`);
}

/** A picture placed twice in a frame, cold, draws its tile once and keeps one texture. */
export async function tilePlacedTwice(handle: GpuHandle): Promise<void> {
  const renderer = new GpuRenderer(handle, { meshes: false });
  try {
    const rec = new SceneRecorder({ width: 200, height: 100 });
    const scene = rec.record((v) => {
      const pic = v.picture({ key: "twice", width: 40, height: 40 }, () => v.circle(20, 20, 18, { fill: "#e0b02a" }));
      return [
        v.place(pic, 10, 10),
        v.place(pic, 120, 30),
      ];
    }).scene;
    await renderer.render(scene, 1);
    assert.equal(renderer.stats.tilesDrawn, 1, "the shared tile is drawn once");
    assert.equal(renderer.held.tiles, 1, "one tile is kept");
  } finally {
    renderer.destroy();
  }
}

/** One path of two identical contours clips by winding (as its outline once), not by summed area. */
export async function overlappingContourClip(handle: GpuHandle): Promise<void> {
  const size = { width: 120, height: 90 };
  const pts: Vec2[] = Array.from({ length: 24 }, (_, i): Vec2 => [60 + 37.3 * Math.cos((i * Math.PI) / 12), 45 + 31.7 * Math.sin((i * Math.PI) / 12)]);
  const contour = (): PathCommand[] => [["move", ...(pts[0] ?? [0, 0])], ...pts.slice(1).map((p): PathCommand => ["line", ...p]), ["close"]];
  const clipped = (path: PathCommand[]) => (v: View): Drawing => {
    return [
      v.background("#ffffff"),
      v.clip(path, v.rect(0, 0, 120, 90, { fill: "#000000" })),
    ];
  };
  const once = await renderOnce(handle, { size, draw: clipped(contour()) });
  const twice = await renderOnce(handle, { size, draw: clipped([...contour(), ...contour()]) });
  const most = maxDiff(once.data, twice.data);
  assert.ok(most <= 2, `a doubled contour clips as the contour once (largest difference ${most})`);
}

/** A wide picture that reads its surroundings, placed far left: its one layer covers what can be seen of it, wherever that lies in the picture. */
export async function wideReadingPicture(handle: GpuHandle): Promise<void> {
  const size = { width: 400, height: 100 };
  const body = (v: View): Drawing => {
    return [
      v.curve([[100, 50], [300, 50]], false, { stroke: "#000", weight: 18, brush: "smudge", gesture: { pressure: "even", wobble: 0 } }),
      v.rect(9000, 20, 100, 60, { fill: "#c84a3a" }),
    ];
  };
  const placed = await renderOnce(handle, { size, draw: (v) => v.place(v.picture({ key: "wide", width: 10000, height: 100 }, () => body(v)), -9000, 0) });
  const group = await renderOnce(handle, { size, draw: (v) => v.at({ translate: [-9000, 0] }, v.group({}, body(v))) });
  assert.equal(placed.data[(50 * 400 + 50) * 4 + 3], 255, "the rect at picture x 9000 shows at canvas x 0..100");
  const most = maxDiff(placed.data, group.data);
  assert.ok(most <= 1, `the placed wide picture matches the group (largest difference ${most})`);
}

/** Draft 2.6 for every placement: `pixels` images and pictures inside a lit group snap to whole device pixels too. */
export async function everyPlacementSnaps(handle: GpuHandle): Promise<void> {
  const size = { width: 120, height: 80 };
  const image = (v: View): ReturnType<View["pixels"]> => v.pixels({ key: "ramp", width: 4, height: 2 }, (im) => {
    for (let i = 0; i < 8; i++) im.data.set([i * 30, 255 - i * 30, 90, 255], i * 4);
  });
  const px = (x: number, y: number) => (v: View): Drawing => v.place(image(v), x, y);
  assert.ok(Buffer.from((await renderOnce(handle, { size, draw: px(10.3, 5.6), ratio: 2 })).data).equals(Buffer.from((await renderOnce(handle, { size, draw: px(10.5, 5.5), ratio: 2 })).data)), "a pixels image at a sub-pixel position draws at the snapped device position");
  const lit = (x: number, y: number) => (v: View): Drawing => v.group({ lighting: { ambient: "#404040" } }, [
    v.light({ kind: "point", at: [60, 40], height: 50, energy: 2 }),
    v.place(v.picture({ key: "lit", width: 40, height: 30 }, () => v.rect(0, 0, 40, 30, { fill: "#d8c890" })), x, y),
  ]);
  assert.ok(Buffer.from((await renderOnce(handle, { size, draw: lit(20.3, 10.6) })).data).equals(Buffer.from((await renderOnce(handle, { size, draw: lit(20, 11) })).data)), "a picture in a lit group at a sub-pixel position draws at the snapped device position");
}

/** 300 placements of a picture of `body`, each moved by (dx, dy); the second frame's bytes and draw count. */
async function placedDots(handle: GpuHandle, dot: { body: (v: View) => Drawing; dx: number; dy: number; ratio?: number }): Promise<{ data: Uint8Array; draws: number }> {
  const renderer = new GpuRenderer(handle, { meshes: false });
  try {
    const scene = new SceneRecorder({ width: 200, height: 160 }).record((v) => {
      const pic = v.picture({ key: "dot" }, () => dot.body(v));
      return [v.background("#ffffff"), ...Array.from({ length: 300 }, (_, i) => v.place(pic, 6 + (i % 20) * 9 + dot.dx, 6 + Math.floor(i / 20) * 9 + dot.dy, { opacity: 0.5 + (i % 5) / 10 }))];
    }).scene;
    // The first frame also draws the tile; the second only composites it.
    await renderer.render(scene, dot.ratio ?? 1);
    const px = await renderer.render(scene, dot.ratio ?? 1);
    return { data: px.data, draws: renderer.stats.draws };
  } finally {
    renderer.destroy();
  }
}

/** A picture drawn across its origin (or across x = 2048) is one tile: its placements batch, with the bytes of the same dot drawn inside the first tile. */
export async function originCrossingBatches(handle: GpuHandle): Promise<void> {
  const inside = await placedDots(handle, { body: (v) => v.circle(4, 4, 3, { fill: "#204080" }), dx: -4, dy: -4 });
  assert.ok(inside.draws <= 2, `a dot inside its first tile: ${inside.draws} draws`);
  for (const [what, cx, cy] of [["across its origin", 0, 0], ["across x = 2048", 2048, 4]] as const) {
    const got = await placedDots(handle, { body: (v) => v.circle(cx, cy, 3, { fill: "#204080" }), dx: -cx, dy: -cy });
    assert.ok(got.draws <= 2, `a dot ${what}: ${got.draws} draws`);
    assert.ok(Buffer.from(got.data).equals(Buffer.from(inside.data)), `a dot ${what} draws the same bytes`);
  }
  // A blur's lowered raster reaches a device pixel or two past `versionReach`: the grid's margin holds it, centered or not, at ratios 1 and 2.
  for (const ratio of [1, 2]) {
    for (const [cx, cy] of [[0, 0], [20, 20]] as const) {
      const blurred = await placedDots(handle, { body: (v) => v.circle(cx, cy, 3, { fill: "#204080", effects: { blur: 2 } }), dx: -cx, dy: -cy, ratio });
      assert.ok(blurred.draws <= 2, `a blurred dot at (${cx}, ${cy}), ratio ${ratio}: ${blurred.draws} draws`);
    }
  }
}

/** The docs' spark recipe (facts/motion.yaml `emit`): one batch, and each particle shows at its closed-form position, as bright as its opacity says. */
export async function emitSparksBatch(handle: GpuHandle): Promise<void> {
  const size = { width: 320, height: 240 };
  const sparks = emit({ seed: 1, from: [160, 150], burst: 40, start: 0, life: [0.4, 0.8], speed: [80, 200], gravity: [0, 300] }, 0.25);
  assert.ok(sparks.length > 20, `${sparks.length} sparks alive`);
  const renderer = new GpuRenderer(handle, { meshes: false });
  try {
    const scene = new SceneRecorder(size).record((v) => {
      const spark = v.picture({ key: "spark" }, () => v.circle(0, 0, 3, { fill: "#ffb703" }));
      return [v.background("#102030"), ...sparks.map((p) => v.place(spark, p.x, p.y, { opacity: 1 - p.u }))];
    }).scene;
    await renderer.render(scene, 1);
    const px = await renderer.render(scene, 1);
    assert.ok(renderer.stats.draws <= 2, `40 sparks: ${renderer.stats.draws} draws`);
    const bg = 0x10;
    for (const p of sparks) {
      const at = [Math.round(p.x), Math.round(p.y)] as const;
      if (at[0] < 0 || at[1] < 0 || at[0] >= size.width || at[1] >= size.height) continue;
      const red = rgbaAt(px, at)[0] ?? 0;
      assert.ok(red - bg >= 0.5 * (1 - p.u) * (0xff - bg), `spark ${p.id} at (${at.join(", ")}), opacity ${(1 - p.u).toFixed(2)}: red ${red}`);
    }
  } finally {
    renderer.destroy();
  }
}

/** A reading picture keeps the origin grid: on a 6,400 px canvas a shifted grid would need 5 tiles (10,240 px, past the 8,192 limit) where the origin grid needs 4. */
export async function wideReadingKeepsGrid(handle: GpuHandle): Promise<void> {
  const size = { width: 6400, height: 40 };
  const body = (v: View): Drawing => [
    v.rect(100, 4, 40, 32, { fill: "#c84a3a" }),
    v.curve([[100, 20], [2600, 22], [5100, 18]], false, { stroke: "#000", weight: 10, brush: "smudge", gesture: { pressure: "even", wobble: 0 } }),
  ];
  const placed = await renderOnce(handle, { size, draw: (v) => v.place(v.picture({ key: "wide-smudge" }, () => body(v)), 0, 0) });
  const group = await renderOnce(handle, { size, draw: (v) => v.group({}, body(v)) });
  const most = maxDiff(placed.data, group.data);
  assert.ok(most <= 1, `the placed picture matches the group (largest difference ${most})`);
}

/** A sized picture holding an arc at a huge finite start angle and a dot renders: its reach (on every placement now) returns. */
export async function hugeArcStart(handle: GpuHandle): Promise<void> {
  const px = await renderOnce(handle, { size: { width: 60, height: 60 }, draw: (v) => v.place(v.picture({ key: "arc", width: 40, height: 40 }, () => [v.arc(20, 20, 5, 1e20, 1e20, { stroke: "#000", weight: 2 }), v.circle(30, 30, 3, { fill: "#000" })]), 10, 10) });
  assert.equal(alphaAt(px, [40, 40]), 255, "the dot shows");
}

/**
 * A parent picture holding 150 nested canvas-sized pictures (about 72 MB of new nested rasters, past the 64 MB
 * floor of the frame's new-raster budget): every nested part draws, cold, warm and without caches, so the kept
 * parent never misses one.
 */
export async function nestedTilesNeverRefused(handle: GpuHandle): Promise<void> {
  const size = { width: 400, height: 300 };
  const draw = (v: View): Drawing => {
    const parent = v.picture({ key: "parent", width: 400, height: 300 }, () => Array.from({ length: 150 }, (_, i) =>
      v.place(v.picture({ key: `part-${i}`, width: 400, height: 300 }, () => [v.rect(0, 0, 400, 300, { fill: "rgba(0,0,0,0.004)" }), v.rect((i % 15) * 26 + 4, Math.floor(i / 15) * 29 + 4, 18, 18, { fill: "#d02020" })]), 0, 0)));
    return v.place(parent, 0, 0);
  };
  const reds = (px: Pixels): number => {
    let n = 0;
    for (let i = 0; i < 150; i++) {
      const [r = 0, g = 0] = rgbaAt(px, [(i % 15) * 26 + 13, Math.floor(i / 15) * 29 + 13]);
      // Later parts' faint backgrounds darken earlier squares: a square is there while red stands out.
      if (r > g + 40) n++;
    }
    return n;
  };
  const rec = new SceneRecorder(size);
  const cached = new GpuRenderer(handle, { meshes: false });
  const uncached = new GpuRenderer(handle, { caches: false, meshes: false });
  try {
    const scene = rec.record(draw).scene;
    const cold = await cached.render(scene, 1);
    assert.equal(reds(cold), 150, "every nested part draws in the first frame");
    assert.ok(cached.stats.turns.tilesRefused === 0, "no nested tile is refused");
    const warm = await cached.render(rec.record(draw).scene, 1);
    assert.equal(reds(warm), 150, "the kept parent holds every nested part");
    const plain = await uncached.render(rec.record(draw).scene, 1);
    assert.equal(maxDiff(cold.data, warm.data), 0, "warm equals cold");
    assert.equal(maxDiff(cold.data, plain.data), 0, "cached equals uncached");
  } finally {
    cached.destroy();
    uncached.destroy();
  }
}

/**
 * A scene past the frame's new-raster budget (150 canvas-sized pictures, about 72 MB of new tiles): presented
 * repeatedly, as a browser does while tiles are refused, it converges to the exact full image; a complete present
 * draws it at once, and a capture (`render`) always draws everything.
 */
export async function budgetConverges(handle: GpuHandle): Promise<void> {
  const size = { width: 400, height: 300 };
  const draw = (v: View): Drawing => Array.from({ length: 150 }, (_, i) => v.place(v.picture({ key: `sheet-${String(i)}`, width: 400, height: 300 }, () => [v.rect(0, 0, 400, 300, { fill: "rgba(0,0,0,0.004)" }), v.rect((i % 15) * 26 + 4, Math.floor(i / 15) * 29 + 4, 18, 18, { fill: "#d02020" })]), 0, 0));
  const rec = new SceneRecorder(size);
  const capture = new GpuRenderer(handle, { meshes: false });
  const browser = new GpuRenderer(handle, { meshes: false });
  const fresh = new GpuRenderer(handle, { meshes: false });
  const target = handle.device.createTexture({ size: [400, 300], format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST | GPUTextureUsage.COPY_SRC });
  try {
    const full = await capture.render(rec.record(draw).scene, 1);
    assert.equal(capture.stats.turns.tilesRefused, 0, "a capture refuses nothing");
    let presents = 0;
    let px = await browser.present(rec.record(draw).scene, { ratio: 1, target, read: true });
    assert.ok(browser.stats.turns.tilesRefused > 0, "the first browser present refuses tiles past the budget");
    while (browser.stats.turns.tilesRefused > 0 && ++presents < 30) px = await browser.present(rec.record(draw).scene, { ratio: 1, target, read: true });
    assert.equal(browser.stats.turns.tilesRefused, 0, `converged after ${String(presents)} more presents`);
    assert.equal(maxDiff(px?.data ?? new Uint8Array(), full.data), 0, "the converged browser frame is the capture's");
    const all = await fresh.present(rec.record(draw).scene, { ratio: 1, target, read: true, complete: true });
    assert.equal(maxDiff(all?.data ?? new Uint8Array(), full.data), 0, "a complete present draws it all at once");
  } finally {
    target.destroy();
    capture.destroy();
    browser.destroy();
    fresh.destroy();
  }
}
