// hitPad: a second, padded pass of the hit walk for points that hit nothing named. Pads are canvas pixels around
// what each drawing paints, measured on the canvas; every point that hits today hits the same drawing.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { SketchUsageError } from "../../../src/core/errors.js";
import type { Drawing, DrawTools } from "../../../src/core/tea.js";
import type { TextMeasurer } from "../../../src/core/text/measure.js";
import { openTextMeasurer } from "../../../src/device/open.js";
import { hitTest } from "../../../src/scene/hit/walk.js";
import type { Scene } from "../../../src/scene/nodes.js";
import { SceneRecorder } from "../../../src/scene/recorder/view.js";

let text: TextMeasurer | undefined;
before(async () => {
  text = await openTextMeasurer();
});

function record(draw: (d: DrawTools) => Drawing): { scene: Scene; warnings: readonly string[] } {
  if (text === undefined) throw new Error("no text measurer");
  return new SceneRecorder({ width: 300, height: 200 }, { text }).record(draw);
}

const targetAt = (s: Scene, p: readonly [number, number]): string | undefined => hitTest(s, p).target;

test("a 6 px knob with hitPad 14 takes a pointer 18 px from its center and not 21", () => {
  const { scene } = record((d) => d.circle(100, 100, 6, { fill: "#000", name: "knob", hitPad: 14 }));
  assert.deepEqual([targetAt(scene, [118, 100]), targetAt(scene, [121, 100])], ["knob", undefined]);
});

test("the pad is in canvas pixels under a scale, and an at's pad pads its unnamed children", () => {
  const scaled = record((d) => d.group({ scale: 2 }, d.circle(50, 50, 6, { fill: "#000", name: "knob", hitPad: 14 }))).scene;
  // The circle is 12 canvas px across its radius: its edge is 12 from the center (100, 100), the pad 14 more.
  assert.deepEqual([targetAt(scaled, [125.9, 100]), targetAt(scaled, [126.5, 100])], ["knob", undefined]);
  const scope = record((d) => d.group({ name: "dial", hitPad: 10 }, d.circle(100, 100, 5, { fill: "#000" }))).scene;
  assert.deepEqual([targetAt(scope, [114, 100]), targetAt(scope, [116, 100])], ["dial", undefined]);
});

test("a point on a neighbor's paint goes to the neighbor, even under a padded drawing", () => {
  const { scene } = record((d) => [
    d.rect(110, 90, 20, 20, { fill: "#000", name: "neighbor" }),
    d.circle(100, 100, 6, { fill: "#000", name: "knob", hitPad: 14 }),
  ]);
  assert.equal(targetAt(scene, [112, 100]), "neighbor");
  assert.equal(targetAt(scene, [100, 112]), "knob");
});

test("a padded stroke grows by the pad around what it draws: dash gaps stay gaps, a stretched line grows by canvas pixels", () => {
  const dashed = record((d) => d.line(50, 100, 250, 100, { stroke: "#000", strokeWidth: 2, strokeDasharray: [4, 40], name: "dashes", hitPad: 6 })).scene;
  // Dashes at 50..54 and 94..98: the middle of the gap (74) is 20 from either; 58 is 4 past the first dash's end.
  assert.deepEqual([targetAt(dashed, [74, 100]), targetAt(dashed, [58, 100])], [undefined, "dashes"]);
  const stretched = record((d) => d.group({ scale: [10, 1] }, d.line(5, 10, 15, 10, { stroke: "#000", strokeWidth: 2, name: "bar", hitPad: 3 }))).scene;
  assert.deepEqual([targetAt(stretched, [100, 13.9]), targetAt(stretched, [100, 14.1])], ["bar", undefined]);
});

test("an open filled path is padded along its closing edge; an erasing shape takes no padded hit", () => {
  const open = record((d) => d.path([["M", 100, 50], ["L", 150, 100], ["L", 50, 100]], { fill: "#000", name: "wedge", hitPad: 5 })).scene;
  // The closing edge runs from (50, 100) to (100, 50); (72, 72) is about 4.2 px outside it.
  assert.equal(targetAt(open, [72, 72]), "wedge");
  const erasing = record((d) => d.group({ name: "g", isolate: true }, [d.rect(0, 0, 300, 200, { fill: "#000" }), d.circle(100, 100, 6, { fill: "#000", erase: true, hitPad: 14 })])).scene;
  assert.equal(targetAt(erasing, [110, 100]), "g", "the group's own rect is under it");
  const lone = record((d) => d.circle(100, 100, 6, { fill: "#000", erase: true, name: "hole", hitPad: 14 })).scene;
  assert.equal(targetAt(lone, [110, 100]), undefined);
});

test("text and a pixels placement are padded around their boxes", () => {
  const label = record((d) => d.text("OK", { x: 100, y: 100 }, { fontSize: 12, name: "label", hitPad: 8 })).scene;
  const box = hitTest(label, [100, 100]).target;
  assert.equal(box, "label");
  assert.equal(targetAt(label, [95, 100]), "label", "5 px left of the box");
  const img = record((d) => d.use(d.pixels({ key: "dot", width: 2, height: 2 }, (im) => im.data.fill(255)), 100, 100, { name: "img", hitPad: 4 })).scene;
  assert.deepEqual([targetAt(img, [105, 101]), targetAt(img, [107, 101])], ["img", undefined]);
});

test("hitPad is checked at the call; one with no name on, around or inside it warns", () => {
  for (const hitPad of [-1, 65, Number.NaN]) {
    assert.throws(() => record((d) => d.circle(1, 1, 1, { fill: "#000", name: "a", hitPad })), (e: unknown) => e instanceof SketchUsageError && /circle: hitPad must be a number of canvas pixels in 0\.\.64/.test(e.message));
  }
  assert.throws(() => record((d) => d.row({ hitPad: 100 }, [])), SketchUsageError);
  const { warnings } = record((d) => d.circle(100, 100, 6, { fill: "#000", hitPad: 14 }));
  assert.match(warnings.join("\n"), /hitPad on a drawing with no name around it takes no hits/);
  assert.deepEqual(record((d) => d.group({ name: "knob" }, d.circle(100, 100, 6, { fill: "#000", hitPad: 14 }))).warnings, []);
  assert.deepEqual(record((d) => d.group({ hitPad: 14 }, d.circle(100, 100, 6, { fill: "#000", name: "knob" }))).warnings, []);
});

test("a stretched brushed stroke takes its whole padded band, measured on the canvas", () => {
  const { scene } = record((d) => d.group({ scale: [400, 1] }, d.line(0, 40, 0.5, 40, { stroke: "#000", strokeWidth: 2, brush: "ink", name: "brush", hitPad: 3 })));
  // The band is 1 × √400 = 20 canvas px either side, the pad 3 more.
  assert.deepEqual([targetAt(scene, [100, 62]), targetAt(scene, [100, 63.5])], ["brush", undefined]);
});

test("toCanvas checks hitPad as d.group does", () => {
  assert.throws(() => record((d) => {
    d.toCanvas([1, 2], [{ hitPad: 65 }]);
    return [];
  }), (e: unknown) => e instanceof SketchUsageError && /group: hitPad must be/.test(e.message));
});
