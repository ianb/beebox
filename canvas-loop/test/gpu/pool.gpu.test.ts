// The texture pool's size buckets (plan:canvas-loop-memory, Track 6): a layer
// whose size changes a little each frame, across a 64 px boundary, reuses one
// texture; an atlas page (`exact`) keeps the 64 px rounding; a layer a frame
// skips is kept a few frames, within the idle bytes; a side within the canvas
// is bucketed no larger than the canvas.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { GpuHandle } from "../../src/device/open.js";
import { TexturePool, bucketSide } from "../../src/gpu/pool.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";

let gpu: GpuHandle | undefined;
before(async () => {
  gpu = await sharedGpu();
});

test("bucket sides: 64 px steps to 256, then steps of 2^(1/2), capped at the device's largest texture", () => {
  assert.deepEqual([1, 64, 65, 200, 256].map((n) => bucketSide(n, 8192)), [64, 64, 128, 256, 256]);
  assert.deepEqual([257, 384, 385, 512, 600, 1000, 1500, 1728, 2752, 3000].map((n) => bucketSide(n, 8192)), [384, 384, 512, 512, 768, 1024, 2048, 2048, 2944, 4096]);
  assert.equal(bucketSide(4500, 5000), 5000, "never past the device's limit");
  assert.equal(bucketSide(7000, 6000), 7040, "a side past the limit is only rounded (the caller refuses it)");
});

test("a layer growing across a 64 px boundary each frame reuses one texture; an atlas page keeps 64 px rounding", (t) => {
  if (gpu === undefined) {
    t.skip("Dawn found no GPU adapter on this machine");
    return;
  }
  const pool = new TexturePool(gpu.device);
  try {
    const sizes: [number, number][] = [[2700, 1650], [2716, 1700], [2752, 1728], [2790, 1760], [2850, 1800]];
    const seen = new Set<GPUTexture>();
    for (const [w, h] of sizes) {
      const tex = pool.acquire({ w, h, format: "rgba8unorm" });
      assert.ok(tex.width >= w && tex.height >= h);
      seen.add(tex);
      pool.releaseAll();
      pool.trim();
    }
    assert.equal(seen.size, 1, "one texture over every frame");
    assert.equal(pool.created, 1);
    const page = pool.acquire({ w: 2752, h: 5184, format: "r32float", exact: true });
    assert.deepEqual([page.width, page.height], [2752, 5184], "an atlas page is not bucketed");
  } finally {
    pool.destroy();
  }
});

test("a layer one frame skips is reused by the next; unused for long, or past the idle bytes, it is destroyed", (t) => {
  if (gpu === undefined) {
    t.skip("Dawn found no GPU adapter on this machine");
    return;
  }
  const pool = new TexturePool(gpu.device);
  const frame = (sizes: readonly [number, number][]): GPUTexture[] => {
    const got = sizes.map(([w, h]) => pool.acquire({ w, h, format: "rgba8unorm" }));
    pool.releaseAll();
    pool.trim();
    return got;
  };
  try {
    const two: [number, number][] = [[1000, 700], [1000, 700]];
    frame(two);
    frame([[1000, 700]]);
    frame(two);
    assert.equal(pool.created, 2, "a still frame between moving ones frees nothing the next one makes again");
    for (let i = 0; i < 31; i++) frame([[1000, 700]]);
    assert.equal(pool.count, 1, "a texture unused for 31 frames is destroyed");
    // Two idle 2048×2048 layers (16 MB each) and a small one: past 32 MB idle, the largest go first.
    frame([[2000, 2000], [2000, 2000], [100, 100], [1000, 700]]);
    frame([[1000, 700]]);
    assert.equal(pool.count, 3, "one large idle layer goes, the small one stays");
    pool.view = { w: 1500, h: 900 };
    const full = pool.acquire({ w: 1500, h: 900, format: "rgba8unorm" });
    assert.deepEqual([full.width, full.height], [1536, 960], "a side within the canvas is bucketed no larger than the canvas's");
  } finally {
    pool.destroy();
  }
});
