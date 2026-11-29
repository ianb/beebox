// The coverage atlas's two formats (plan:canvas-loop-memory, Track 4): r16float
// (2 bytes a texel, used where an adapter cannot blend r32float) and r32float,
// on one adapter that can blend both. The fixtures hold the parity criteria
// against the frozen references in either format. A stress scene (paths of
// many overlapping, opposing and holed rings, whose signed sums run far past
// the final clamp) holds r32float to clear holes and solid insides, and
// reports how far r16float drifts from it.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { TestContext } from "node:test";
import type { PathCommand, Vec2 } from "../../src/core/paint.js";
import type { Drawing, View } from "../../src/core/tea.js";
import type { GpuHandle } from "../../src/device/open.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";
import type { Scene } from "../../src/scene/nodes.js";
import { frozen } from "./brush-cases.js";
import { parity } from "./compare.js";
import { CASE_NAMES, drawDraft, fixtures } from "./fixtures.js";
import { SHAPE_CELLS, drawShapesDraft } from "./shapes.js";

let gpu: GpuHandle | undefined;
before(async () => {
  gpu = await sharedGpu();
});

/** The shared device under each atlas format; undefined (skipped) unless it can blend r32float. */
function formats(t: TestContext): { r32: GpuHandle; r16: GpuHandle } | undefined {
  if (gpu === undefined) {
    t.skip("Dawn found no GPU adapter on this machine");
    return undefined;
  }
  if (gpu.atlasFormat !== "r32float") {
    t.skip("this adapter cannot blend r32float: only r16float runs here");
    return undefined;
  }
  return { r32: gpu, r16: { ...gpu, atlasFormat: "r16float" } };
}

async function render(...[handle, scene, ratio]: [GpuHandle, Scene, number]): Promise<Uint8Array> {
  const r = new GpuRenderer(handle);
  try {
    return (await r.render(scene, ratio)).data;
  } finally {
    r.destroy();
  }
}

test("the fixtures meet the parity criteria with an r16float coverage atlas", async (t) => {
  const h = formats(t);
  if (h === undefined) return;
  const list = fixtures([...CASE_NAMES], 6);
  const big = { width: 1280, height: 760 };
  const comp = new SceneRecorder(big).record((v) => drawDraft(v, list.flatMap((f) => f.nodes))).scene;
  const compRef = await frozen("compositing", big);
  const small = { width: 640, height: 600 };
  const shapes = new SceneRecorder(small).record((v) => drawShapesDraft(v)).scene;
  const shapesRef = await frozen("shapes", small);
  const fail: string[] = [];
  for (const [name, handle] of Object.entries(h)) {
    const c = await render(handle, comp, 1);
    const s = await render(handle, shapes, 1);
    const rows = [...list.map((f) => ({ name: f.name, ...parity({ ref: compRef, gpu: c }, { ...big, rect: f.rect }) })), ...SHAPE_CELLS.map((cell) => ({ name: cell.name, ...parity({ ref: shapesRef, gpu: s }, { ...small, rect: cell.rect }) }))];
    for (const r of rows) if (!r.pass) fail.push(`${name} ${r.name}: flat ${String(r.flat)}% edge ${String(r.edgeMean)}`);
  }
  assert.deepEqual(fail, []);
});

/** `n` rings round (cx, cy), each a little offset and turned, wound one way (`dir` 1) or the other. */
function rings(...[n, a]: [number, { cx: number; cy: number; r: number; dir: 1 | -1; sides: number }]): PathCommand[] {
  const out: PathCommand[] = [];
  for (let k = 0; k < n; k++) {
    const turn = k * 0.37;
    const ox = Math.sin(k * 1.3) * 0.43;
    const oy = Math.cos(k * 0.7) * 0.41;
    for (let i = 0; i < a.sides; i++) {
      const th = turn + (a.dir * i * 2 * Math.PI) / a.sides;
      out.push([i === 0 ? "move" : "line", a.cx + ox + a.r * Math.cos(th), a.cy + oy + a.r * Math.sin(th)]);
    }
    out.push(["close"]);
  }
  return out;
}

const stress = (v: View): Drawing => [
  v.background("#fff"),
  // 96 overlapping rings one way, then 96 smaller the other: winding 96 round a hole of winding 0.
  v.path([...rings(96, { cx: 60, cy: 60, r: 50, dir: 1, sides: 7 }), ...rings(96, { cx: 60, cy: 60, r: 24, dir: -1, sides: 9 })], { fill: "#123" }),
  // Opposing pairs: each ring wound both ways, so every sum cancels to zero (nothing drawn) through large intermediates.
  v.path([...rings(64, { cx: 180, cy: 60, r: 48, dir: 1, sides: 11 }), ...rings(64, { cx: 180, cy: 60, r: 48, dir: -1, sides: 11 })], { fill: "#a20" }),
  // A star of many windings: a ring visiting 61 points 29 apart.
  v.polygon(Array.from({ length: 61 }, (_, i): Vec2 => [300 + 50 * Math.cos((i * 29 * 2 * Math.PI) / 61), 60 + 50 * Math.sin((i * 29 * 2 * Math.PI) / 61)]), { fill: "#262" }),
];

// Measured 2026-11-28 (Apple M-series, Dawn): r16float drifts past the parity criteria from about 16 opposing
// windings in one pixel (n 16 cancelled: flat 97.6%, max 14/255; n 64: flat 55%, max 174/255), so a device that
// can blend r32float keeps it. This scene's r16float error is printed, not held.
test("many overlapping, opposing and holed edges in one pixel: the r32float atlas keeps holes and cancelled rings clear", async (t) => {
  const h = formats(t);
  if (h === undefined) return;
  const size = { width: 360, height: 120 };
  const scene = new SceneRecorder(size).record(stress).scene;
  const [ref, half] = [await render(h.r32, scene, 2), await render(h.r16, scene, 2)];
  const p = parity({ ref, gpu: half }, { width: 720, height: 240, rect: [0, 0, 720, 240] });
  let max = 0;
  for (let i = 0; i < ref.length; i++) max = Math.max(max, Math.abs((ref[i] ?? 0) - (half[i] ?? 0)));
  t.diagnostic(`r16float against r32float: flat ${String(p.flat)}% edge ${String(p.edgeMean)} max ${String(max)}/255`);
  // Below white, per channel, at device pixel (x, y).
  const ink = (x: number, y: number): number => Math.max(...[0, 1, 2].map((k) => 255 - (ref[(y * 720 + x) * 4 + k] ?? 0)));
  for (const [x, y] of [[120, 120], [110, 110], [130, 128]] as const) assert.ok(ink(x, y) <= 1, `the hole is clear at ${String(x)},${String(y)}: ${String(ink(x, y))}`);
  for (const [x, y] of [[360, 120], [330, 100], [390, 140], [300, 120]] as const) assert.ok(ink(x, y) <= 1, `the cancelled rings draw nothing at ${String(x)},${String(y)}: ${String(ink(x, y))}`);
  // Solid inside the stack and the star: #123 is 0x11 0x22 0x33 below white by 238 221 204.
  for (const [x, y] of [[60, 120], [180, 120], [600, 120]] as const) assert.ok(ink(x, y) >= 190, `solid at ${String(x)},${String(y)}: ${String(ink(x, y))}`);
});
