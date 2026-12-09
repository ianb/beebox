// The hit walk's cost on a large scene (plan:dapple-layout-text-hits.subplan,
// chunk B2): a `mousemove` hit-tests every time, so a 2,000-node scene must
// take under 1 ms. The worst case is a point that misses every named node, so
// the walk tests them all. The time is the median of 21 walks, after 5 to warm
// up, so one slow walk (a GC pause, a busy machine) does not fail the test.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { TestContext } from "node:test";
import type { PathCommand } from "../../../src/core/paint.js";
import type { Drawing, View } from "../../../src/core/tea.js";
import { openTextMeasurer } from "../../../src/device/open.js";
import { hitGrid, hitTest } from "../../../src/scene/hit/walk.js";
import type { Scene } from "../../../src/scene/nodes.js";
import { SceneRecorder } from "../../../src/scene/recorder/view.js";

/** 2,000 named nodes in 40 named rows: circles, rects, labels, stroked open paths and filled bezier paths, each row under its own `at`. */
function big(v: View): Drawing {
  return Array.from({ length: 40 }, (_, row) =>
    v.at({ translate: [0, row * 10], name: `row-${row}` }, Array.from({ length: 49 }, (__, i) => {
      const x = 20 + i * 12;
      const name = `n-${row}-${i}`;
      switch (i % 5) {
        case 0:
          return v.circle(x, 0, 4, { fill: "#888", name });
        case 1:
          return v.rect(x, -4, 8, 8, { fill: "#888", stroke: "#000", weight: 1, name });
        case 2:
          return v.text("ab", { x, y: -4 }, { size: 8, name });
        case 3:
          return v.path([["move", x, -4], ["line", x + 4, 4], ["line", x + 8, -4]], { stroke: "#000", weight: 2, name });
        default:
          return v.path([["move", x, 0], ["bezier", x + 2, -6, x + 6, 6, x + 8, 0]], { fill: "#888", name });
      }
    })),
  );
}

// The budget is for a developer's machine; a shared CI runner is several times slower and noisier.
const skip = process.env["CI"] === "true" ? "CI runner: the 1 ms budget is for a developer's machine" : false;

test("a 2,000-node scene: a hit walk that tests every node takes under 1 ms (median of 21)", { skip }, async (t) => {
  const text = await openTextMeasurer();
  const { scene } = new SceneRecorder({ width: 640, height: 420 }, { text }).record(big);
  const miss: [number, number] = [630, 410];
  assert.deepEqual(hitTest(scene, miss).targets, [], "the point misses every node");
  assert.deepEqual(hitTest(scene, [20, 0]).targets, ["n-0-0", "row-0"]);
  for (let i = 0; i < 5; i++) hitTest(scene, miss);
  const times = Array.from({ length: 21 }, () => {
    const t0 = performance.now();
    hitTest(scene, miss);
    return performance.now() - t0;
  }).toSorted((a, b) => a - b);
  const median = times[10] ?? Infinity;
  t.diagnostic(`median ${median.toFixed(3)} ms`);
  assert.ok(median < 1, `median ${median.toFixed(3)} ms (fastest ${times[0]?.toFixed(3)}, slowest ${times[20]?.toFixed(3)})`);
});

/** Record `draw` at `size` (default 120 × 90) with the text measurer. */
async function record(draw: (v: View) => Drawing, size?: { width: number; height: number }): Promise<Scene> {
  return new SceneRecorder(size ?? { width: 120, height: 90 }, { text: await openTextMeasurer() }).record(draw).scene;
}

// The hit grid (`hitGrid`, `--hits`) on one frame: a regression guard on large and awkward scenes, not a budget
// promise. In this file, so its work does not run beside the timing above.
const wiggle: PathCommand[] = Array.from({ length: 600 }, (_, i): PathCommand => [i === 0 ? "move" : "line", 20 + i * 0.5, 200 + 80 * Math.sin(i / 9)]);
const blob = Array.from({ length: 600 }, (_, i): [number, number] => [320 + (300 + 8 * Math.sin(i / 3)) * Math.cos((i / 600) * 2 * Math.PI), 210 + (200 + 8 * Math.sin(i / 3)) * Math.sin((i / 600) * 2 * Math.PI)]);
const TIMED: Record<string, (v: View) => Drawing> = {
  "the 2,000-node timing scene": big,
  "a named 1 px diagonal from (0, 0) to (400, 400)": (v) => v.line(0, 0, 400, 400, { stroke: "#000", weight: 1, name: "diagonal" }),
  "a named 600-point open path across 300 px": (v) => v.path(wiggle, { stroke: "#000", weight: 2, name: "wiggle" }),
  "a named 600-vertex filled polygon over most of the frame": (v) => v.polygon(blob, { fill: "#888", name: "blob" }),
  "a named rect under a 600-vertex polygon clip": (v) => v.clip(blob, v.rect(0, 0, 640, 420, { fill: "#888", name: "clipped" })),
  "a named brushed path of 600 points under a clip": (v) => v.clip([[0, 0], [400, 0], [400, 300], [0, 300]], v.path(wiggle, { stroke: "#000", weight: 6, brush: "ink", name: "brushed", hitPad: 3 })),
};

for (const [what, draw] of Object.entries(TIMED)) {
  test(`grid timing at 640 × 420, median of 3 under 1 s: ${what}`, async (t: TestContext) => {
    const size = { width: 640, height: 420 };
    const scene = await record(draw, size);
    const times = Array.from({ length: 3 }, () => {
      const t0 = performance.now();
      hitGrid(scene, size);
      return performance.now() - t0;
    }).toSorted((a, b) => a - b);
    t.diagnostic(`median ${times[1]?.toFixed(0)} ms`);
    assert.ok((times[1] ?? Infinity) < 1000, `median ${times[1]} ms`);
  });
}

test("a click on the fill of a shape with a 0.5 px dash on a long outline stays under 1 ms: its stroke is not built", async (t: TestContext) => {
  const scene = await record((v) => v.circle(60, 45, 40, { fill: "#888", stroke: "#000", weight: 1, dash: [0.5, 0.5], name: "dashed" }));
  assert.equal(hitTest(scene, [60, 45]).target, "dashed");
  for (let i = 0; i < 5; i++) hitTest(scene, [60, 45]);
  const times = Array.from({ length: 21 }, () => {
    const t0 = performance.now();
    hitTest(scene, [60, 45]);
    return performance.now() - t0;
  }).toSorted((a, b) => a - b);
  t.diagnostic(`median ${times[10]?.toFixed(3)} ms`);
  assert.ok((times[10] ?? Infinity) < 1, `median ${times[10]} ms`);
});
