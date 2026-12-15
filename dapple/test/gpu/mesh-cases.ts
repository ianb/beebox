// The mesh path (plan dapple-zoom-and-tile-cost, Tracks 4 and 5), run by
// renderer.gpu.test.ts: representative scenes drawn from meshes and
// through kept tiles (`meshes: false`), by the parity measure for the mesh
// path (no channel over 96/255, at most 5% of pixels over 16/255, mean
// luminance within 1%), plus local checks where a global number would hide a
// failure (hairlines, clip edges, holes); and the cache and determinism
// cases: warm, uncached, released and new-renderer frames give the same bytes.
import assert from "node:assert/strict";
import type { Vec2 } from "../../src/core/paint.js";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import type { GpuHandle } from "../../src/device/open.js";
import { openTextMeasurer } from "../../src/device/open.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import { GpuRenderError } from "../../src/scene/errors.js";
import type { Pixels } from "../../src/gpu/renderer.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import { rgbaAt } from "./render.js";
import type { Size } from "./render.js";

interface Shot {
  readonly px: Pixels;
  readonly placements: number;
  readonly compiled: number;
  readonly passes: number;
}

async function shot(...[handle, s]: [GpuHandle, { size: Size; draw: (d: DrawTools) => Drawing; ratio?: number; meshes: boolean }]): Promise<Shot> {
  const renderer = new GpuRenderer(handle, { meshes: s.meshes });
  try {
    const rec = new SceneRecorder(s.size, { text: await openTextMeasurer() });
    const px = await renderer.render(rec.record(s.draw).scene, s.ratio ?? 2);
    return { px, placements: renderer.stats.meshes.placements, compiled: renderer.stats.meshes.compiled, passes: renderer.stats.passes };
  } finally {
    renderer.destroy();
  }
}

const lum = (d: Uint8Array, i: number): number => 0.2126 * (d[i] ?? 0) + 0.7152 * (d[i + 1] ?? 0) + 0.0722 * (d[i + 2] ?? 0);

/** The mesh path's parity measure between a tile render and a mesh render. */
export function parity(...[tile, mesh]: [Pixels, Pixels]): { max: number; over16: number; meanL: number } {
  let max = 0;
  let over = 0;
  let la = 0;
  let lb = 0;
  const n = tile.width * tile.height;
  for (let i = 0; i < n; i++) {
    let m = 0;
    for (let k = 0; k < 4; k++) m = Math.max(m, Math.abs((tile.data[i * 4 + k] ?? 0) - (mesh.data[i * 4 + k] ?? 0)));
    max = Math.max(max, m);
    if (m > 16) over++;
    la += lum(tile.data, i * 4);
    lb += lum(mesh.data, i * 4);
  }
  return { max, over16: over / n, meanL: Math.abs(la - lb) / Math.max(1, la) };
}

/** Render `draw` both ways and hold the parity measure; returns both renders. */
async function both(...[handle, s]: [GpuHandle, { name: string; size: Size; draw: (d: DrawTools) => Drawing; ratio?: number; meshed?: boolean; global?: boolean }]): Promise<{ tile: Pixels; mesh: Pixels }> {
  // Measured as seen: over an opaque page.
  const draw = (d: DrawTools): Drawing => [d.background("#fff"), s.draw(d)];
  const tile = await shot(handle, { ...s, draw, meshes: false });
  const mesh = await shot(handle, { ...s, draw, meshes: true });
  if (s.meshed !== false) assert.ok(mesh.placements > 0, `${s.name}: drawn from meshes`);
  else assert.equal(mesh.placements, 0, `${s.name}: kept on the tile path`);
  const p = parity(tile.px, mesh.px);
  if (s.global !== false) assert.ok(p.max <= 96 && p.over16 <= 0.05 && p.meanL <= 0.01, `${s.name}: max ${p.max}, ${(p.over16 * 100).toFixed(2)}% over 16, mean luminance ${(p.meanL * 100).toFixed(2)}%`);
  return { tile: tile.px, mesh: mesh.px };
}

