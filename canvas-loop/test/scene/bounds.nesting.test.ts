// Picture bounds and the recorder's per-version walks (debug boxes, open lights) are found once per version: a
// version placed twice inside each of twenty-four nested versions (2^24 placements, flattened) records at once.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Picture, View } from "../../src/core/tea.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

test("repeated nested placements of self-sizing pictures with effects record in linear time", () => {
  const rec = new SceneRecorder({ width: 200, height: 200 }, { audit: true });
  const t0 = performance.now();
  rec.record((v: View) => {
    let p: Picture = v.picture({ key: "leaf" }, () => v.circle(2, 2, 2, { fill: "#000", effects: { glow: { blur: 2, color: "#fff" } } }));
    for (let i = 1; i <= 24; i++) {
      const prev = p;
      p = v.picture({ key: `n${i}` }, () => [v.place(prev, 0, 0), v.place(prev, 1, 0), v.debugBox("cell", 0, 0, 1, 1)]);
    }
    return v.place(p, 10, 10);
  });
  const ms = performance.now() - t0;
  assert.ok(ms < 500, `24 levels recorded in ${ms.toFixed(0)} ms (was exponential: about 15 s)`);
});

test("a picture of 2,000 shapes and one debug box placed 10,000 times gathers its boxes without walking its shapes again", () => {
  const rec = new SceneRecorder({ width: 200, height: 200 });
  const t0 = performance.now();
  const out = rec.record((v: View) => {
    const busy = v.picture({ key: "busy", width: 10, height: 10 }, () => [Array.from({ length: 2000 }, (_, i) => v.rect(i % 10, 0, 1, 1, { fill: "#000" })), v.debugBox("cell", 0, 0, 10, 10)]);
    return Array.from({ length: 10_000 }, (_, i) => v.place(busy, i % 100, Math.floor(i / 100)));
  });
  const ms = performance.now() - t0;
  assert.equal(out.debugBoxes.length, 10_000);
  assert.ok(ms < 1500, `recorded in ${ms.toFixed(0)} ms`);
});
