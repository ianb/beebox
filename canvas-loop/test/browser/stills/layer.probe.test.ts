// The perf probe on a figure whose under still is an image
// (plan:canvas-loop-tiles, Track 4): the canvas presents a foreground scene,
// not the recorded one, and the probe must still tie each present to its
// draw, so a pan's input gets its submission time. Its own process: the probe
// starts only when `__canvasLoopPerf` is set before the module loads.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { StillsDecl, View } from "../../../src/core/tea.js";
import { openTextMeasurer } from "../../../src/device/open.js";
import type { GpuHandle } from "../../../src/device/open.js";
import type { GpuLease } from "../../../src/browser/scene/shared-gpu.js";
import type { SurfaceRenderer } from "../../../src/browser/scene/surface.js";
import { emptyWork } from "../../../src/gpu/renderer.js";

Object.assign(globalThis, { __canvasLoopPerf: {}, GPUTextureUsage: Reflect.get(globalThis, "GPUTextureUsage") ?? { RENDER_ATTACHMENT: 16, COPY_DST: 2 } });
const { probe } = await import("../../../src/browser/perf-probe.js");
const { SceneSurface } = await import("../../../src/browser/scene/surface.js");

const STILLS: StillsDecl = { ground: { width: 200, height: 100, draw: (v) => v.rect(0, 0, 200, 100, { fill: "#ccddee" }) } };

const renderer = (): SurfaceRenderer => ({
  prepare: async () => [],
  present: async (scene, o) => void o.submitted?.({ scene, width: o.target.width, height: o.target.height, ratio: o.ratio }),
  release: () => {},
  destroy: () => {},
  held: { textures: 0, bytes: 0, inUse: 0, images: 0, imageBytes: 0, strokes: 0, geometry: 0, tiles: 0, tileBytes: 0, arenaBytes: 0, arenaCpu: 0, meshBuffers: 0, meshTargets: 0, meshCpu: 0, meshChunks: 0 },
  // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface and the probe read only these stats
  stats: { pictures: [], work: emptyWork(), turns: { tilesRefused: 0 }, cpu: {}, tilesDrawn: 0, tileHits: 0 } as unknown as SurfaceRenderer["stats"],
});

test("each present of a built frame is tied to its draw", async () => {
  assert.ok(probe !== undefined);
  const canvas = { width: 120, height: 80, style: {}, getContext: () => ({ configure: () => {}, unconfigure: () => {}, getCurrentTexture: () => ({ width: 120, height: 80 }) }) };
  // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface and the probe read only the device's queue
  const lease: GpuLease = { gpu: { device: { queue: { onSubmittedWorkDone: async () => {} } } } as unknown as GpuHandle, onLost: () => {}, release: () => {} };
  const s = new SceneSurface({
    // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface uses getContext("webgpu"), style and the backing size
    canvas: canvas as unknown as HTMLCanvasElement,
    size: { width: 120, height: 80 },
    ratio: 1,
    seed: 1,
    decl: {},
    // eslint-disable-next-line no-restricted-syntax -- test stand-in: the model is the camera's x
    draw: (v, x) => [(v as View).background("#dfe8d8"), (v as View).at({ translate: [x as number, 0] }, (v as View).place((v as View).still("ground"), 0, 0, { under: true })), (v as View).group({}, [])],
    text: await openTextMeasurer(),
    colors: () => [0, 0, 0, 1],
    lease,
    onError: (e) => assert.fail(String(e)),
    stills: STILLS,
    stillImages: new Set(["ground"]),
    onUnder: () => {},
    makeRenderer: renderer,
  });
  probe.take();
  s.draw(5, {});
  await s.settled();
  s.draw(9, {});
  await s.settled();
  assert.deepEqual(probe.take().presents.map((p) => [p.draw, p.again]), [[1, false], [2, false]]);
});