const HOUSES = Array.from({ length: 40 }, (_, i) => ({ x: (i % 8) * 24 + 6, y: Math.floor(i / 8) * 22 + 8, c: ["#e7b98a", "#d9a6a0", "#b7c7d9"][i % 3] ?? "#ccc" }));
const art = (d: DrawTools): Drawing => [
  d.background("#efe6d2"),
  d.line(0, 60, 200, 64, { stroke: "#ffffff", strokeWidth: 7 }),
  HOUSES.map((h) => [d.rect(h.x, h.y, 12, 10, { fill: h.c, stroke: "#6b5b4b", strokeWidth: 0.8 }), d.polygon([[h.x - 1, h.y], [h.x + 6, h.y - 5], [h.x + 13, h.y]], { fill: "#9a5b45" })]),
  HOUSES.map((h, i) => d.circle(h.x + 14, h.y + 9, 2 + (i % 3), { fill: "#5d8a4a" })),
];

/** Flat art (fills, outlines, a background) at three scales, and the cases each retained kind needs. */
export async function meshKinds(handle: GpuHandle): Promise<void> {
  const size = { width: 200, height: 120 };
  for (const s of [0.5, 1, 2.5]) await both(handle, { name: `flat art at ${s}`, size, draw: (d) => d.group({ scale: s }, d.use(d.symbol({ key: "art", width: 200, height: 120 }, () => art(d)), 0, 0)) });
  await both(handle, { name: "gradients", size, draw: (d) => d.use(d.symbol({ key: "grad", width: 200, height: 120 }, () => [
    d.rect(10, 10, 80, 50, { fill: { kind: "linear-gradient", x1: 10, y1: 0, x2: 90, y2: 0, stops: [[0, "#f00"], [1, "#00f"]] } }),
    d.group({ translate: [140, 60], scale: 1.5 }, d.circle(0, 0, 30, { fill: { kind: "radial-gradient", x1: 0, y1: 0, r1: 0, x2: 0, y2: 0, r2: 30, stops: [[0, "#ff0"], [1, "rgba(0,128,0,0.5)"]] }, stroke: { kind: "linear-gradient", x1: -30, y1: 0, x2: 30, y2: 0, stops: [[0, "#000"], [1, "#888"]] }, strokeWidth: 3 })),
  ]), 0, 0) });
  await gradientAndCapEdges(handle);
  await both(handle, { name: "dashes", size, draw: (d) => d.use(d.symbol({ key: "dash", width: 200, height: 120 }, () => [d.curve([[10, 20], [100, 90], [190, 30]], false, { stroke: "#234", strokeWidth: 3, strokeDasharray: [8, 5], strokeLinecap: "round" }), d.rect(20, 40, 60, 50, { stroke: "#a33", strokeWidth: 2, strokeDasharray: [4, 3] })]), 0, 0) });
  await both(handle, { name: "a crossing ring (left to the ordinary path)", size, draw: (d) => d.use(d.symbol({ key: "star", width: 200, height: 120 }, () => d.polygon([0, 2, 4, 1, 3].map((k): Vec2 => [100 + 50 * Math.sin((k * 2 * Math.PI) / 5), 60 - 50 * Math.cos((k * 2 * Math.PI) / 5)]), { fill: "#c33" })), 0, 0) });
  await both(handle, { name: "rings with a hole and rings wound one way", size, draw: (d) => d.use(d.symbol({ key: "holes", width: 200, height: 120 }, () => [
    d.path([["M", 10, 10], ["L", 90, 10], ["L", 90, 90], ["L", 10, 90], ["Z"], ["M", 30, 30], ["L", 30, 70], ["L", 70, 70], ["L", 70, 30], ["Z"]], { fill: "#363" }),
    d.path([["M", 110, 20], ["L", 160, 20], ["L", 160, 70], ["L", 110, 70], ["Z"], ["M", 140, 50], ["L", 190, 50], ["L", 190, 100], ["L", 140, 100], ["Z"]], { fill: "rgba(40,60,160,0.6)" }),
  ]), 0, 0) });
  await both(handle, { name: "a pixels image at opacity", size, draw: (d) => {
    const img = d.pixels({ key: "checker", width: 4, height: 4 }, (im) => {
      for (let i = 0; i < 16; i++) im.data.set([(i + Math.floor(i / 4)) % 2 === 0 ? 0 : 255, 0, 0, 200], i * 4);
    });
    return d.use(d.symbol({ key: "holder", width: 200, height: 120 }, () => [d.rect(0, 0, 200, 120, { fill: "#8c8" }), d.group({ translate: [20, 20], scale: 20 }, d.use(img, 0, 0, { opacity: 0.85 }))]), 0, 0);
  } });
  await both(handle, { name: "a nested symbol at a fractional translation", size, draw: (d) => {
    const dot = d.symbol({ key: "dot", width: 20, height: 20 }, () => [d.circle(10, 10, 8, { fill: "#e33", stroke: "#000", strokeWidth: 1 })]);
    return d.use(d.symbol({ key: "outer", width: 200, height: 120 }, () => [d.rect(0, 0, 200, 120, { fill: "#fff" }), Array.from({ length: 6 }, (_, i) => d.use(dot, 10.3 + i * 30.25, 40.6))]), 0, 0);
  } });
  await both(handle, { name: "a background between shapes in one run", size, draw: (d) => d.use(d.symbol({ key: "bgmid", width: 200, height: 120 }, () => [d.rect(10, 10, 80, 80, { fill: "#c00" }), d.background("#00c"), d.rect(50, 30, 80, 60, { fill: "#0a0" })]), 0, 0) });
  await both(handle, { name: "a background with its run's ink far away", size, draw: (d) => d.use(d.symbol({ key: "bgfar", width: 100, height: 100 }, () => [d.background("#c00"), d.group({ translate: [1000, 0] }, d.rect(0, 0, 1, 1, { fill: "#000" }))]), 0, 0) });
  await both(handle, { name: "a pixels image at a half-pixel placement", size, ratio: 1, draw: (d) => {
    const img = d.pixels({ key: "one", width: 1, height: 1 }, (im) => im.data.set([0, 0, 0, 255]));
    return d.use(d.symbol({ key: "halfpx", width: 200, height: 120 }, () => [d.rect(0, 0, 200, 120, { fill: "#fff" }), d.group({ scale: 20 }, d.use(img, 0.5, 0.5))]), 0, 0);
  } });
  await both(handle, { name: "an opaque shape over text", size, draw: (d) => d.use(d.symbol({ key: "over-text", width: 200, height: 120 }, () => [d.rect(0, 0, 200, 120, { fill: "#eee" }), d.rect(5, 5, 10, 10, { fill: "#888" }), d.text("Hidden", { x: 40, y: 60 }, { fontSize: 28, fill: "#c00", halo: "#fff" }), d.rect(20, 20, 160, 80, { fill: "#246" })]), 0, 0) });
  // A building footprint from the map whose edges lie on shared lines without touching (x = 33.6, x = 113.4 and
  // y = 82.8 here) is one simple ring: it meshes whole, in as many passes as a rectangle, where `isSimpleRing`, which
  // counts collinear edges as touching, left it to the ordinary path.
  const footprint: Vec2[] = [[33.6, 34.35], [93.45, 34.35], [113.4, 37.2], [113.4, 48.6], [136.2, 48.6], [136.2, 99.9], [113.4, 99.9], [113.4, 82.8], [33.6, 88.5], [33.6, 82.8], [19.35, 82.8], [19.35, 37.2]];
  await both(handle, { name: "a footprint with two edges on one line", size, draw: (d) => d.use(d.symbol({ key: "footprint", width: 200, height: 120 }, () => d.polygon(footprint, { fill: "#c96", stroke: "#433", strokeWidth: 1 })), 0, 0) });
  const passes = async (draw: (d: DrawTools) => Drawing): Promise<number> => (await shot(handle, { size, draw: (d) => [d.background("#fff"), draw(d)], meshes: true })).passes;
  assert.equal(await passes((d) => d.use(d.symbol({ key: "footprint", width: 200, height: 120 }, () => d.polygon(footprint, { fill: "#c96", stroke: "#433", strokeWidth: 1 })), 0, 0)), await passes((d) => d.use(d.symbol({ key: "box", width: 200, height: 120 }, () => d.rect(20, 20, 70, 80, { fill: "#c96", stroke: "#433", strokeWidth: 1 })), 0, 0)), "the footprint draws from meshes alone");
  await both(handle, { name: "text under a clip", size, draw: (d) => d.use(d.symbol({ key: "label", width: 200, height: 120 }, () => [d.rect(0, 0, 200, 120, { fill: "#eee" }), d.clip([[0, 0], [120, 0], [120, 120], [0, 120]], d.text("Main Street", { x: 60, y: 60 }, { fontSize: 22, fill: "#222" }))]), 0, 0) });
}

