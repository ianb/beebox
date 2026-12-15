import assert from "node:assert/strict";
import { test } from "node:test";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import { glyphScenes } from "./glyph-scenes.js";

test("ordinary and mesh text return byte-identical after glyph page eviction and release", async (t) => {
  const gpu = await sharedGpu();
  if (gpu === undefined) return t.skip("Dawn found no GPU adapter");
  const { start, churn } = await glyphScenes();
  const renderer = new GpuRenderer(gpu);
  try {
    const first = await renderer.render(start, 2);
    assert.ok(renderer.stats.meshes.placements > 0 && first.data.some((v) => v !== 255));
    const revisit = async () => {
      const next = await renderer.render(start, 2);
      assert.ok(renderer.stats.meshes.placements > 0);
      assert.deepEqual(next.data, first.data);
    };
    await revisit();
    for (const scene of churn) await renderer.render(scene, 2);
    await revisit();
    for (const keepCpu of [true, false]) {
      renderer.release({ keepCpu });
      assert.equal(renderer.held.bytes, 0);
      await revisit();
    }
  } finally {
    renderer.destroy();
  }
});
