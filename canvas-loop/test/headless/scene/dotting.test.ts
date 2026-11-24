// The dotting warning (headless/scene/dotting.ts), on recorded scenes: a dotted
// scene warns, a varied one does not, small dots under the coverage gate do not,
// and a picture placed over itself counts its marks once.
import assert from "node:assert/strict";
import { test } from "node:test";
import { countDots, dottingWarning } from "../../../src/headless/scene/dotting.js";
import type { Drawing, View } from "../../../src/core/tea.js";
import { SceneRecorder } from "../../../src/scene/recorder/view.js";

const size = { width: 200, height: 100 };
const scene = (...[draw, on]: [(v: View) => Drawing, { width: number; height: number }?]): ReturnType<SceneRecorder["record"]>["scene"] => new SceneRecorder(on ?? size, {}).record(draw).scene;
const dab = (v: View, a: { x: number; y: number; length: number; weight: number }): Drawing => v.line(a.x, a.y, a.x + a.length, a.y, { stroke: "#335", weight: a.weight, brush: "ink" });
const grid = (n: number, f: (x: number, y: number) => Drawing): Drawing[] => Array.from({ length: n }, (_, i) => f(10 + (i % 10) * 18, 10 + Math.floor(i / 10) * 18));

test("a scene of dabs shorter than 1.5 of their width warns with the share, the count and the cover", () => {
  const dots = scene((v) => grid(40, (x, y) => dab(v, { x, y, length: 3, weight: 7 })));
  assert.deepEqual(countDots(dots, size), { marks: 40, dots: 40, cover: 0.28 });
  assert.equal(dottingWarning(countDots(dots, size)), "dotting: 100% of 40 brushed marks are shorter than 1.5× their width and cover 28% of the canvas; mark length and width: brush-strokes.md; gesture pressure: brush-gestures.md");
});

test("strokes with a few dots among them do not warn; nor do fewer than 30 marks, all dots", () => {
  const varied = scene((v) => [grid(30, (x, y) => dab(v, { x, y, length: 14, weight: 5 })), grid(10, (x, y) => dab(v, { x: x + 4, y: y + 8, length: 2, weight: 6 }))]);
  const count = countDots(varied, size);
  assert.deepEqual([count.marks, count.dots], [40, 10]);
  assert.equal(dottingWarning(count), undefined);
  assert.equal(dottingWarning(countDots(scene((v) => grid(29, (x, y) => dab(v, { x, y, length: 3, weight: 7 }))), size)), undefined);
});

test("dots that touch under 2% of the canvas's 4 px cells do not warn; the same number larger do", () => {
  const wide = { width: 600, height: 400 };
  const small = countDots(scene((v) => grid(40, (x, y) => dab(v, { x, y, length: 0.5, weight: 1 })), wide), wide);
  assert.equal(small.dots, 40);
  assert.ok(small.cover < 0.02, String(small.cover));
  assert.equal(dottingWarning(small), undefined);
  const large = countDots(scene((v) => grid(40, (x, y) => dab(v, { x, y, length: 4, weight: 8 })), wide), wide);
  assert.ok(large.cover >= 0.02, String(large.cover));
  assert.notEqual(dottingWarning(large), undefined);
});

test("marks are measured under their transforms, and a picture placed over itself counts its marks once", () => {
  const twice = scene((v) => {
    const sheet = v.picture({ key: "sheet", width: 200, height: 100 }, () => grid(40, (x, y) => dab(v, { x, y, length: 3, weight: 7 })));
    return [v.place(sheet, 0, 0), v.place(sheet, 0, 0)];
  });
  assert.equal(countDots(twice, size).marks, 40);
  // Stretched 4× along x, a 3 px line of weight 2.5 is 12 px long and 5 wide (weight × √|det|): a stroke, though unscaled it is a dot.
  const stretched = countDots(scene((v) => v.at({ scale: [4, 1] }, grid(40, (x, y) => dab(v, { x: x / 4, y, length: 3, weight: 2.5 })))), size);
  assert.deepEqual([stretched.marks, stretched.dots], [40, 0]);
});
