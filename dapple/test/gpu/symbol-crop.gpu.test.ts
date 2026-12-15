// Compare a visible image crop with the old exact-transform tile path.
import assert from "node:assert/strict";
import { test } from "node:test";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

test("oversized tinted and multiplied images match full tiles across pans, clip changes and image edges", async (t) => {
  const gpu = await sharedGpu();
  if (gpu === undefined) return t.skip("Dawn found no GPU adapter");
  const size = { width: 211, height: 157 };
  const rec = new SceneRecorder(size);
  const crop = new GpuRenderer(gpu);
  // Small cells exercise seams without allocating several 2048² textures.
  const tiles = new GpuRenderer(gpu, { turns: false, rasterTile: 256, caches: false });
  const at = (...[scale, x, left, winter]: [number, number, number, boolean]) => rec.record((d) => {
    const world = d.symbol({ key: "land", deps: [winter] }, () => {
      const img = d.pixels({ key: "terrain", width: 128, height: 128 }, ({ data }) => {
        for (let i = 0; i < data.length; i++) data[i] = (i * 37 + Math.floor(i / 512) * 97) % 256;
      });
      const color = winter ? { tint: "#abd9", multiply: "#fd48" } : { multiply: "#8bfe" };
      return d.group({ translate: [0.5, 0.25], scale: 2 }, d.use(img, 0, 0, { ...color, opacity: 0.63 }));
    });
    return [
      d.background("#ec9"),
      d.clip([[left, 7], [207, 12], [196, 140], [left, 151]],
        d.group({ scale, translate: [x, -2000.2] },
          d.use(world, 0, 0, { opacity: 0.73, multiply: "#bcfd", tint: "#94f3" }))),
    ];
  }).scene;
  try {
    for (const scale of [32, 45.2548]) {
      for (const [x, left, winter] of [[-1999.7, 0, true], [-1999.7, 67, true], [-2050.4, 0, false], [3.5, 0, true], [-1999.7, 0, true]] as const) {
        const scene = at(scale, x, left, winter);
        const expected = await tiles.render(scene, 1);
        assert.ok(tiles.stats.work.totals.tileArea > 0);
        const actual = await crop.render(scene, 1);
        assert.deepEqual(actual.data, expected.data);
        assert.equal(crop.stats.work.totals.tileArea, 0);
        assert.equal(crop.stats.turns.refused, 0);
        const area = crop.stats.work.totals.composited;
        assert.ok(area > 0 && area <= 2 * size.width * size.height);
      }
    }
  } finally {
    tiles.destroy();
    crop.destroy();
  }
});
