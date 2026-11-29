// The mesh path (plan canvas-loop-zoom-and-tile-cost, Tracks 4 and 5), run by
// renderer.gpu.test.ts: each scene drawn from meshes against the same scene
// through kept tiles (`meshes: false`), by the parity measure for the mesh
// path (no channel over 96/255 (a 4-sample edge is within 3/8 of exact coverage), at most 5% of pixels over 16/255, mean
// luminance within 1%), plus local checks where a global number would hide a
// failure (hairlines, clip edges, holes); and the cache and determinism
// cases: warm, uncached, released and new-renderer frames give the same bytes.
import assert from "node:assert/strict";
import type { Vec2 } from "../../src/core/paint.js";
import type { Drawing, View } from "../../src/core/tea.js";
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

async function shot(...[handle, s]: [GpuHandle, { size: Size; draw: (v: View) => Drawing; ratio?: number; meshes: boolean }]): Promise<Shot> {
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
async function both(...[handle, s]: [GpuHandle, { name: string; size: Size; draw: (v: View) => Drawing; ratio?: number; meshed?: boolean; global?: boolean }]): Promise<{ tile: Pixels; mesh: Pixels }> {
  // Measured as seen: over an opaque page.
  const draw = (v: View): Drawing => [v.background("#fff"), s.draw(v)];
  const tile = await shot(handle, { ...s, draw, meshes: false });
  const mesh = await shot(handle, { ...s, draw, meshes: true });
  if (s.meshed !== false) assert.ok(mesh.placements > 0, `${s.name}: drawn from meshes`);
  else assert.equal(mesh.placements, 0, `${s.name}: kept on the tile path`);
  const p = parity(tile.px, mesh.px);
  if (s.global !== false) assert.ok(p.max <= 96 && p.over16 <= 0.05 && p.meanL <= 0.01, `${s.name}: max ${p.max}, ${(p.over16 * 100).toFixed(2)}% over 16, mean luminance ${(p.meanL * 100).toFixed(2)}%`);
  return { tile: tile.px, mesh: mesh.px };
}

const HOUSES = Array.from({ length: 40 }, (_, i) => ({ x: (i % 8) * 24 + 6, y: Math.floor(i / 8) * 22 + 8, c: ["#e7b98a", "#d9a6a0", "#b7c7d9"][i % 3] ?? "#ccc" }));
const art = (v: View): Drawing => [
  v.background("#efe6d2"),
  v.line(0, 60, 200, 64, { stroke: "#ffffff", weight: 7 }),
  HOUSES.map((h) => [v.rect(h.x, h.y, 12, 10, { fill: h.c, stroke: "#6b5b4b", weight: 0.8 }), v.polygon([[h.x - 1, h.y], [h.x + 6, h.y - 5], [h.x + 13, h.y]], { fill: "#9a5b45" })]),
  HOUSES.map((h, i) => v.circle(h.x + 14, h.y + 9, 2 + (i % 3), { fill: "#5d8a4a" })),
];

/** Flat art (fills, outlines, a background) at three scales, and the cases each retained kind needs. */
export async function meshKinds(handle: GpuHandle): Promise<void> {
  const size = { width: 200, height: 120 };
  for (const s of [0.5, 1, 2.5]) await both(handle, { name: `flat art at ${s}`, size, draw: (v) => v.at({ scale: s }, v.place(v.picture({ key: "art", width: 200, height: 120 }, () => art(v)), 0, 0)) });
  await both(handle, { name: "gradients", size, draw: (v) => v.place(v.picture({ key: "grad", width: 200, height: 120 }, () => [
    v.rect(10, 10, 80, 50, { fill: { kind: "linear-gradient", x1: 10, y1: 0, x2: 90, y2: 0, stops: [[0, "#f00"], [1, "#00f"]] } }),
    v.at({ translate: [140, 60], scale: 1.5 }, v.circle(0, 0, 30, { fill: { kind: "radial-gradient", x1: 0, y1: 0, r1: 0, x2: 0, y2: 0, r2: 30, stops: [[0, "#ff0"], [1, "rgba(0,128,0,0.5)"]] }, stroke: { kind: "linear-gradient", x1: -30, y1: 0, x2: 30, y2: 0, stops: [[0, "#000"], [1, "#888"]] }, weight: 3 })),
  ]), 0, 0) });
  await both(handle, { name: "dashes", size, draw: (v) => v.place(v.picture({ key: "dash", width: 200, height: 120 }, () => [v.curve([[10, 20], [100, 90], [190, 30]], false, { stroke: "#234", weight: 3, dash: [8, 5], cap: "round" }), v.rect(20, 40, 60, 50, { stroke: "#a33", weight: 2, dash: [4, 3] })]), 0, 0) });
  await both(handle, { name: "a crossing ring (left to the ordinary path)", size, draw: (v) => v.place(v.picture({ key: "star", width: 200, height: 120 }, () => v.polygon([0, 2, 4, 1, 3].map((k): Vec2 => [100 + 50 * Math.sin((k * 2 * Math.PI) / 5), 60 - 50 * Math.cos((k * 2 * Math.PI) / 5)]), { fill: "#c33" })), 0, 0) });
  await both(handle, { name: "rings with a hole and rings wound one way", size, draw: (v) => v.place(v.picture({ key: "holes", width: 200, height: 120 }, () => [
    v.path([["move", 10, 10], ["line", 90, 10], ["line", 90, 90], ["line", 10, 90], ["close"], ["move", 30, 30], ["line", 30, 70], ["line", 70, 70], ["line", 70, 30], ["close"]], { fill: "#363" }),
    v.path([["move", 110, 20], ["line", 160, 20], ["line", 160, 70], ["line", 110, 70], ["close"], ["move", 140, 50], ["line", 190, 50], ["line", 190, 100], ["line", 140, 100], ["close"]], { fill: "rgba(40,60,160,0.6)" }),
  ]), 0, 0) });
  await both(handle, { name: "a pixels image at opacity", size, draw: (v) => {
    const img = v.pixels({ key: "checker", width: 4, height: 4 }, (im) => {
      for (let i = 0; i < 16; i++) im.data.set([(i + Math.floor(i / 4)) % 2 === 0 ? 0 : 255, 0, 0, 200], i * 4);
    });
    return v.place(v.picture({ key: "holder", width: 200, height: 120 }, () => [v.rect(0, 0, 200, 120, { fill: "#8c8" }), v.at({ translate: [20, 20], scale: 20 }, v.place(img, 0, 0, { opacity: 0.85 }))]), 0, 0);
  } });
  await both(handle, { name: "a nested picture at a fractional translation", size, draw: (v) => {
    const dot = v.picture({ key: "dot", width: 20, height: 20 }, () => [v.circle(10, 10, 8, { fill: "#e33", stroke: "#000", weight: 1 })]);
    return v.place(v.picture({ key: "outer", width: 200, height: 120 }, () => [v.rect(0, 0, 200, 120, { fill: "#fff" }), Array.from({ length: 6 }, (_, i) => v.place(dot, 10.3 + i * 30.25, 40.6))]), 0, 0);
  } });
  await both(handle, { name: "a background between shapes in one run", size, draw: (v) => v.place(v.picture({ key: "bgmid", width: 200, height: 120 }, () => [v.rect(10, 10, 80, 80, { fill: "#c00" }), v.background("#00c"), v.rect(50, 30, 80, 60, { fill: "#0a0" })]), 0, 0) });
  await both(handle, { name: "a background with its run's ink far away", size, draw: (v) => v.place(v.picture({ key: "bgfar", width: 100, height: 100 }, () => [v.background("#c00"), v.at({ translate: [1000, 0] }, v.rect(0, 0, 1, 1, { fill: "#000" }))]), 0, 0) });
  await both(handle, { name: "a pixels image at a half-pixel placement", size, ratio: 1, draw: (v) => {
    const img = v.pixels({ key: "one", width: 1, height: 1 }, (im) => im.data.set([0, 0, 0, 255]));
    return v.place(v.picture({ key: "halfpx", width: 200, height: 120 }, () => [v.rect(0, 0, 200, 120, { fill: "#fff" }), v.at({ scale: 20 }, v.place(img, 0.5, 0.5))]), 0, 0);
  } });
  await both(handle, { name: "an opaque shape over text", size, draw: (v) => v.place(v.picture({ key: "over-text", width: 200, height: 120 }, () => [v.rect(0, 0, 200, 120, { fill: "#eee" }), v.rect(5, 5, 10, 10, { fill: "#888" }), v.text("Hidden", { x: 40, y: 60 }, { size: 28, fill: "#c00", halo: "#fff" }), v.rect(20, 20, 160, 80, { fill: "#246" })]), 0, 0) });
  // A building footprint from the map whose edges lie on shared lines without touching (x = 33.6, x = 113.4 and
  // y = 82.8 here) is one simple ring: it meshes whole, in as many passes as a rectangle, where `isSimpleRing`, which
  // counts collinear edges as touching, left it to the ordinary path.
  const footprint: Vec2[] = [[33.6, 34.35], [93.45, 34.35], [113.4, 37.2], [113.4, 48.6], [136.2, 48.6], [136.2, 99.9], [113.4, 99.9], [113.4, 82.8], [33.6, 88.5], [33.6, 82.8], [19.35, 82.8], [19.35, 37.2]];
  await both(handle, { name: "a footprint with two edges on one line", size, draw: (v) => v.place(v.picture({ key: "footprint", width: 200, height: 120 }, () => v.polygon(footprint, { fill: "#c96", stroke: "#433", weight: 1 })), 0, 0) });
  const passes = async (draw: (v: View) => Drawing): Promise<number> => (await shot(handle, { size, draw: (v) => [v.background("#fff"), draw(v)], meshes: true })).passes;
  assert.equal(await passes((v) => v.place(v.picture({ key: "footprint", width: 200, height: 120 }, () => v.polygon(footprint, { fill: "#c96", stroke: "#433", weight: 1 })), 0, 0)), await passes((v) => v.place(v.picture({ key: "box", width: 200, height: 120 }, () => v.rect(20, 20, 70, 80, { fill: "#c96", stroke: "#433", weight: 1 })), 0, 0)), "the footprint draws from meshes alone");
  await both(handle, { name: "text under a clip", size, draw: (v) => v.place(v.picture({ key: "label", width: 200, height: 120 }, () => [v.rect(0, 0, 200, 120, { fill: "#eee" }), v.clip([[0, 0], [120, 0], [120, 120], [0, 120]], v.text("Main Street", { x: 60, y: 60 }, { size: 22, fill: "#222" }))]), 0, 0) });
}

/** Clips by the stencil: a polygon, a union, nested and disjoint clips, a hole (tile path), a forced batch split. */
export async function meshClips(handle: GpuHandle): Promise<void> {
  const size = { width: 200, height: 120 };
  const fillAll = (v: View): Drawing => v.rect(0, 0, 200, 120, { fill: "#2a6" });
  await both(handle, { name: "a polygon clip", size, draw: (v) => v.place(v.picture({ key: "poly", width: 200, height: 120 }, () => v.clip([[20, 10], [180, 30], [120, 110], [30, 90]], fillAll(v))), 0, 0) });
  await both(handle, { name: "a union clip", size, draw: (v) => v.place(v.picture({ key: "union", width: 200, height: 120 }, () => v.clip([[[20, 10], [120, 10], [120, 80], [20, 80]], [[80, 40], [180, 40], [180, 110], [80, 110]]], v.rect(0, 0, 200, 120, { fill: "rgba(30,90,200,0.5)" }))), 0, 0) });
  const disjoint = await both(handle, { name: "disjoint nested clips", size, draw: (v) => v.place(v.picture({ key: "gap", width: 200, height: 120 }, () => [v.rect(0, 0, 200, 120, { fill: "#fff" }), v.clip([[0, 10], [200, 10], [200, 40], [0, 40]], v.clip([[0, 70], [200, 70], [200, 100], [0, 100]], fillAll(v)))]), 0, 0) });
  assert.deepEqual(rgbaAt(disjoint.mesh, [200, 110]).slice(0, 3), [255, 255, 255], "nothing is drawn between disjoint clips");
  const hole = await both(handle, { name: "a clip with a hole", meshed: false, size, draw: (v) => v.place(v.picture({ key: "holed", width: 200, height: 120 }, () => [v.rect(0, 0, 200, 120, { fill: "#fff" }), v.clip([["move", 10, 10], ["line", 190, 10], ["line", 190, 110], ["line", 10, 110], ["close"], ["move", 80, 40], ["line", 80, 80], ["line", 120, 80], ["line", 120, 40], ["close"]], fillAll(v))]), 0, 0) });
  assert.deepEqual(rgbaAt(hole.mesh, [200, 120]).slice(0, 3), [255, 255, 255], "inside the hole is clear");
  // An unrelated text between two clipped fills ends a batch: the clip edge still matches the tile path's.
  await both(handle, { name: "a batch split inside nested clips", size, draw: (v) => v.place(v.picture({ key: "split", width: 200, height: 120 }, () => [
    v.clip([[10.3, 10.3], [190.6, 10.3], [190.6, 110.6], [10.3, 110.6]], [v.clip([[0, 0], [150.4, 0], [150.4, 120], [0, 120]], [v.rect(0, 0, 200, 60, { fill: "#a33" }), v.text("x", { x: 170, y: 100 }, { size: 9, fill: "#000" }), v.rect(0, 60, 200, 60, { fill: "#33a" })])]),
  ]), 0, 0) });
  await both(handle, { name: "a culled nested clip then a visible sibling", size, draw: (v) => v.at({ translate: [-400, 0] }, v.place(v.picture({ key: "cull", width: 700, height: 120 }, () => [v.clip([[0, 0], [100, 0], [100, 120], [0, 120]], v.clip([[10, 10], [90, 10], [90, 90]], fillAll(v))), v.rect(420, 20, 100, 60, { fill: "#a3a" })]), 0, 0)) });
  // A half-opacity placement of overlapping opaque shapes under a round clip composites once.
  await both(handle, { name: "a translucent placement under a round clip", size, draw: (v) => [v.rect(0, 0, 200, 120, { fill: "#fff" }), v.clip(Array.from({ length: 40 }, (_, i): Vec2 => [100 + 50 * Math.cos(i / 6.366), 60 + 50 * Math.sin(i / 6.366)]), v.place(v.picture({ key: "over", width: 200, height: 120 }, () => [v.rect(40, 20, 80, 80, { fill: "#c00" }), v.rect(80, 20, 80, 80, { fill: "#c00" })]), 0, 0, { opacity: 0.5 }))] });
}

/** Hairlines at 0.2, 0.4 and 0.6 device px, at sub-pixel phases, two angles, a non-uniform scale and a shear: continuous and as dark as the tile path's along every 8 px run. */
export async function meshHairlines(handle: GpuHandle): Promise<void> {
  const size = { width: 200, height: 100 };
  for (const [name, m] of [["plain", [1, 0, 0, 1, 0, 0]], ["squashed", [1, 0, 0, 0.5, 0, 25]], ["sheared", [1, 0, 0.4, 1, -10, 0]]] as const) {
    const draw = (v: View): Drawing => v.at({ matrix: m }, v.place(v.picture({ key: `hair-${name}`, width: 200, height: 100 }, () => [
      // A shear inside the picture: a horizontal line keeps its thickness, so it must still be widened.
      v.at({ matrix: [1, 0, 3, 1, -370, 0] }, v.line(105, 90, 290, 90, { stroke: "#000", weight: 0.3 })),
      v.rect(0, 0, 200, 100, { fill: "#fff" }),
      [0.2, 0.4, 0.6].flatMap((w, i) => [v.line(5, 10 + i * 25 + i * 0.3, 195, 14 + i * 25, { stroke: "#000", weight: w * 2 }), v.line(10 + i * 60, 5, 40 + i * 60, 95, { stroke: "#000", weight: w * 2 })]),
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

/** One drawing shared by several picture bodies (as a map's tiles share a layer) compiles once; a background in it fills each picture's own box. */
export async function meshShared(handle: GpuHandle): Promise<void> {
  const size = { width: 200, height: 120 };
  const draw = (v: View): Drawing => {
    const body = [v.background("#dde"), ...Array.from({ length: 300 }, (_, i) => v.circle((i * 37) % 200, (i * 53) % 120, 3, { fill: "#383" }))];
    return [
      v.place(v.picture({ key: "a", width: 100, height: 60 }, () => v.clip([[0, 0], [100, 0], [100, 60], [0, 60]], body)), 0, 0),
      v.place(v.picture({ key: "b", width: 100, height: 120 }, () => [v.rect(0, 0, 1, 1, { fill: "#000" }), v.clip([[100, 0], [200, 0], [200, 120], [100, 120]], body)]), 0, 0),
      v.at({ scale: 0.5, translate: [0, 120] }, v.place(v.picture({ key: "c", width: 200, height: 120 }, () => v.clip([[0, 0], [200, 0], [200, 120], [0, 120]], body)), 0, 0)),
    ];
  };
  await both(handle, { name: "a shared body", size, draw });
  const s = await shot(handle, { size, draw, meshes: true });
  // Picture b's one-node prefix and c's scale do not stop the shared run's chunks from being shared (same step).
  assert.ok(s.compiled <= 8, `the shared body compiles once per step and run (${s.compiled} chunks)`);
}

/** Warm, uncached, released, CPU-kept and new-renderer frames give the same bytes; a zoom history ends where a cold render does. */
export async function meshCache(handle: GpuHandle): Promise<void> {
  const size = { width: 200, height: 120 };
  const rec = new SceneRecorder(size, { text: await openTextMeasurer() });
  const at = (s: number) => rec.record((v) => v.at({ scale: s }, v.place(v.picture({ key: "art", width: 200, height: 120 }, () => [art(v), v.text("Label", { x: 60, y: 100 }, { size: 12, fill: "#000" })]), 0, 0))).scene;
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
  const scene = rec.record((v) => v.place(v.picture({ key: "art", width: 200, height: 120 }, () => art(v)), 0, 0)).scene;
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

/** A large picture drawn the same two frames running keeps its layer; the next still frame composites it, with the same bytes; moved, it draws from meshes again. */
export async function meshStill(handle: GpuHandle): Promise<void> {
  const size = { width: 200, height: 120 };
  const rec = new SceneRecorder(size, { text: await openTextMeasurer() });
  // 2,100 nodes: a large picture (mesh-still.ts).
  const dots = (v: View): Drawing => [Array.from({ length: 2100 }, (_, i) => v.circle((i * 37) % 200, (i * 53) % 120, 2.5, { fill: "#5a4", stroke: "#232", weight: 0.6 })), v.text("Still", { x: 70, y: 60 }, { size: 20, fill: "#000", halo: "#fff" })];
  const at = (x: number, opacity: number) => rec.record((v) => [v.background("#fff"), v.at({ translate: [x, 0] }, v.place(v.picture({ key: `dots ${String(opacity)}`, width: 200, height: 120 }, () => dots(v)), 0, 0, { opacity }))]).scene;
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
    assert.ok(r.held.tileBytes > 0, "the kept layer is held with the picture rasters");
  } finally {
    r.destroy();
  }
}