/** Clips by the stencil: a polygon, a union, nested and disjoint clips, a hole, a forced batch split. */
export async function meshClips(handle: GpuHandle): Promise<void> {
  const size = { width: 200, height: 120 };
  const fillAll = (d: DrawTools): Drawing => d.rect(0, 0, 200, 120, { fill: "#2a6" });
  await both(handle, { name: "a polygon clip", size, draw: (d) => d.use(d.symbol({ key: "poly", width: 200, height: 120 }, () => d.clip([[20, 10], [180, 30], [120, 110], [30, 90]], fillAll(d))), 0, 0) });
  await both(handle, { name: "a union clip", size, draw: (d) => d.use(d.symbol({ key: "union", width: 200, height: 120 }, () => d.clip([[[20, 10], [120, 10], [120, 80], [20, 80]], [[80, 40], [180, 40], [180, 110], [80, 110]]], d.rect(0, 0, 200, 120, { fill: "rgba(30,90,200,0.5)" }))), 0, 0) });
  const disjoint = await both(handle, { name: "disjoint nested clips", size, draw: (d) => d.use(d.symbol({ key: "gap", width: 200, height: 120 }, () => [d.rect(0, 0, 200, 120, { fill: "#fff" }), d.clip([[0, 10], [200, 10], [200, 40], [0, 40]], d.clip([[0, 70], [200, 70], [200, 100], [0, 100]], fillAll(d)))]), 0, 0) });
  assert.deepEqual(rgbaAt(disjoint.mesh, [200, 110]).slice(0, 3), [255, 255, 255], "nothing is drawn between disjoint clips");
  const hole = await both(handle, { name: "a clip with a hole", size, draw: (d) => d.use(d.symbol({ key: "holed", width: 200, height: 120 }, () => [d.rect(0, 0, 200, 120, { fill: "#fff" }), d.clip([["M", 10, 10], ["L", 190, 10], ["L", 190, 110], ["L", 10, 110], ["Z"], ["M", 80, 40], ["L", 80, 80], ["L", 120, 80], ["L", 120, 40], ["Z"]], fillAll(d))]), 0, 0) });
  assert.deepEqual(rgbaAt(hole.mesh, [200, 120]).slice(0, 3), [255, 255, 255], "inside the hole is clear");
  // An unrelated text between two clipped fills ends a batch: the clip edge still matches the tile path's.
  await both(handle, { name: "a batch split inside nested clips", size, draw: (d) => d.use(d.symbol({ key: "split", width: 200, height: 120 }, () => [
    d.clip([[10.3, 10.3], [190.6, 10.3], [190.6, 110.6], [10.3, 110.6]], [d.clip([[0, 0], [150.4, 0], [150.4, 120], [0, 120]], [d.rect(0, 0, 200, 60, { fill: "#a33" }), d.text("x", { x: 170, y: 100 }, { fontSize: 9, fill: "#000" }), d.rect(0, 60, 200, 60, { fill: "#33a" })])]),
  ]), 0, 0) });
  await both(handle, { name: "a culled nested clip then a visible sibling", size, draw: (d) => d.group({ translate: [-400, 0] }, d.use(d.symbol({ key: "cull", width: 700, height: 120 }, () => [d.clip([[0, 0], [100, 0], [100, 120], [0, 120]], d.clip([[10, 10], [90, 10], [90, 90]], fillAll(d))), d.rect(420, 20, 100, 60, { fill: "#a3a" })]), 0, 0)) });
  // A half-opacity placement of overlapping opaque shapes under a round clip composites once.
  await both(handle, { name: "a translucent placement under a round clip", size, draw: (d) => [d.rect(0, 0, 200, 120, { fill: "#fff" }), d.clip(Array.from({ length: 40 }, (_, i): Vec2 => [100 + 50 * Math.cos(i / 6.366), 60 + 50 * Math.sin(i / 6.366)]), d.use(d.symbol({ key: "over", width: 200, height: 120 }, () => [d.rect(40, 20, 80, 80, { fill: "#c00" }), d.rect(80, 20, 80, 80, { fill: "#c00" })]), 0, 0, { opacity: 0.5 }))] });
}

