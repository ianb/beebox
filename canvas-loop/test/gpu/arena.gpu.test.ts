// The frame's buffer arena (plan:canvas-loop-memory, Track 10): once a scene
// is warm, a frame of shapes, gradients, a clip, an effect, a mesh picture and
// text makes no GPU buffers but its readback; a frame needing more than a page
// grows the arena once; and its pixels match a renderer that keeps nothing.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Drawing, View } from "../../src/core/tea.js";
import type { GpuHandle } from "../../src/device/open.js";
import { openTextMeasurer } from "../../src/device/open.js";
import { BufferArena } from "../../src/gpu/arena.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

let gpu: GpuHandle | undefined;
before(async () => {
  gpu = await sharedGpu();
});

const scene = (v: View, x: number): Drawing => [
  v.background("#fff"),
  v.rect(10 + x, 10, 80, 50, { fill: { kind: "linear-gradient", x1: 10, y1: 0, x2: 90, y2: 0, stops: [[0, "#f00"], [1, "#00f"]] }, stroke: "#000", weight: 2 }),
  v.group({ effects: { blur: 3 } }, v.circle(150 + x, 40, 20, { fill: "#3a3" })),
  v.clip([[0, 70], [200, 70], [200, 110], [0, 110]], v.circle(60 + x, 90, 30, { fill: "#a3a" })),
  v.at({ translate: [x, 0] }, v.place(v.picture({ key: "map", width: 200, height: 120 }, () => [v.rect(120, 70, 60, 40, { fill: "#cc8" }), v.text("Main St", { x: 150, y: 95 }, { size: 12, fill: "#222" })]), 0, 0)),
];

test("a warm frame makes no GPU buffers but its readback, and draws what an uncached renderer draws", async (t) => {
  if (gpu === undefined) {
    t.skip("Dawn found no GPU adapter on this machine");
    return;
  }
  const device = gpu.device;
  const rec = new SceneRecorder({ width: 200, height: 120 }, { text: await openTextMeasurer() });
  const warm = new GpuRenderer(gpu);
  const cold = new GpuRenderer(gpu, { caches: false });
  const make = device.createBuffer.bind(device);
  let made = 0;
  try {
    device.createBuffer = (d: GPUBufferDescriptor): GPUBuffer => {
      if ((d.usage & GPUBufferUsage.MAP_READ) === 0) made++;
      return make(d);
    };
    const perFrame: number[] = [];
    for (let i = 0; i < 6; i++) {
      made = 0;
      // The camera moves a whole device pixel each frame (ratio 2): the mesh picture's chunks stay, its batch's uniforms change.
      const px = await warm.render(rec.record((v) => scene(v, i * 0.5)).scene, 2);
      perFrame.push(made);
      device.createBuffer = make;
      assert.deepEqual(px.data, (await cold.render(rec.record((v) => scene(v, i * 0.5)).scene, 2)).data, `frame ${String(i)} as an uncached renderer draws it`);
      device.createBuffer = (d: GPUBufferDescriptor): GPUBuffer => {
        if ((d.usage & GPUBufferUsage.MAP_READ) === 0) made++;
        return make(d);
      };
    }
    t.diagnostic(`buffers made per frame: ${perFrame.join(", ")}`);
    assert.deepEqual(perFrame.slice(2), [0, 0, 0, 0], "warm frames make none");
  } finally {
    device.createBuffer = make;
    warm.destroy();
    cold.destroy();
  }
});

test("slices are aligned, a slice larger than a page gets a page of its own, and pages are reused frame after frame", (t) => {
  if (gpu === undefined) {
    t.skip("Dawn found no GPU adapter on this machine");
    return;
  }
  const arena = new BufferArena(gpu.device);
  try {
    const align = gpu.device.limits.minStorageBufferOffsetAlignment;
    for (let frame = 0; frame < 3; frame++) {
      arena.beginFrame();
      const a = arena.write(new Float32Array(3));
      const b = arena.write(new Uint8Array(5));
      const big = arena.write(new Float32Array(2 * 1024 * 1024));
      assert.equal(a.offset, 0);
      assert.equal(b.offset % align, 0, "every slice starts aligned");
      assert.equal(b.size, 16, "a slice is at least 16 bytes, whole words");
      assert.ok(big.buffer !== a.buffer && big.size === 8 * 1024 * 1024, "an 8 MB slice gets a page of its own");
    }
    assert.equal(arena.created, 2, "two pages, made once");
  } finally {
    arena.destroy();
  }
});
