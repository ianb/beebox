// Symbol bounds and the recorder's per-version walks (debug boxes, open lights) are found once per version: a
// version placed twice inside each of twenty-four nested versions (2^24 placements, flattened) records at once.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { DrawingSymbol, DrawTools } from "../../src/core/tea.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

test("repeated nested placements of self-sizing symbols with effects record in linear time", () => {
  const rec = new SceneRecorder({ width: 200, height: 200 }, { audit: true });
  const t0 = performance.now();
  rec.record((d: DrawTools) => {
    let p: DrawingSymbol = d.symbol({ key: "leaf" }, () => d.circle(2, 2, 2, { fill: "#000", effects: { glow: { blur: 2, color: "#fff" } } }));
    for (let i = 1; i <= 24; i++) {
      const prev = p;
      p = d.symbol({ key: `n${i}` }, () => [d.use(prev, 0, 0), d.use(prev, 1, 0), d.debugBox("cell", 0, 0, 1, 1)]);
    }
    return d.use(p, 10, 10);
  });
  const ms = performance.now() - t0;
  assert.ok(ms < 500, `24 levels recorded in ${ms.toFixed(0)} ms (was exponential: about 15 s)`);
});

test("a symbol of 2,000 shapes and one debug box placed 10,000 times gathers its boxes without walking its shapes again", () => {
  const rec = new SceneRecorder({ width: 200, height: 200 });
  const t0 = performance.now();
  const out = rec.record((d: DrawTools) => {
    const busy = d.symbol({ key: "busy", width: 10, height: 10 }, () => [Array.from({ length: 2000 }, (_, i) => d.rect(i % 10, 0, 1, 1, { fill: "#000" })), d.debugBox("cell", 0, 0, 10, 10)]);
    return Array.from({ length: 10_000 }, (_, i) => d.use(busy, i % 100, Math.floor(i / 100)));
  });
  const ms = performance.now() - t0;
  assert.equal(out.debugBoxes.length, 10_000);
  assert.ok(ms < 1500, `recorded in ${ms.toFixed(0)} ms`);
});