/** Hairlines at 0.2, 0.4 and 0.6 device px, at sub-pixel phases, two angles, a non-uniform scale and a shear: continuous and as dark as the tile path's along every 8 px run. */
export async function meshHairlines(handle: GpuHandle): Promise<void> {
  const size = { width: 200, height: 100 };
  for (const [name, m] of [["plain", [1, 0, 0, 1, 0, 0]], ["squashed", [1, 0, 0, 0.5, 0, 25]], ["sheared", [1, 0, 0.4, 1, -10, 0]]] as const) {
    const draw = (d: DrawTools): Drawing => d.group({ matrix: m }, d.use(d.symbol({ key: `hair-${name}`, width: 200, height: 100 }, () => [
      // A shear inside the symbol: a horizontal line keeps its thickness, so it must still be widened.
      d.group({ matrix: [1, 0, 3, 1, -370, 0] }, d.line(105, 90, 290, 90, { stroke: "#000", strokeWidth: 0.3 })),
      d.rect(0, 0, 200, 100, { fill: "#fff" }),
      [0.2, 0.4, 0.6].flatMap((w, i) => [d.line(5, 10 + i * 25 + i * 0.3, 195, 14 + i * 25, { stroke: "#000", strokeWidth: w * 2 }), d.line(10 + i * 60, 5, 40 + i * 60, 95, { stroke: "#000", strokeWidth: w * 2 })]),
    ]), 0, 0));
    // Under a shear the tile path resamples a turned layer (softer): only the local checks hold there.
    const { tile, mesh } = await both(handle, { name: `hairlines, ${name}`, size, draw, ratio: 1, global: name !== "sheared" });
    // Along each horizontal line: per 8 px column run, the summed darkness of a band round the line.
    for (const [i, y] of [10, 35, 60].entries()) {
      for (let x0 = 16; x0 + 8 <= 184; x0 += 8) {
        const dark = (px: Pixels): number => {
          let s = 0;
          for (let x = x0; x < x0 + 8; x++) for (let dy = -4; dy <= 6; dy++) {
            const yy = Math.round(m[3] * (y + ((x - 5) * 4) / 190) + m[5] + dy);
            if (yy >= 0 && yy < px.height) s += 255 - (rgbaAt(px, [Math.round(x + m[2] * yy), yy])[0] ?? 255);
          }
          return s;
        };
        const [a, b] = [dark(tile), dark(mesh)];
        if (a < 40) continue;
        assert.ok(b > 0, `${name}: line ${i} has a gap at x ${x0}`);
        assert.ok(Math.abs(a - b) <= 0.25 * a + 40, `${name}: line ${i} at x ${x0}: tile darkness ${a}, mesh ${b}`);
      }
    }
  }
}

