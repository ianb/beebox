// The frame's buffer arena (plan:dapple-memory, Track 10): once a scene
// is warm, a frame of shapes, gradients, a clip, an effect, a mesh symbol and
// text makes no GPU buffers but its readback; a frame needing more than a page
// grows the arena once; and its pixels match a renderer that keeps nothing. A
// large page ages out under small slices, and a page the device failed to
// allocate is not used again.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import type { GpuHandle } from "../../src/device/open.js";
import { openTextMeasurer } from "../../src/device/open.js";
import { BufferArena } from "../../src/gpu/arena.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import { GpuRenderError } from "../../src/scene/errors.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

let gpu: GpuHandle | undefined;
before(async () => {
  gpu = await sharedGpu();
});

const scene = (d: DrawTools, x: number): Drawing => [
  d.background("#fff"),
  d.rect(10 + x, 10, 80, 50, { fill: { kind: "linear-gradient", x1: 10, y1: 0, x2: 90, y2: 0, stops: [[0, "#f00"], [1, "#00f"]] }, stroke: "#000", strokeWidth: 2 }),
  d.group({ effects: { blur: 3 } }, d.circle(150 + x, 40, 20, { fill: "#3a3" })),
  d.clip([[0, 70], [200, 70], [200, 110], [0, 110]], d.circle(60 + x, 90, 30, { fill: "#a3a" })),
  d.group({ translate: [x, 0] }, d.use(d.symbol({ key: "map", width: 200, height: 120 }, () => [d.rect(120, 70, 60, 40, { fill: "#cc8" }), d.text("Main St", { x: 150, y: 95 }, { fontSize: 12, fill: "#222" })]), 0, 0)),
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
      // The camera moves a whole device pixel each frame (ratio 2): the mesh symbol's chunks stay, its batch's uniforms change.
      const px = await warm.render(rec.record((d) => scene(d, i * 0.5)).scene, 2);
      perFrame.push(made);
      device.createBuffer = make;
      assert.deepEqual(px.data, (await cold.render(rec.record((d) => scene(d, i * 0.5)).scene, 2)).data, `frame ${String(i)} as an uncached renderer draws it`);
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

test("a large page stops being used once no slice needs it, though small slices go on every frame", (t) => {
  if (gpu === undefined) {
    t.skip("Dawn found no GPU adapter on this machine");
    return;
  }
  const arena = new BufferArena(gpu.device);
  try {
    arena.beginFrame();
    arena.write(new Uint8Array(5 * 1024 * 1024));
    arena.write(new Uint8Array(16));
    assert.equal(arena.bytes.gpu, (8 + 4) * 1024 * 1024, "an 8 MB page for the large slice, a 4 MB page for the small one");
    for (let frame = 0; frame < 240; frame++) {
      arena.beginFrame();
      arena.write(new Uint8Array(16));
    }
    assert.deepEqual(arena.bytes, { gpu: 4 * 1024 * 1024, cpu: 4 * 1024 * 1024 }, "the large page and its CPU copy are freed");
  } finally {
    arena.destroy();
  }
});

test("a frame whose arena page failed to allocate draws correctly on the next frame", async (t) => {
  if (gpu === undefined) {
    t.skip("Dawn found no GPU adapter on this machine");
    return;
  }
  const device = gpu.device;
  const rec = new SceneRecorder({ width: 200, height: 120 }, { text: await openTextMeasurer() });
  const r = new GpuRenderer(gpu);
  const cold = new GpuRenderer(gpu, { caches: false });
  const make = device.createBuffer.bind(device);
  try {
    // The arena's first page comes back invalid, as an allocation the device refused does: its size is reported all the same.
    let failed = 0;
    device.createBuffer = (d: GPUBufferDescriptor): GPUBuffer => {
      if (failed > 0 || d.size !== 4 * 1024 * 1024 || (d.usage & GPUBufferUsage.MAP_READ) !== 0) return make(d);
      failed++;
      return make({ ...d, usage: d.usage | GPUBufferUsage.MAP_READ });
    };
    await assert.rejects(r.render(rec.record((d) => scene(d, 0)).scene, 2), (e: unknown) => e instanceof GpuRenderError, "the frame on the invalid page fails");
    assert.equal(failed, 1, "the arena's page was the buffer that failed");
    device.createBuffer = make;
    assert.equal(r.held.arenaBytes, 0, "the failed frame's pages are dropped");
    const px = await r.render(rec.record((d) => scene(d, 0)).scene, 2);
    assert.deepEqual(px.data, (await cold.render(rec.record((d) => scene(d, 0)).scene, 2)).data, "the next frame draws what an uncached renderer draws");
  } finally {
    device.createBuffer = make;
    r.destroy();
    cold.destroy();
  }
});

test("a page allocation failure in a frame whose encoding then throws still drops the pages", async (t) => {
  if (gpu === undefined) {
    t.skip("Dawn found no GPU adapter on this machine");
    return;
  }
  const device = gpu.device;
  const rec = new SceneRecorder({ width: 200, height: 120 }, { text: await openTextMeasurer() });
  const r = new GpuRenderer(gpu);
  const cold = new GpuRenderer(gpu, { caches: false });
  const make = device.createBuffer.bind(device);
  // A present target without COPY_DST: encoding throws after the arena allocated its page.
  const target = device.createTexture({ size: [400, 240], format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT });
  try {
    let failed = 0;
    device.createBuffer = (d: GPUBufferDescriptor): GPUBuffer => {
      if (failed > 0 || d.size !== 4 * 1024 * 1024 || (d.usage & GPUBufferUsage.MAP_READ) !== 0) return make(d);
      failed++;
      return make({ ...d, usage: d.usage | GPUBufferUsage.MAP_READ });
    };
    await assert.rejects(r.present(rec.record((d) => scene(d, 0)).scene, { ratio: 2, target }), (e: unknown) => e instanceof GpuRenderError && e.message.includes("COPY_DST"), "encoding throws at the target check");
    assert.equal(failed, 1, "the arena's page was the buffer that failed");
    device.createBuffer = make;
    assert.equal(r.held.arenaBytes, 0, "the invalid page is dropped although encoding threw first");
    const px = await r.render(rec.record((d) => scene(d, 0)).scene, 2);
    assert.deepEqual(px.data, (await cold.render(rec.record((d) => scene(d, 0)).scene, 2)).data, "the next valid frame draws what an uncached renderer draws");
  } finally {
    device.createBuffer = make;
    target.destroy();
    r.destroy();
    cold.destroy();
  }
});
