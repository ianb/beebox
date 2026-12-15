// Scripted aim (plan:dapple-layout-text-hits.subplan, chunk B3) on
// recorded scenes: the center of the layout box of the topmost drawing with
// the name, on the canvas and rounded, at any depth and inside placements; an
// error naming the tick, the name and what the center hit otherwise.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import type { Drawing, DrawTools } from "../../src/core/tea.js";
import type { TextMeasurer } from "../../src/core/text/measure.js";
import { openTextMeasurer } from "../../src/device/open.js";
import { InputsFileError } from "../../src/headless/errors.js";
import { aimAt } from "../../src/headless/tea-runtime/aim.js";
import type { Scene } from "../../src/scene/nodes.js";
import { SceneRecorder } from "../../src/scene/recorder/view.js";

let text: TextMeasurer | undefined;
before(async () => {
  text = await openTextMeasurer();
});

function scene(draw: (d: DrawTools) => Drawing): Scene {
  if (text === undefined) throw new Error("no text measurer");
  return new SceneRecorder({ width: 300, height: 200 }, { text }).record(draw).scene;
}

const FILL = { fill: "#888" } as const;
const aim = (s: Scene | undefined, target: string) => aimAt(s, { tick: 30, type: "mousedown", target });
const fails = (s: Scene | undefined, a: { target: string; says: string }): void => {
  assert.throws(() => aim(s, a.target), (e: unknown) => e instanceof InputsFileError && e.message.includes(a.says));
};

test("aims at the center of the named drawing's box on the canvas, rounded, through scopes and placements", () => {
  const s = scene((d) => {
    const weight = d.symbol({ key: "w", width: 10, height: 10 }, () => d.rect(0, 0, 10, 10, { ...FILL, name: "weight" }));
    return [d.group({ translate: [100, 50], name: "pan" }, [d.rect(-40, 0, 80, 20, FILL), d.use(weight, 3, 2)]), d.rect(10, 10, 5, 5, { ...FILL, name: "odd" })];
  });
  assert.deepEqual(aim(s, "odd").point, [13, 13], "a center at (12.5, 12.5) rounds as the browser does");
  assert.deepEqual(aim(s, "pan"), { point: [100, 60], hit: { target: "pan", targets: ["pan"] } });
  assert.deepEqual(aim(s, "weight"), { point: [108, 57], hit: { target: "weight", targets: ["weight", "pan"] } });
});

test("of two drawings with the name, the topmost is aimed at", () => {
  const s = scene((d) => [d.circle(50, 50, 10, { ...FILL, name: "dot" }), d.circle(150, 50, 10, { ...FILL, name: "dot" })]);
  assert.deepEqual(aim(s, "dot").point, [150, 50]);
});

test("a missing scene, a missing name and a center that lands elsewhere stop the run with what the center hit", () => {
  fails(undefined, { target: "pan-left", says: 'tick 30: mousedown target "pan-left": no drawing available' });
  const s = scene((d) => [
    d.circle(50, 50, 30, { stroke: "#000", strokeWidth: 4, name: "ring" }),
    d.rect(120, 20, 60, 60, { ...FILL, name: "pan-left" }),
    d.rect(140, 40, 20, 20, { ...FILL, name: "weight-2" }),
  ]);
  fails(s, { target: "pan-right", says: 'tick 30: mousedown target "pan-right": no drawing named so, with a size, in the scene drawn at tick 29' });
  fails(s, { target: "ring", says: 'target "ring": its center (50,50) lands on no named drawing; aim with x and y' });
  fails(s, { target: "pan-left", says: 'target "pan-left": its center (150,50) lands on "weight-2"; aim with x and y' });
});

test("a padded drawing above a neighbor does not move an aim at the neighbor", () => {
  const s = scene((d) => [d.rect(110, 90, 20, 20, { fill: "#000", name: "neighbor" }), d.circle(100, 100, 6, { fill: "#000", name: "knob", hitPad: 14 })]);
  assert.deepEqual(aimAt(s, { tick: 1, type: "mousedown", target: "neighbor" }).hit.targets, ["neighbor"]);
});