const sharedSize = { width: 200, height: 120 };

// The left and right clips see the drawing at full scale. The lower left
// sees all of it at half scale. Only a and c reuse the very same scope.
function threeClips(d: DrawTools, scope: () => Drawing): Drawing {
  const background = d.background("#dde");
  const shared = scope();
  return [
    d.use(d.symbol({ key: "a", width: 100, height: 60 }, () => d.clip([[0, 0], [100, 0], [100, 60], [0, 60]], [background, shared])), 0, 0),
    d.use(d.symbol({ key: "b", width: 100, height: 120 }, () => [d.rect(0, 0, 1, 1, { fill: "#000" }), d.clip([[100, 0], [200, 0], [200, 120], [100, 120]], [background, scope()])]), 0, 0),
    d.group({ scale: 0.5, translate: [0, 60] }, d.use(d.symbol({ key: "c", ...sharedSize }, () => d.clip([[0, 0], [200, 0], [200, 120], [0, 120]], [background, shared])), 0, 0)),
  ];
}

export async function meshShared(handle: GpuHandle): Promise<void> {
  const size = sharedSize;
  const draw = (d: DrawTools): Drawing => {
    const squares = Array.from({ length: 640 }, (_, i) => d.rect(6 + 6 * (i % 32), 2 + 6 * Math.floor(i / 32), 2, 2, { fill: "#383" }));
    return threeClips(d, () => d.group({}, squares));
  };
  await both(handle, { name: "a shared scope", size, draw });
  const s = await shot(handle, { size, draw, meshes: true });
  assert.equal(s.placements, 3);
  // Three separate background runs and b's prefix. Past the bake limit
  // a and c share five runs at step 8. b copies the same nodes into a
  // different child list, so it compiles five runs of its own.
  assert.equal(s.compiled, 3 + 1 + 2 * 5);
  assert.deepEqual(rgbaAt(s.px, [4, 4]), [221, 221, 238, 255]);
  assert.deepEqual(rgbaAt(s.px, [202, 4]), [0, 0, 0, 0], "b clips out its own background");
  assert.deepEqual(rgbaAt(s.px, [206, 6]), [51, 136, 51, 255], "b draws the right half");
  assert.deepEqual(rgbaAt(s.px, [7, 123]), [51, 136, 51, 255], "c draws at half scale");
}

