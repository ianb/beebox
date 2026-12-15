// Image eviction (plan:dapple-memory, Track 7): a decoded image file's
// texture, or a `pixels` image's that a reused still layer holds, goes after
// 120 rendered frames or 10 s without a sample (a kept still layer reused does
// not sample it), and comes back from the pixels its version holds, with the
// same bytes.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import type { GpuHandle } from "../../src/device/open.js";
import { openTextMeasurer } from "../../src/device/open.js";
import { ImageCache } from "../../src/gpu/images.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import type { Pixels } from "../../src/gpu/renderer.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import type { PixelsVersion } from "../../src/scene/nodes.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

let gpu: GpuHandle | undefined;
before(async () => {
  gpu = await sharedGpu();
});

/** A 16×16 decoded image file: a gradient, half transparent at one corner. */
function photo(...[key, asset]: [string, boolean]): PixelsVersion {
  const data = new Uint8Array(16 * 16 * 4);
  for (let i = 0; i < 256; i++) data.set([(i % 16) * 16, Math.floor(i / 16) * 16, 128, i < 32 ? 128 : 255], i * 4);
  return { kind: "pixels", key, width: 16, height: 16, deps: undefined, data, ...(asset ? { asset: true as const } : {}) };
}

for (const asset of [true, false]) test(`${asset ? "an asset" : "a pixels"} image unsampled for 120 frames, while a reused still layer shows it, is freed and drawn again the same`, async (t) => {
  if (gpu === undefined) {
    t.skip("Dawn found no GPU adapter on this machine");
    return;
  }
  const handle = gpu;
  const images = new Map([["photo", photo("photo", true)]]);
  const rec = new SceneRecorder({ width: 200, height: 120 }, { text: await openTextMeasurer(), images });
  const src = photo("p", false);
  const image = (d: DrawTools): Drawing => d.use(asset ? d.image("photo") : d.pixels({ key: "p", width: 16, height: 16 }, (im) => im.data.set(src.data)), 0, 0);
  // 2,100 nodes: a large symbol, whose still frames reuse a kept layer (placement-cache.ts).
  const body = (d: DrawTools): Drawing => [Array.from({ length: 2100 }, (_, i) => d.circle((i * 37) % 200, (i * 53) % 120, 2, { fill: "#5a4" })), d.group({ translate: [40, 20], scale: 4 }, image(d))];
  const at = (x: number) => rec.record((d) => [d.background("#fff"), d.group({ translate: [x, 0] }, d.use(d.symbol({ key: "map", width: 200, height: 120 }, () => body(d)), 0, 0))]).scene;
  const empty = rec.record((d) => d.background("#fff")).scene;
  const fresh = async (x: number): Promise<Pixels> => {
    const other = new GpuRenderer(handle);
    try {
      return await other.render(at(x), 2);
    } finally {
      other.destroy();
    }
  };
  const r = new GpuRenderer(handle);
  try {
    for (let i = 0; i < 3; i++) await r.render(at(0), 2);
    assert.equal(r.stats.meshes.still, 1, "the third frame reuses the kept layer");
    assert.ok(r.held.imageBytes > 0, "the image is on the GPU");
    // Frames 0 and 1 sample it (the second keeps the layer); from frame 2 on, the layer is reused.
    for (let i = 0; i < 118; i++) await r.render(at(0), 2);
    assert.equal(r.stats.meshes.still, 1);
    assert.ok(r.held.imageBytes > 0, "kept through 119 frames unsampled");
    await r.render(at(0), 2);
    assert.equal(r.held.imageBytes, 0, "freed after 120 frames, though a reused still layer shows it");
    for (let i = 0; i < 2; i++) await r.render(empty, 2);
    const again = await r.render(at(3), 2);
    assert.ok(r.held.imageBytes > 0, "drawn again, uploaded again");
    assert.deepEqual(again.data, (await fresh(3)).data, "with a fresh renderer's bytes");
  } finally {
    r.destroy();
  }
});

test("an asset image unsampled for 10 s of wall time is freed; an ordinary image is freed the frame after it is not drawn", (t) => {
  if (gpu === undefined) {
    t.skip("Dawn found no GPU adapter on this machine");
    return;
  }
  let now = 0;
  const cache = new ImageCache(gpu.device, { now: () => now });
  try {
    const asset = photo("asset", true);
    const plain = photo("plain", false);
    cache.get(asset);
    cache.get(plain);
    cache.endFrame();
    cache.endFrame();
    assert.equal(cache.count, 1, "the ordinary image goes the first frame it is not drawn; the asset stays");
    now += 9999;
    cache.endFrame();
    assert.equal(cache.count, 1, "under 10 s, the asset stays");
    now += 2;
    cache.endFrame();
    assert.equal(cache.count, 0, "after 10 s unsampled, it goes");
  } finally {
    cache.destroy();
  }
});

test("an image taller than one upload band reaches the GPU whole and premultiplied", async (t) => {
  if (gpu === undefined) {
    t.skip("Dawn found no GPU adapter on this machine");
    return;
  }
  const { device } = gpu;
  // 1024 px rows are 4 KB: 256 rows a band, so 600 rows are three bands, the last short.
  const [width, height] = [1024, 600];
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) data.set([i % 251, (i >> 3) % 241, (i >> 7) % 233, (i * 7) % 256], i * 4);
  const cache = new ImageCache(device);
  const read = device.createBuffer({ size: data.length, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  try {
    const tex = cache.get({ kind: "pixels", key: "tall", width, height, deps: undefined, data });
    const enc = device.createCommandEncoder();
    enc.copyTextureToBuffer({ texture: tex }, { buffer: read, bytesPerRow: width * 4 }, [width, height]);
    device.queue.submit([enc.finish()]);
    await read.mapAsync(GPUMapMode.READ);
    const got = new Uint8Array(read.getMappedRange().slice(0));
    const want = new Uint8Array(data.length);
    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3] ?? 0;
      want.set([0, 1, 2].map((k) => Math.round(((data[i + k] ?? 0) * a) / 255)), i);
      want[i + 3] = a;
    }
    assert.ok(Buffer.from(got).equals(Buffer.from(want)), "every row premultiplied, in place");
  } finally {
    read.destroy();
    cache.destroy();
  }
});
