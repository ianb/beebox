// Bind groups are kept between frames by what they bind (bind-groups.ts, plan:dapple-memory, Track 14): once
// a scene is warm, a frame of shapes, a gradient, a clip, a blur, images, a mesh symbol and text makes none, and
// draws what an uncached renderer draws.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import type { GpuHandle } from "../../src/device/open.js";
import { openTextMeasurer } from "../../src/device/open.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

let gpu: GpuHandle | undefined;
before(async () => {
  gpu = await sharedGpu();
});

const photo = new Uint8Array(16 * 16 * 4).map((_, i) => (i % 4 === 3 ? 255 - (i % 64) : (i * 37) % 256));
const image = (d: DrawTools, key: string): Drawing => d.use(d.pixels({ key, width: 16, height: 16 }, (im) => im.data.set(photo)), 0, 0);

const scene = (d: DrawTools, x: number): Drawing => [
  d.background("#fff"),
  d.rect(10 + x, 10, 80, 50, { fill: { kind: "linear-gradient", x1: 10, y1: 0, x2: 90, y2: 0, stops: [[0, "#f00"], [1, "#00f"]] }, stroke: "#000", strokeWidth: 2 }),
  d.group({ effects: { blur: 3 } }, d.circle(150 + x, 40, 20, { fill: "#3a3" })),
  d.clip([[0, 70], [200, 70], [200, 110], [0, 110]], d.circle(60 + x, 90, 30, { fill: "#a3a" })),
  d.group({ translate: [170 + x, 80], scale: 2 }, image(d, "top")),
  d.group({ translate: [x, 0] }, d.use(d.symbol({ key: "map", width: 200, height: 120 }, () => [d.rect(120, 70, 60, 40, { fill: "#cc8" }), d.text("Main St", { x: 150, y: 95 }, { fontSize: 12, fill: "#222" }), d.group({ translate: [100, 20], scale: 2 }, image(d, "inside"))]), 0, 0)),
];

test("a warm frame makes no bind groups, and draws what an uncached renderer draws", async (t) => {
  if (gpu === undefined) {
    t.skip("Dawn found no GPU adapter on this machine");
    return;
  }
  const device = gpu.device;
  const rec = new SceneRecorder({ width: 200, height: 120 }, { text: await openTextMeasurer() });
  const warm = new GpuRenderer(gpu);
  const cold = new GpuRenderer(gpu, { caches: false });
  const make = device.createBindGroup.bind(device);
  let made = 0;
  const counting = (d: GPUBindGroupDescriptor): GPUBindGroup => {
    made++;
    return make(d);
  };
  try {
    const perFrame: number[] = [];
    const meshes: number[] = [];
    for (let i = 0; i < 6; i++) {
      made = 0;
      device.createBindGroup = counting;
      // The camera moves a whole device pixel each frame (ratio 2): the slices land where they did, their contents change.
      const px = await warm.render(rec.record((d) => scene(d, i * 0.5)).scene, 2);
      device.createBindGroup = make;
      perFrame.push(made);
      meshes.push(warm.stats.meshes.placements);
      assert.deepEqual(px.data, (await cold.render(rec.record((d) => scene(d, i * 0.5)).scene, 2)).data, `frame ${String(i)} as an uncached renderer draws it`);
    }
    t.diagnostic(`bind groups made per frame: ${perFrame.join(", ")}`);
    assert.ok(meshes.every((n) => n > 0), "the symbol is drawn from meshes every frame");
    assert.ok((perFrame[0] ?? 0) > 0, "the first frame makes its groups");
    assert.deepEqual(perFrame.slice(2), [0, 0, 0, 0], "warm frames make none");
  } finally {
    device.createBindGroup = make;
    warm.destroy();
    cold.destroy();
  }
});