/** The same dense edges must resolve identically on either side of the bake boundary. */
export async function meshDenseCircles(handle: GpuHandle): Promise<void> {
  const render = (pad: boolean): Promise<Shot> => shot(handle, { size: sharedSize, meshes: true, draw: (d) => {
    const dots = Array.from({ length: 640 }, (_, i) => d.circle(7 + 6 * (i % 32), 3 + 6 * Math.floor(i / 32), 2, { fill: "#383" }));
    // Cross 512 inside one transform. The other 130 circles keep the
    // original grid visible without crossing the 1024-node layer limit.
    const empty = pad && [d.group({}, []), d.group({}, []), d.group({}, [])];
    return threeClips(d, () => [d.group({}, [dots.slice(0, 510), empty]), d.group({}, dots.slice(510))]);
  } });
  const baked = await render(false);
  const separate = await render(true);
  assert.equal(baked.placements, 3);
  assert.equal(separate.placements, 3);
  assert.ok(separate.compiled > baked.compiled, "the scopes split into their own runs");
  assert.deepEqual(separate.px.data, baked.px.data);
}

/** Warm, uncached, released, CPU-kept and new-renderer frames give the same bytes; a zoom history ends where a cold render does. */
export async function meshCache(handle: GpuHandle): Promise<void> {
  const size = { width: 200, height: 120 };
  const rec = new SceneRecorder(size, { text: await openTextMeasurer() });
  const at = (s: number) => rec.record((d) => d.group({ scale: s }, d.use(d.symbol({ key: "art", width: 200, height: 120 }, () => [art(d), d.text("Label", { x: 60, y: 100 }, { fontSize: 12, fill: "#000" })]), 0, 0))).scene;
  const warm = new GpuRenderer(handle);
  const cold = new GpuRenderer(handle, { caches: false });
  try {
    const first = await warm.render(at(1), 2);
    assert.ok(warm.stats.meshes.compiled > 0 && warm.stats.meshes.uploaded > 0, "the first frame compiles and uploads");
    const firstUpload = warm.stats.meshes.uploaded;
    const again = await warm.render(at(1), 2);
    // Only the background's one quad is made each frame.
    assert.ok(warm.stats.meshes.compiled === 0 && warm.stats.meshes.uploaded < 1024, `a warm frame compiles nothing and uploads only the background's quad (${String(warm.stats.meshes.uploaded)} bytes)`);
    assert.deepEqual(again.data, first.data, "warm equals first");
    assert.deepEqual((await cold.render(at(1), 2)).data, first.data, "uncached equals cached");
    assert.equal(cold.held.meshBuffers + cold.held.meshCpu, 0, "an uncached renderer keeps no meshes");
    assert.equal(cold.stats.meshes.uploaded, firstUpload, "an uncached frame uploads each chunk once, as a cold cached one does");
    assert.ok(warm.held.meshChunks > 0 && warm.held.meshCpu === 0, `every uploaded chunk has freed its arrays (${String(warm.held.meshCpu)} bytes held)`);
    warm.release({ keepCpu: true });
    assert.equal(warm.held.meshBuffers + warm.held.meshTargets, 0, "a release frees every GPU buffer and target");
    assert.equal(warm.held.meshChunks, 0, "keepCpu drops the uploaded chunks, whose arrays are gone");
    assert.deepEqual((await warm.render(at(1), 2)).data, first.data, "after a CPU-keeping release");
    assert.ok(warm.stats.meshes.compiled > 0, "the chunks compile again after a CPU-keeping release");
    warm.release();
    assert.equal(warm.held.meshCpu, 0, "a full release drops the chunks");
    assert.deepEqual((await warm.render(at(1), 2)).data, first.data, "after a full release");
    for (const s of [4, 0.25, 3, 0.7, 6]) await warm.render(at(s), 2);
    assert.deepEqual((await warm.render(at(1), 2)).data, first.data, "a zoom history ends at a cold render's bytes");
    const fresh = new GpuRenderer(handle);
    try {
      for (const s of [6, 1]) await fresh.render(at(s), 2);
      assert.deepEqual((await fresh.render(at(1), 2)).data, first.data, "another renderer, another first-use order");
    } finally {
      fresh.destroy();
    }
  } finally {
    warm.destroy();
    cold.destroy();
  }
}

