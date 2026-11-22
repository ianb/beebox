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
