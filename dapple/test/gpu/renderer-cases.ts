// Renderer cases from the chunk 1–2 review, run by renderer.gpu.test.ts (one Dawn
// device per process): culling and cutting shapes to what can be seen, clip
// unions as geometric unions, effects under non-uniform transforms, and frames
// that fail cleanly.
import assert from "node:assert/strict";
import { SketchUsageError } from "../../src/core/errors.js";
import type { PathCommand, Vec2 } from "../../src/core/paint.js";
import type { Drawing, DrawingSymbol, DrawTools } from "../../src/core/tea.js";
import type { GpuHandle } from "../../src/device/open.js";
import { GpuRenderError, UnsupportedCallError } from "../../src/scene/errors.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import type { Pixels } from "../../src/gpu/renderer.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

interface Size {
  width: number;
  height: number;
}

async function render(handle: GpuHandle, s: { size: Size; draw: (d: DrawTools) => Drawing }): Promise<Pixels> {
  const renderer = new GpuRenderer(handle);
  try {
    return await renderer.render(new SceneRecorder(s.size).record(s.draw).scene, 1);
  } finally {
    renderer.destroy();
  }
}

const alpha = (px: Pixels, at: Vec2): number => px.data[(at[1] * px.width + at[0]) * 4 + 3] ?? 0;
function maxDiff(a: Pixels, b: Pixels): number {
  let m = 0;
  for (const [i, v] of a.data.entries()) m = Math.max(m, Math.abs(v - (b.data[i] ?? 0)));
  return m;
}