/** A frame whose GPU work fails drops the chunks it uploaded: the next frame compiles them again and draws what a fresh renderer does. */
export async function meshUploadFailure(handle: GpuHandle): Promise<void> {
  const size = { width: 200, height: 120 };
  const rec = new SceneRecorder(size, { text: await openTextMeasurer() });
  const scene = rec.record((d) => d.use(d.symbol({ key: "art", width: 200, height: 120 }, () => art(d)), 0, 0)).scene;
  const fresh = new GpuRenderer(handle);
  const r = new GpuRenderer(handle);
  const queue = handle.device.queue;
  const submit = queue.submit.bind(queue);
  try {
    const want = await fresh.render(scene, 2);
    // A validation error inside the frame's error scopes: the frame reports it after its chunks were uploaded.
    queue.submit = (buffers: Iterable<GPUCommandBuffer>): undefined => {
      handle.device.createTexture({ size: [1, 1], format: "rgba8unorm", usage: 0 });
      submit(buffers);
    };
    await assert.rejects(r.render(scene, 2), GpuRenderError);
    queue.submit = submit;
    assert.equal(r.held.meshChunks, 0, "the failed frame's chunks, all uploaded, are dropped");
    assert.equal(r.held.meshBuffers, 0, "no buffers stay from the failed frame");
    const again = await r.render(scene, 2);
    assert.ok(r.stats.meshes.compiled > 0, "the next frame compiles the chunks again");
    assert.deepEqual(again.data, want.data, "and draws what a fresh renderer draws");
    assert.equal(r.held.meshCpu, 0, "its uploaded chunks free their arrays");
  } finally {
    queue.submit = submit;
    fresh.destroy();
    r.destroy();
  }
}

