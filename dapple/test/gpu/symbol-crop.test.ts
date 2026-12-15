// Check the actual jobs and raster coordinates before any GPU work.
import assert from "node:assert/strict";
import { test } from "node:test";
import { KeptValues } from "../../src/gpu/geometry-cache.js";
import { GlyphCache } from "../../src/gpu/glyphs.js";
import { postOrder } from "../../src/gpu/jobs.js";
import { Lowering } from "../../src/gpu/lower.js";
import { RasterCache } from "../../src/gpu/rasters.js";
import { WorkTally } from "../../src/gpu/work.js";
import { BrushExpander } from "../../src/scene/brush/expand.js";
import type { Scene } from "../../src/scene/nodes.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

function plan(scale: number, mixed?: boolean) {
  const size = { width: 360, height: 260 };
  const scene = new SceneRecorder(size).record((d) => {
    const symbol = d.symbol({ key: "map" }, () => [
      d.group({ translate: [0.5, 0.25], scale: 2 }, d.use(
        d.pixels({ key: "relief", width: 128, height: 128 }, () => {}),
        0, 0, { opacity: 0.5, tint: "#3df8" })),
      mixed && d.circle(2, 2, 1, { fill: "#444" }),
    ]);
    return d.clip([[10, 20], [110, 20], [110, 90], [10, 90]],
      d.group({ scale, translate: scale < 8 ? [0, 0] : [-1999.7, -2000.2] }, d.use(symbol, 0, 0, { multiply: "#a3f" })));
  }).scene;
  return lower(scene);
}

function lower(scene: Scene) {
  const work = new WorkTally();
  // eslint-disable-next-line no-restricted-syntax -- lowering never allocates a GPU texture
  const rasters = new RasterCache({} as GPUDevice, { enabled: false, tile: undefined, turns: true });
  const lowering = new Lowering({
    width: scene.width, height: scene.height, work, rasters, ratio: 1, meshes: undefined,
    colors: () => [0, 0, 1, 1], expander: new BrushExpander(), kept: new KeptValues(false),
    glyphs: new GlyphCache(() => assert.fail()), brushLimit: Infinity, shaderOk: () => true,
  });
  const root = lowering.lower(scene);
  return { root, jobs: postOrder(root, []), turns: lowering.turns, work };
}

test("an oversized colored image keeps both layers in snapped raster space, only inside the visible clip", () => {
  // At 10.8 the exact extent fits but the next padded ladder step exceeds
  // the area limit. At 32 the transform is already on the ladder.
  for (const scale of [10.8, 32, 45.2548]) {
    const { root, jobs, work } = plan(scale);
    assert.deepEqual(work.refusedTurns, []);
    assert.equal(jobs.length, 3);
    for (const j of jobs.slice(0, -1)) {
      assert.deepEqual(j.rect, { x0: 2010, y0: 2020, x1: 2110, y1: 2090 });
      assert.equal(j.keep, undefined);
    }
    const outer = root.items[0];
    assert.ok(outer?.k === "layer" && outer.clip && outer.multiply);
    assert.deepEqual(outer.shift, [-2000, -2000]);
    assert.equal(outer.job.symbol, "map");
    const inner = outer.job.items[0];
    assert.ok(inner?.k === "layer" && inner.tint);
    assert.equal(inner.opacity, 0.5);
    assert.equal(inner.clip, null);
  }
});

test("a fitting canonical image still resamples, and mixed art keeps its tiles and size notice", () => {
  const small = plan(2.1);
  assert.equal(small.turns.drawn, 1);
  assert.ok(small.jobs.some((j) => j.keep?.key.startsWith("canon|")));
  const overBudget = plan(4.1);
  assert.match(overBudget.work.refusedTurns[0]?.detail ?? "", /this frame's turned layers/);
  assert.ok(overBudget.jobs.some((j) => j.keep !== undefined));
  const mixed = plan(45.2548, true);
  assert.equal(mixed.turns.refused, 1);
  assert.ok(mixed.jobs.some((j) => j.keep !== undefined));
});

test("a cold frame lowers every visible symbol even with 72 MB of new rasters", () => {
  const size = { width: 400, height: 300 };
  const scene = new SceneRecorder(size).record((d) => Array.from({ length: 150 }, (_, i) =>
    d.use(d.symbol({ key: `sheet-${i}`, ...size }, () => d.rect(0, 0, 400, 300, { fill: "#123" })), 0, 0),
  )).scene;
  const { jobs, root, work } = lower(scene);
  assert.equal(root.items.length, 150);
  assert.equal(jobs.filter((j) => j.keep !== undefined).length, 150);
  assert.deepEqual(work.refusedTurns, []);
});

test("a complex evenodd fill takes the winding mask through a crop, without clipping its stroke to the fill", () => {
  const scene = new SceneRecorder({ width: 60, height: 60 }).record((d) => d.clip("M0 0H52V50H0Z",
    d.path("M-10 2H70V58H-10 M20 10H40V30H20", { fill: "red", stroke: "blue", fillRule: "evenodd" }))).scene;
  const { root } = lower(scene);
  const [fill, stroke] = root.items;
  assert.ok(fill?.k === "shape" && stroke?.k === "shape" && fill.clip && stroke.clip);
  assert.equal(fill.clip.evenodd, true);
  assert.equal(fill.clip.shapes[0]?.length, 2);
  assert.equal(fill.clip.parent, stroke.clip);
  assert.deepEqual(fill.box, { x0: 0, y0: 2, x1: 52, y1: 50 });
  assert.deepEqual(fill.piece.rect, [0, 0, 52, 48]);
});