export async function offscreenShapes(handle: GpuHandle): Promise<void> {
  const size = { width: 100, height: 100 };
  const gone = await render(handle, { size, draw: (d) => d.rect(-9000, 10, 9000, 20, { fill: "#f00" }) });
  assert.equal(gone.data.reduce((m, v) => Math.max(m, v), 0), 0, "a shape wholly off the canvas draws nothing and does not abort the frame");
  const huge = await render(handle, { size, draw: (d) => d.rect(-20000, 10, 40000, 20, { fill: "#f00" }) });
  assert.equal(alpha(huge, [0, 20]), 255);
  assert.equal(alpha(huge, [99, 20]), 255, "a shape wider than the atlas is cut to the canvas and drawn");
  const near = await render(handle, { size, draw: (d) => d.group({ effects: { blur: 4 } }, d.rect(-12, 10, 10, 80, { fill: "#000" })) });
  assert.ok(alpha(near, [0, 50]) > 0, "a shape just off the canvas still blurs onto it (R5 reach)");
  await assert.rejects(render(handle, { size: { width: 9000, height: 4 }, draw: (d) => d.rect(0, 0, 9000, 4, { fill: "#000" }) }), (e: unknown) => e instanceof GpuRenderError && /the canvas 9000×4 .* larger than this GPU's largest texture/.test(e.message));
}

export async function svgPaths(handle: GpuHandle): Promise<void> {
  const size = { width: 100, height: 100 };
  const ring = "M10 50a1 2 90 0180 0 1 2 90 01-80 0z M40 40v20h20v-20z";
  // Both arcs must grow to radii 40 horizontally and 20 vertically.
  for (const draw of [
    (d: DrawTools) => d.path(ring, { fill: "#000" }),
    (d: DrawTools) => d.clip(ring, d.rect(0, 0, 100, 100, { fill: "#000" })),
    (d: DrawTools) => d.group({ clip: [ring, [[0, 0], [3, 0], [0, 3]]] }, d.rect(0, 0, 100, 100, { fill: "#000" })),
  ]) {
    const px = await render(handle, { size, draw });
    for (const p of [[12, 50], [50, 32], [50, 68], [87, 50]] as const) assert.equal(alpha(px, p), 255);
    for (const p of [[50, 50], [50, 28], [50, 72], [8, 50]] as const) assert.equal(alpha(px, p), 0);
  }
  const zoom = await render(handle, { size, draw: (d) => {
    const pic = d.symbol({ key: "disk" }, () => d.path("M.0001 .0005a.0004 .0004 0 01.0008 0 .0004 .0004 0 01-.0008 0z", { fill: "#000" }));
    return d.group({ scale: 100000 }, d.use(pic, 0, 0));
  } });
  assert.equal(alpha(zoom, [50, 50]), 255);
  assert.equal(alpha(zoom, [50, 11]), 255);
  assert.equal(alpha(zoom, [50, 8]), 0);
}

export async function clipUnions(handle: GpuHandle): Promise<void> {
  const size = { width: 120, height: 90 };
  const clipped = (shapes: readonly (readonly Vec2[] | readonly PathCommand[])[]) => (d: DrawTools): Drawing => {
    return [
      d.background("#ffffff"),
      d.clip(shapes, d.rect(0, 0, 120, 90, { fill: "#000000" })),
    ];
  };
  const star: Vec2[] = Array.from({ length: 10 }, (_, i): Vec2 => [60 + (i % 2 === 0 ? 40 : 17) * Math.cos(-Math.PI / 2 + (Math.PI * i) / 5), 45 + (i % 2 === 0 ? 40 : 17) * Math.sin(-Math.PI / 2 + (Math.PI * i) / 5)]);
  const one = await render(handle, { size, draw: clipped([star]) });
  assert.equal(maxDiff(one, await render(handle, { size, draw: clipped([star, star, star]) })), 0, "a repeated shape clips as the shape once");
  const rect = (...[x0, y0, x1, y1]: [number, number, number, number]): Vec2[] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
  // A union tests each winding in 64 bands down each pixel; one shape takes its exact area from the atlas: within two levels.
  const halves = await render(handle, { size, draw: clipped([rect(10.3, 10.4, 50.5, 70.6), rect(50.5, 10.4, 100.7, 70.6)]) });
  const seam = maxDiff(halves, await render(handle, { size, draw: clipped([rect(10.3, 10.4, 100.7, 70.6)]) }));
  assert.ok(seam <= 2, `two shapes sharing an edge leave no seam (largest difference ${seam})`);
  const ell: Vec2[] = [[10.3, 10.4], [60.6, 10.4], [60.6, 30.2], [90.8, 30.2], [90.8, 70.6], [40.2, 70.6], [40.2, 60.5], [10.3, 60.5]];
  const overlap = await render(handle, { size, draw: clipped([rect(10.3, 10.4, 60.6, 60.5), rect(40.2, 30.2, 90.8, 70.6)]) });
  const outline = maxDiff(overlap, await render(handle, { size, draw: clipped([ell]) }));
  assert.ok(outline <= 2, `overlapping shapes clip as their outline (largest difference ${outline})`);
  // A path with a hole keeps the hole; another shape in the union fills part of it.
  const ring: PathCommand[] = [["M", 10, 10], ["L", 110, 10], ["L", 110, 80], ["L", 10, 80], ["Z"], ["M", 30, 25], ["L", 30, 65], ["L", 90, 65], ["L", 90, 25], ["Z"]];
  const islands: PathCommand[] = [["M", 0, 0], ["L", 50, 0], ["L", 50, 50], ["L", 0, 50], ["Z"],
    ["M", 60, 10], ["L", 60, 30], ["L", 80, 30], ["L", 80, 10], ["Z"]];
  const mixed = await render(handle, { size, draw: clipped([islands, rect(70, 10, 90, 30)]) });
  for (const x of [65, 75, 85]) assert.equal(mixed.data[(20 * size.width + x) * 4], 0, "the opposite winding island and its overlap stay black");
  const holed = await render(handle, { size, draw: clipped([ring, rect(35, 30, 55, 60)]) });
  assert.equal(holed.data[(45 * 120 + 45) * 4], 0, "the second shape covers part of the hole");
  assert.equal(holed.data[(45 * 120 + 75) * 4], 255, "the rest of the hole stays open");
  assert.equal(holed.data[(15 * 120 + 60) * 4], 0, "the ring itself clips");
}

export async function anisotropicEffects(handle: GpuHandle): Promise<void> {
  const size = { width: 160, height: 60 };
  const row = (px: Pixels, y: number): number[] => Array.from({ length: px.width }, (_, x) => alpha(px, [x, y]));
  const col = (px: Pixels, x: number): number[] => Array.from({ length: px.height }, (_, y) => alpha(px, [x, y]));
  const close = (a: readonly number[], b: readonly number[]): boolean => a.every((v, i) => Math.abs(v - (b[i] ?? 0)) <= 1);
  const across = await render(handle, { size, draw: (d) => d.group({ scale: [4, 1] }, d.group({ effects: { blur: 4 } }, d.rect(10, -100, 20, 300, { fill: "#000" }))) });
  const wide = await render(handle, { size, draw: (d) => d.group({ effects: { blur: 16 } }, d.rect(40, -100, 80, 300, { fill: "#000" })) });
  assert.ok(close(row(across, 30), row(wide, 30)), "under scale [4, 1], blur 4 spreads 16 device px across");
  const down = await render(handle, { size, draw: (d) => d.group({ scale: [4, 1] }, d.group({ effects: { blur: 4 } }, d.rect(-100, 20, 300, 20, { fill: "#000" }))) });
  const tall = await render(handle, { size, draw: (d) => d.group({ effects: { blur: 4 } }, d.rect(-400, 20, 1200, 20, { fill: "#000" })) });
  assert.ok(close(col(down, 80), col(tall, 80)), "and 4 device px down");
  await render(handle, { size, draw: (d) => d.group({ rotate: 0.5 * (180 / Math.PI), scale: 2 }, d.group({ effects: { blur: 2, shadow: { y: 3, blur: 2, color: "#000" } } }, d.rect(0, 0, 10, 10, { fill: "#000" }))) });
  for (const at of [{ rotate: 0.5 * (180 / Math.PI), scale: [2, 1] as const }, { skew: [0.3, 0] as const }]) {
    await assert.rejects(render(handle, { size, draw: (d) => d.group(at, d.group({ effects: { glow: { blur: 3, color: "#ff0" } } }, d.rect(0, 0, 10, 10, { fill: "#000" }))) }), (e: unknown) => e instanceof UnsupportedCallError && /effects under a rotated non-uniform scale or a skew/.test(e.message));
  }
}

/** `blur: [x, y]` blurs along each axis of its scope by its own radius, under axis-aligned transforms and quarter turns. */
export async function twoRadiiBlur(handle: GpuHandle): Promise<void> {
  const size = { width: 80, height: 60 };
  const dot = (d: DrawTools, blur: number | readonly [number, number]): Drawing => d.group({ effects: { blur } }, d.rect(38, 28, 4, 4, { fill: "#000" }));
  const row = (px: Pixels, y: number): number => Array.from({ length: px.width }, (_, x) => alpha(px, [x, y])).reduce((a, b) => a + b, 0);
  const col = (px: Pixels, x: number): number => Array.from({ length: px.height }, (_, y) => alpha(px, [x, y])).reduce((a, b) => a + b, 0);
  const along = await render(handle, { size, draw: (d) => dot(d, [6, 0]) });
  assert.ok(alpha(along, [50, 30]) > 0, "spreads along x");
  assert.deepEqual([row(along, 24), row(along, 35)], [0, 0], "the rows 3 px above and below the dot stay empty");
  const turned = await render(handle, { size, draw: (d) => d.group({ translate: [80, 0], rotate: 90 }, dot(d, [6, 0])) });
  // The dot's x axis lies along the device's y: it is at device (48..52, 38..42) and spreads down the canvas.
  assert.ok(alpha(turned, [50, 50]) > 0, "under a quarter turn the spread is along device y");
  assert.deepEqual([col(turned, 44), col(turned, 55)], [0, 0], "and the columns beside it stay empty");
  await assert.rejects(render(handle, { size, draw: (d) => d.group({ rotate: 0.3 * (180 / Math.PI) }, dot(d, [6, 0])) }), (e: unknown) => e instanceof UnsupportedCallError && /blur: \[x, y] with two standard deviations .*axis-aligned transforms and quarter turns only/.test(e.message));
  assert.ok(alpha(await render(handle, { size, draw: (d) => d.group({ rotate: 0.3 * (180 / Math.PI) }, dot(d, [6, 6])) }), [40, 30]) > 0, "two equal radii are a round blur under any turn");
  const r = new GpuRenderer(handle);
  try {
    const rec = new SceneRecorder({ width: 200, height: 120 });
    const inBody = (d: DrawTools, blur: readonly [number, number]): DrawingSymbol => d.symbol({ key: `streak-${blur.join("-")}`, width: 40, height: 20 }, () => dot(d, blur));
    assert.throws(() => rec.record((d) => d.use(inBody(d, [6, 0]), 0, 0)), (e: unknown) => e instanceof SketchUsageError && /a blur with two standard deviations cannot be inside a symbol/.test(e.message));
    // Canonical path: a small symbol turned.
    const canon = await r.render(rec.record((d) => d.group({ translate: [60, 60], rotate: 0.3 * (180 / Math.PI) }, d.use(inBody(d, [6, 6]), -40, -30))).scene, 2);
    assert.ok(r.stats.turns.drawn + r.stats.turns.reused >= 1 && alpha(canon, [120, 120]) > 0, "a round blur in a turned symbol draws on the canonical path");
    // Exact path: a symbol whose turned layer is over the size limit is refused a canonical layer.
    const wide = (d: DrawTools): DrawingSymbol => d.symbol({ key: "wide", width: 2400, height: 20 }, () => d.group({ effects: { blur: [6, 6] } }, d.rect(0, 5, 2400, 10, { fill: "#000" })));
    const exact = await r.render(rec.record((d) => d.group({ translate: [100, 60], rotate: 0.3 * (180 / Math.PI) }, d.use(wide(d), -1200, -10))).scene, 2);
    assert.equal(r.stats.turns.refused, 1, "the wide symbol takes the exact path");
    assert.ok(alpha(exact, [200, 120]) > 0, "and draws its blur there");
  } finally {
    r.destroy();
  }
}

export async function failedFrames(handle: GpuHandle): Promise<void> {
  const renderer = new GpuRenderer(handle);
  try {
    // Fails during encoding, after the coverage atlas has taken a page and its buffers: a canvas as wide as the
    // largest texture, and a brushed mark across it in a blurred group, which can be seen past the canvas by the
    // blur's reach, so its piece in the mark atlas is wider than the atlas.
    const late = new SceneRecorder({ width: 8192, height: 8 }).record((d) => {
      return [
        d.circle(5, 4, 4, { fill: "#000" }),
        d.group({ effects: { blur: 4 } }, d.line(-50, 4, 8300, 4, { stroke: "#000", strokeWidth: 3, brush: "pencil" })),
      ];
    }).scene;
    await assert.rejects(renderer.render(late, 1), (e: unknown) => e instanceof GpuRenderError && /larger than the atlas/.test(e.message));
    assert.ok(renderer.held.textures > 0, "the failed frame had allocated textures");
    assert.equal(renderer.held.inUse, 0, "a frame that fails after allocating holds no textures");
    await assert.rejects(handle.device.popErrorScope(), "no error scope is left open after a late failure");
    const bad = new SceneRecorder({ width: 40, height: 40 }).record((d) => d.rect(0, 0, 10, 10, { fill: "not-a-color" })).scene;
    for (let i = 0; i < 3; i++) await assert.rejects(renderer.render(bad, 1), SketchUsageError);
    await assert.rejects(handle.device.popErrorScope(), "no error scope is left open");
    assert.equal(renderer.held.inUse, 0, "a failed frame holds no textures");
    const good = await renderer.render(new SceneRecorder({ width: 40, height: 40 }).record((d) => d.rect(0, 0, 10, 10, { fill: "#00f" })).scene, 1);
    assert.equal(alpha(good, [5, 5]), 255);
    assert.equal(renderer.held.inUse, 0);
    await assert.rejects(handle.device.popErrorScope());
  } finally {
    renderer.destroy();
  }
}