/** A large symbol drawn the same two frames running keeps its layer; the next still frame composites it, with the same bytes; moved, it draws from meshes again. */
export async function meshStill(handle: GpuHandle): Promise<void> {
  const size = { width: 200, height: 120 };
  const rec = new SceneRecorder(size, { text: await openTextMeasurer() });
  // 2,100 nodes: a large symbol (placement-cache.ts).
  const dots = (d: DrawTools): Drawing => [Array.from({ length: 2100 }, (_, i) => d.circle((i * 37) % 200, (i * 53) % 120, 2.5, { fill: "#5a4", stroke: "#232", strokeWidth: 0.6 })), d.text("Still", { x: 70, y: 60 }, { fontSize: 20, fill: "#000", halo: "#fff" })];
  const at = (x: number, opacity: number) => rec.record((d) => [d.background("#fff"), d.group({ translate: [x, 0] }, d.use(d.symbol({ key: `dots ${String(opacity)}`, width: 200, height: 120 }, () => dots(d)), 0, 0, { opacity }))]).scene;
  const r = new GpuRenderer(handle);
  const fresh = async (x: number, opacity: number): Promise<Pixels> => {
    const other = new GpuRenderer(handle);
    try {
      return await other.render(at(x, opacity), 2);
    } finally {
      other.destroy();
    }
  };
  try {
    for (const opacity of [1, 0.6]) {
      const frames: Pixels[] = [];
      const still: number[] = [];
      for (let i = 0; i < 3; i++) {
        frames.push(await r.render(at(0, opacity), 2));
        still.push(r.stats.meshes.still);
      }
      assert.deepEqual(still, [0, 0, 1], `opacity ${String(opacity)}: the third still frame composites the kept layer`);
      assert.deepEqual(frames[1]?.data, frames[0]?.data, `opacity ${String(opacity)}: the frame that keeps the layer`);
      assert.deepEqual(frames[2]?.data, frames[0]?.data, `opacity ${String(opacity)}: the frame that reuses it`);
      const moved = await r.render(at(3, opacity), 2);
      assert.equal(r.stats.meshes.still, 0, "moved, it draws from meshes");
      assert.deepEqual(moved.data, (await fresh(3, opacity)).data, `opacity ${String(opacity)}: moved after a kept layer, as a fresh renderer draws it`);
    }
    assert.ok(r.held.tileBytes > 0, "the kept layer is held with the symbol rasters");
  } finally {
    r.destroy();
  }
}

/** Sample interiors on each path independently. Agreement alone can miss a shared shader bug. */
async function gradientAndCapEdges(handle: GpuHandle): Promise<void> {
  const stops = [[-1, "red"], [.5, "red"], [.25, "blue"], [2, "blue"]] as const;
  const size = { width: 100, height: 60 };
  const result = await both(handle, { name: "gradient and cap edges", size, ratio: 1, draw: (d) =>
    d.use(d.symbol({ key: "edges", ...size }, () => [
      d.rect(0, 0, 20, 20, { fill: d.linearGradient(1, 1, 1, 1, stops) }),
      d.rect(20, 0, 20, 20, { fill: d.radialGradient(30, 10, 0, 4, stops) }),
      d.rect(40, 0, 20, 20, { fill: d.radialGradient(50, 10, 4, []) }),
      d.rect(60, 0, 40, 20, { fill: d.linearGradient(60, 0, 100, 0, stops) }),
      d.line(20, 40, 20, 40, { stroke: "red", strokeWidth: 16, strokeLinecap: "round" }),
      d.line(60, 40, 60, 40, { stroke: "blue", strokeWidth: 16, strokeLinecap: "square" }),
    ]), 0, 0) });
  for (const px of [result.mesh, result.tile]) {
    for (const x of [10, 30, 85]) assert.deepEqual(rgbaAt(px, [x, 10]), [0, 0, 255, 255]);
    assert.deepEqual(rgbaAt(px, [50, 10]), [255, 255, 255, 255]);
    assert.deepEqual(rgbaAt(px, [75, 10]), [255, 0, 0, 255]);
    assert.deepEqual(rgbaAt(px, [20, 40]), [255, 0, 0, 255]);
    assert.deepEqual(rgbaAt(px, [27, 47]), [255, 255, 255, 255]);
    assert.deepEqual(rgbaAt(px, [67, 47]), [0, 0, 255, 255]);
  }
}
