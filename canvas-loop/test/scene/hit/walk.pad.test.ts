// hitPad: a second, padded pass of the hit walk for points that hit nothing named. Pads are canvas pixels around
// what each drawing paints, measured on the canvas; every point that hits today hits the same drawing.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { SketchUsageError } from "../../../src/core/errors.js";
import type { Drawing, View } from "../../../src/core/tea.js";
import type { TextMeasurer } from "../../../src/core/text/measure.js";
import { openTextMeasurer } from "../../../src/device/open.js";
import { hitTest } from "../../../src/scene/hit/walk.js";
import type { Scene } from "../../../src/scene/nodes.js";
import { SceneRecorder } from "../../../src/scene/recorder/view.js";

let text: TextMeasurer | undefined;
before(async () => {
  text = await openTextMeasurer();
});

function record(draw: (v: View) => Drawing): { scene: Scene; warnings: readonly string[] } {
  if (text === undefined) throw new Error("no text measurer");
  return new SceneRecorder({ width: 300, height: 200 }, { text }).record(draw);
}

const targetAt = (s: Scene, p: readonly [number, number]): string | undefined => hitTest(s, p).target;

test("a 6 px knob with hitPad 14 takes a pointer 18 px from its centre and not 21", () => {
  const { scene } = record((v) => v.circle(100, 100, 6, { fill: "#000", name: "knob", hitPad: 14 }));
  assert.deepEqual([targetAt(scene, [118, 100]), targetAt(scene, [121, 100])], ["knob", undefined]);
});

test("the pad is in canvas pixels under a scale, and an at's pad pads its unnamed children", () => {
  const scaled = record((v) => v.at({ scale: 2 }, v.circle(50, 50, 6, { fill: "#000", name: "knob", hitPad: 14 }))).scene;
  // The circle is 12 canvas px across its radius: its edge is 12 from the centre (100, 100), the pad 14 more.
  assert.deepEqual([targetAt(scaled, [125.9, 100]), targetAt(scaled, [126.5, 100])], ["knob", undefined]);
  const scope = record((v) => v.at({ name: "dial", hitPad: 10 }, v.circle(100, 100, 5, { fill: "#000" }))).scene;
  assert.deepEqual([targetAt(scope, [114, 100]), targetAt(scope, [116, 100])], ["dial", undefined]);
});

test("a point on a neighbour's paint goes to the neighbour, even under a padded drawing", () => {
  const { scene } = record((v) => [
    v.rect(110, 90, 20, 20, { fill: "#000", name: "neighbour" }),
    v.circle(100, 100, 6, { fill: "#000", name: "knob", hitPad: 14 }),
  ]);
  assert.equal(targetAt(scene, [112, 100]), "neighbour");
  assert.equal(targetAt(scene, [100, 112]), "knob");
});

test("a padded stroke grows by the pad around what it draws: dash gaps stay gaps, a stretched line grows by canvas pixels", () => {
  const dashed = record((v) => v.line(50, 100, 250, 100, { stroke: "#000", weight: 2, dash: [4, 40], name: "dashes", hitPad: 6 })).scene;
  // Dashes at 50..54 and 94..98: the middle of the gap (74) is 20 from either; 58 is 4 past the first dash's end.
  assert.deepEqual([targetAt(dashed, [74, 100]), targetAt(dashed, [58, 100])], [undefined, "dashes"]);
  const stretched = record((v) => v.at({ scale: [10, 1] }, v.line(5, 10, 15, 10, { stroke: "#000", weight: 2, name: "bar", hitPad: 3 }))).scene;
  assert.deepEqual([targetAt(stretched, [100, 13.9]), targetAt(stretched, [100, 14.1])], ["bar", undefined]);
});

test("an open filled path is padded along its closing edge; an erasing shape takes no padded hit", () => {
  const open = record((v) => v.path([["move", 100, 50], ["line", 150, 100], ["line", 50, 100]], { fill: "#000", name: "wedge", hitPad: 5 })).scene;
  // The closing edge runs from (50, 100) to (100, 50); (72, 72) is about 4.2 px outside it.
  assert.equal(targetAt(open, [72, 72]), "wedge");
  const erasing = record((v) => v.group({ name: "g" }, [v.rect(0, 0, 300, 200, { fill: "#000" }), v.circle(100, 100, 6, { fill: "#000", erase: true, hitPad: 14 })])).scene;
  assert.equal(targetAt(erasing, [110, 100]), "g", "the group's own rect is under it");
  const lone = record((v) => v.circle(100, 100, 6, { fill: "#000", erase: true, name: "hole", hitPad: 14 })).scene;
  assert.equal(targetAt(lone, [110, 100]), undefined);
});

test("text and a pixels placement are padded around their boxes", () => {
  const label = record((v) => v.text("OK", { x: 100, y: 100 }, { size: 12, name: "label", hitPad: 8 })).scene;
  const box = hitTest(label, [100, 100]).target;
  assert.equal(box, "label");
  assert.equal(targetAt(label, [95, 100]), "label", "5 px left of the box");
  const img = record((v) => v.place(v.pixels({ key: "dot", width: 2, height: 2 }, (im) => im.data.fill(255)), 100, 100, { name: "img", hitPad: 4 })).scene;
  assert.deepEqual([targetAt(img, [105, 101]), targetAt(img, [107, 101])], ["img", undefined]);
});

test("hitPad is checked at the call; one with no name on, around or inside it warns", () => {
  for (const hitPad of [-1, 65, Number.NaN]) {
    assert.throws(() => record((v) => v.circle(1, 1, 1, { fill: "#000", name: "a", hitPad })), (e: unknown) => e instanceof SketchUsageError && /circle: hitPad must be a number of canvas pixels in 0\.\.64/.test(e.message));
  }
  assert.throws(() => record((v) => v.row({ hitPad: 100 }, [])), SketchUsageError);
  const { warnings } = record((v) => v.circle(100, 100, 6, { fill: "#000", hitPad: 14 }));
  assert.match(warnings.join("\n"), /hitPad on a drawing with no name around it takes no hits/);
  assert.deepEqual(record((v) => v.at({ name: "knob" }, v.circle(100, 100, 6, { fill: "#000", hitPad: 14 }))).warnings, []);
  assert.deepEqual(record((v) => v.at({ hitPad: 14 }, v.circle(100, 100, 6, { fill: "#000", name: "knob" }))).warnings, []);
});

test("a stretched brushed stroke takes its whole padded band, measured on the canvas", () => {
  const { scene } = record((v) => v.at({ scale: [400, 1] }, v.line(0, 40, 0.5, 40, { stroke: "#000", weight: 2, brush: "ink", name: "brush", hitPad: 3 })));
  // The band is 1 × √400 = 20 canvas px either side, the pad 3 more.
  assert.deepEqual([targetAt(scene, [100, 62]), targetAt(scene, [100, 63.5])], ["brush", undefined]);
});

test("toCanvas checks hitPad as v.at does", () => {
  assert.throws(() => record((v) => {
    v.toCanvas([1, 2], [{ hitPad: 65 }]);
    return [];
  }), (e: unknown) => e instanceof SketchUsageError && /at: hitPad must be/.test(e.message));
});
