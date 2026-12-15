// Axis-aligned rectangles are covered by their overlap with each pixel, with no coverage-atlas cell
// (plan:dapple-memory, Track 13): fractional edges, a rectangle clip, and a full-view background draw what
// the atlas draws for the same rectangles turned by 1e-7 rad (a hair off the axes, so through the atlas).
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import type { GpuHandle } from "../../src/device/open.js";
import { GpuRenderer } from "../../src/gpu/renderer.js";
import { sharedGpu } from "../../src/headless/scene/surface.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

let gpu: GpuHandle | undefined;
before(async () => {
  gpu = await sharedGpu();
});

const scene = (d: DrawTools, turn: number): Drawing => {
  const at = (...[cx, cy, drawing]: [number, number, Drawing]): Drawing => d.group({ rotate: (turn) * (180 / Math.PI), pivot: [cx, cy] }, drawing);
  return [
    d.background("#fdfcf8"),
    at(100, 60, d.rect(-20, -20, 240, 160, { fill: "#e8e4d8" })),
    at(40, 30, d.rect(10.3, 12.7, 60.45, 33.2, { fill: "rgba(200,40,40,0.8)" })),
    at(130, 40, d.rect(101.5, 20.25, 0.6, 40.1, { fill: "#123" })),
    at(60, 90, d.rect(20.125, 80.875, 80.5, 0.375, { fill: "#08f" })),
    at(150, 90, d.clip([[120.4, 70.6], [180.7, 70.6], [180.7, 101.5], [120.4, 101.5]], d.circle(150, 90, 34, { fill: "#3a3" }))),
  ];
};

test("a rectangle's analytic coverage matches the atlas's within one level, using no atlas cell", async (t) => {
  if (gpu === undefined) {
    t.skip("Dawn found no GPU adapter on this machine");
    return;
  }
  const rec = new SceneRecorder({ width: 200, height: 120 });
  const r = new GpuRenderer(gpu);
  try {
    const flat = await r.render(rec.record((d) => scene(d, 0)).scene, 2);
    assert.equal(r.stats.pieces, 1, "only the clipped circle takes an atlas cell");
    const turned = await r.render(rec.record((d) => scene(d, 1e-7)).scene, 2);
    assert.ok(r.stats.pieces > 1, "turned a hair, the rectangles go through the atlas");
    let worst = 0;
    let off = 0;
    for (let i = 0; i < flat.data.length; i++) {
      const d = Math.abs((flat.data[i] ?? 0) - (turned.data[i] ?? 0));
      worst = Math.max(worst, d);
      if (d > 0) off++;
    }
    t.diagnostic(`channels that differ: ${String(off)} of ${String(flat.data.length)}, by at most ${String(worst)}`);
    assert.ok(worst <= 1, `at most one level apart (worst ${String(worst)})`);
  } finally {
    r.destroy();
  }
});
