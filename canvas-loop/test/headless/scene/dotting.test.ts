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

test("the bounds: 9 dots of 30 marks warn and 8 do not; a mark exactly 1.5 of its width long is a stroke", () => {
  const mix = (dots: number, edge: number): ReturnType<typeof countDots> =>
    countDots(scene((v) => grid(30, (x, y) => dab(v, i(x, y) < dots ? { x, y, length: 3, weight: 7 } : { x, y, length: edge, weight: 4 }))), size);
  const i = (x: number, y: number): number => (x - 10) / 18 + ((y - 10) / 18) * 10;
  assert.match(dottingWarning(mix(9, 6)) ?? "", /^dotting: 30% of 30 brushed marks/);
  assert.equal(dottingWarning(mix(8, 6)), undefined);
  assert.equal(mix(9, 6).dots, 9, "a 6 px mark 4 wide is a stroke");
  assert.equal(mix(9, 5.9).dots, 30, "a 5.9 px mark 4 wide is a dot");
});

test("marks wholly off the canvas are not counted; marks that differ in length by less than a pixel are not merged", () => {
  const off = countDots(scene((v) => [grid(40, (x, y) => dab(v, { x, y, length: 3, weight: 7 })), grid(110, (x, y) => dab(v, { x: x + 1000, y, length: 30, weight: 4 }))]), size);
  assert.deepEqual([off.marks, off.dots], [40, 40]);
  const near = countDots(scene((v) => [dab(v, { x: 50, y: 50, length: 2.9, weight: 2 }), dab(v, { x: 49.9, y: 50, length: 3.1, weight: 2 })]), size);
  assert.equal(near.marks, 2);
});

test("a group or placement at opacity 0 and a singular transform count no marks; crossing dabs with one box stay two marks", () => {
  const dots = (v: View): Drawing => grid(40, (x, y) => dab(v, { x, y, length: 3, weight: 7 }));
  assert.equal(countDots(scene((v) => v.group({ opacity: 0 }, dots(v))), size).marks, 0);
  assert.equal(countDots(scene((v) => v.place(v.picture({ key: "dots", width: 200, height: 100 }, () => dots(v)), 0, 0, { opacity: 0 })), size).marks, 0);
  assert.equal(countDots(scene((v) => v.at({ scale: [1, 0] }, dots(v))), size).marks, 0);
  const brushed = { stroke: "#335", weight: 5, brush: "ink" } as const;
  assert.equal(countDots(scene((v) => [v.line(9, 9, 13, 13, brushed), v.line(9, 13, 13, 9, brushed)]), size).marks, 2);
});
