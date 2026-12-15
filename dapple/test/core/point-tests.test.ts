// /geometry point tests, rectangles and segment intersection: the cases that catch a likely mistake.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PathCommand } from "../../src/core/paint.js";
import { inCircle, inEllipse, inPath, inPolygon, inRect, inRoundRect, onStroke, rectOverlap, rectUnion, segmentIntersection } from "../../src/core/point-tests.js";

const square = (...[x, y, s, clockwise]: [number, number, number, boolean]): PathCommand[] => {
  const corners: [number, number][] = clockwise ? [[x, y], [x + s, y], [x + s, y + s], [x, y + s]] : [[x, y], [x, y + s], [x + s, y + s], [x + s, y]];
  return [["M", ...corners[0] ?? [0, 0]], ...corners.slice(1).map(([px, py]): PathCommand => ["L", px, py]), ["Z"]];
};

test("inPath: an inner square drawn the other way round is a hole; drawn the same way it is filled", () => {
  const holed = [...square(0, 0, 30, true), ...square(10, 10, 10, false)];
  assert.equal(inPath([15, 15], holed), false);
  assert.equal(inPath([5, 5], holed), true);
  assert.equal(inPath([15, 15], [...square(0, 0, 30, true), ...square(10, 10, 10, true)]), true);
  assert.equal(inPath([40, 15], holed), false);
});

test("inRect takes a negative width as the box to its left", () => {
  assert.equal(inRect([5, 5], 10, 0, -10, 10), true);
  assert.equal(inRect([15, 5], 10, 0, -10, 10), false);
  assert.equal(inRect([10, 10], 0, 0, 10, 10), true, "edges included");
});

test("circles, ellipses, rounded boxes and polygons", () => {
  assert.equal(inCircle([3, 4], 0, 0, 5), true);
  assert.equal(inCircle([3, 4.1], 0, 0, 5), false);
  assert.equal(inEllipse([9, 0], 0, 0, 10, 2), true);
  assert.equal(inEllipse([0, 3], 0, 0, 10, 2), false);
  assert.equal(inEllipse([0, 0], 0, 0, 0, 2), false, "a zero radius holds nothing");
  // A 40×20 box with radius 30 clamps to 10: the corner (0.5, 0.5) is cut off, (5, 5) is in.
  assert.equal(inRoundRect([0.5, 0.5], 0, 0, 40, 20, 30), false);
  assert.equal(inRoundRect([5, 5], 0, 0, 40, 20, 30), true);
  assert.equal(inRoundRect([20, 0], 0, 0, 40, 20, 30), true, "an edge between the corners");
  assert.equal(inPolygon([5, 5], [[0, 0], [10, 0], [10, 10], [0, 10]]), true);
  assert.equal(inPolygon([15, 5], [[0, 0], [10, 0], [10, 10], [0, 10]]), false);
});

test("onStroke: within half the weight of the line, round at the ends; closed adds the last edge", () => {
  const points: [number, number][] = [[0, 0], [10, 0], [10, 10]];
  assert.equal(onStroke([5, 1.9], { points, strokeWidth: 4 }), true);
  assert.equal(onStroke([5, 2.1], { points, strokeWidth: 4 }), false);
  assert.equal(onStroke([-1.5, -1.2], { points, strokeWidth: 4 }), true, "a round end");
  assert.equal(onStroke([5, 5], { points, strokeWidth: 2 }), false);
  assert.equal(onStroke([5, 5], { points, strokeWidth: 2, closed: true }), true, "the closing edge from (10, 10) to (0, 0)");
  assert.equal(onStroke([0, 0], { points: [], strokeWidth: 2 }), false);
});

test("rectangles: union; overlap, touching gives zero width, apart gives undefined", () => {
  assert.deepEqual(rectUnion({ x: 0, y: 0, w: 10, h: 10 }, { x: 20, y: 5, w: 5, h: 10 }), { x: 0, y: 0, w: 25, h: 15 });
  assert.deepEqual(rectOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 }), { x: 5, y: 5, w: 5, h: 5 });
  assert.deepEqual(rectOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 10, y: 2, w: 5, h: 5 }), { x: 10, y: 2, w: 0, h: 5 });
  assert.equal(rectOverlap({ x: 0, y: 0, w: 10, h: 10 }, { x: 11, y: 2, w: 5, h: 5 }), undefined);
});

test("segmentIntersection: a crossing, a shared endpoint, parallel and missing segments", () => {
  assert.deepEqual(segmentIntersection([0, 0], [10, 10], [0, 10], [10, 0]), [5, 5]);
  assert.deepEqual(segmentIntersection([0, 0], [10, 0], [10, 0], [10, 10]), [10, 0]);
  assert.equal(segmentIntersection([0, 0], [10, 0], [0, 1], [10, 1]), undefined);
  assert.equal(segmentIntersection([0, 0], [10, 0], [5, 0], [15, 0]), undefined, "collinear");
  assert.equal(segmentIntersection([0, 0], [10, 0], [11, -1], [11, 1]), undefined);
});
