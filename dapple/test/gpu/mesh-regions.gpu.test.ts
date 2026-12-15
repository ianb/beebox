// Compare the isolated placement shortcut with the ordinary mesh pass over
// a transparent group, and a spatially queried symbol with just its near art.
import assert from "node:assert/strict";
import { test } from "node:test";
import { openTextMeasurer } from "../../src/device/open.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

test("an isolated mesh resolves like a transparent group, through the last partial band", async (t) => {
  const gpu = await sharedGpu();
  if (gpu === undefined) return t.skip("Dawn found no GPU adapter");
  const renderer = new GpuRenderer(gpu);
  const rec = new SceneRecorder({ width: 680, height: 690 });
  const at = (side: number, group: boolean) => rec.record((d) => {
    const art = d.symbol({ key: "art", deps: [side] }, () => [
      d.rect(1, 1, side, side, { fill: "#52a8" }),
      d.clip([[0, 0], [side, 0], [side, side]], d.circle(side / 2, side / 2, side / 2, { fill: "#da58" })),
      d.line(2, side - 1, side, side - 1, { stroke: "#0df", strokeWidth: 2 }),
    ]);
    const options = { opacity: 0.61 };
    return [d.background("#fd9"), group ? d.group({ ...options, isolate: true }, d.use(art, 11, 17)) : d.use(art, 11, 17, options)];
  }).scene;
  try {
    for (const side of [610, 43, 260, 610]) {
      const reference = await renderer.render(at(side, true), 1);
      const passes = renderer.stats.passes;
      const area = renderer.stats.work.totals.composited;
      const actual = await renderer.render(at(side, false), 1);
      assert.deepEqual(actual.data, reference.data);
      assert.ok(renderer.stats.passes < passes);
      assert.ok(renderer.stats.work.totals.composited < area);
      assert.equal(renderer.stats.copies, side === 610 ? 2 : 0);
    }
    renderer.release();
    assert.equal(renderer.held.meshTargets, 0);
  } finally {
    renderer.destroy();
  }
});

test("distant ink in a shared run leaves the visible clip, overlaps and text unchanged across steps", async (t) => {
  const gpu = await sharedGpu();
  if (gpu === undefined) return t.skip("Dawn found no GPU adapter");
  const rec = new SceneRecorder({ width: 250, height: 160 }, { text: await openTextMeasurer() });
  const warm = new GpuRenderer(gpu);
  const cold = new GpuRenderer(gpu, { caches: false });
  const at = (...[scale, pan, full]: [number, number, boolean]) => rec.record((d) => {
    const art = d.symbol({ key: full ? "world" : "near" }, () => [
      d.rect(0, 0, 9, 7, { fill: "#58d8" }),
      full && d.circle(3000, 3, 3, { fill: "#f00" }),
      d.clip([[1, 1], [9, 1], [7, 6], [5, 3], [1, 6]], d.circle(5, 4, 4, { fill: "#f538" })),
      full && d.circle(-3000, 3, 3, { fill: "#0f0" }),
      d.text("A", { x: 2, y: 5 }, { fontSize: 3, fill: "#fff" }),
    ]);
    return d.clip([[2, 4], [222, 4], [240, 142], [2, 150]],
      d.group({ scale, translate: [pan, 3.2] }, d.use(art, 0, 0, { opacity: 0.75 })));
  }).scene;
  try {
    for (const scale of [7.99, 8.01, 16.01, 32.01, 8.01]) {
      for (const pan of [11.49, 11.51]) {
        const wanted = await cold.render(at(scale, pan, false), 1);
        const got = await warm.render(at(scale, pan, true), 1);
        assert.deepEqual(got.data, wanted.data);
        assert.equal(warm.stats.meshes.placements, 1);
        if (pan === 11.51) assert.equal(warm.stats.meshes.compiled, 0);
      }
    }
  } finally {
    warm.destroy();
    cold.destroy();
  }
});

test("a still layer follows the visible clip when only the clip changes", async (t) => {
  const gpu = await sharedGpu();
  if (gpu === undefined) return t.skip("Dawn found no GPU adapter");
  const rec = new SceneRecorder({ width: 240, height: 120 });
  const renderer = new GpuRenderer(gpu);
  const at = (x: number) => rec.record((d) => {
    const art = d.symbol({ key: "dots" }, () => Array.from({ length: 1024 }, (_, i) =>
      d.rect((i % 64) * 4, Math.floor(i / 64) * 7, 3, 5, { fill: "#d62" })));
    return d.clip([[x, 0], [x + 100, 0], [x + 100, 120], [x, 120]], d.use(art, 0, 0));
  }).scene;
  try {
    const first = await renderer.render(at(0), 1);
    await renderer.render(at(0), 1);
    assert.deepEqual((await renderer.render(at(0), 1)).data, first.data);
    assert.equal(renderer.stats.meshes.still, 1);
    const moved = await renderer.render(at(130), 1);
    assert.equal(renderer.stats.meshes.still, 0);
    assert.notDeepEqual(moved.data, first.data);
    renderer.release();
    assert.deepEqual((await renderer.render(at(130), 1)).data, moved.data);
  } finally {
    renderer.destroy();
  }
});

test("a compact isolated mesh reuses only the inner layer, leaving plain placements batched", async (t) => {
  const gpu = await sharedGpu();
  if (gpu === undefined) return t.skip("Dawn found no GPU adapter");
  const rec = new SceneRecorder({ width: 240, height: 240 });
  const warm = new GpuRenderer(gpu);
  const cold = new GpuRenderer(gpu, { caches: false });
  const scene = (...[scale, opacity, clipped]: [number, number, boolean]) => rec.record((d) => {
    const art = d.symbol({ key: "dots" }, () => Array.from({ length: 64 }, (_, i) =>
      d.circle((i % 8) * 8 + 5, Math.floor(i / 8) * 8 + 5, 5, { fill: "#d62a" })));
    const placed = d.group({ scale }, d.use(art, 0, 0, { opacity }));
    return [d.background("#ace"), clipped ? d.clip([[0, 0], [210, 0], [210, 210], [0, 210]], placed) : placed];
  }).scene;
  try {
    const check = async (...[scale, opacity, clipped, hits]: [number, number, boolean, number]): Promise<void> => {
      const s = scene(scale, opacity, clipped);
      const expected = await cold.render(s, 1);
      assert.deepEqual((await warm.render(s, 1)).data, expected.data);
      assert.equal(warm.stats.meshes.still, hits);
    };
    await check(1, 1, true, 0);
    await check(1, 1, true, 0);
    await check(1, 0.5, true, 1);
    await check(1, 1, false, 0);
    for (let i = 0; i < 3; i++) await check(3, 1, true, 0);
    assert.equal(warm.held.tileBytes, 0);
  } finally {
    warm.destroy();
    cold.destroy();
  }
});
