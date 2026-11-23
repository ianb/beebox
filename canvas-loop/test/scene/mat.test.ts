// matrixOf: an `at` scope as one matrix, with `pivot` the fixed point of rotate, skew and scale.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Vec2 } from "../../src/core/paint.js";
import { UnsupportedCallError } from "../../src/scene/errors.js";
import { apply, axisMap, matrixOf, mul } from "../../src/scene/mat.js";

const near = (got: Vec2, want: Vec2): void => {
  assert.ok(Math.abs(got[0] - want[0]) < 1e-9 && Math.abs(got[1] - want[1]) < 1e-9, `got ${got.join(",")}, want ${want.join(",")}`);
};

test("pivot: rotate turns about the pivot, which stays in place", () => {
  const m = matrixOf({ rotate: Math.PI / 2, pivot: [10, 0] });
  near(apply(m, [10, 0]), [10, 0]);
  near(apply(m, [20, 0]), [10, 10]);
});

test("pivot: translate moves the pivot with everything else", () => {
  const m = matrixOf({ translate: [5, 5], rotate: Math.PI / 2, pivot: [10, 0] });
  near(apply(m, [10, 0]), [15, 5]);
  near(apply(m, [20, 0]), [15, 15]);
});

test("pivot: scale and skew keep it in place; alone it changes nothing", () => {
  near(apply(matrixOf({ scale: [2, 3], pivot: [4, 4] }), [4, 4]), [4, 4]);
  near(apply(matrixOf({ scale: [2, 3], pivot: [4, 4] }), [5, 5]), [6, 7]);
  near(apply(matrixOf({ skew: [0.4, 0.2], pivot: [7, -3] }), [7, -3]), [7, -3]);
  assert.deepEqual(matrixOf({ pivot: [7, -3] }), [1, 0, 0, 1, 0, 0]);
});

test("axisMap: axis-aligned and quarter turns map, judged relative to the transform's own scale", () => {
  assert.deepEqual(axisMap(matrixOf({ scale: [2, 3] }), "group"), { x: 2, y: 3, swapped: false });
  const quarter = axisMap(matrixOf({ rotate: Math.PI / 2, scale: [2, 3] }), "group");
  assert.ok(quarter.swapped && Math.abs(quarter.x - 3) < 1e-9 && Math.abs(quarter.y - 2) < 1e-9, JSON.stringify(quarter));
  // A 30° turn at a tiny scale: the same answer in canvas units and at pixel ratio 2.
  const tiny = matrixOf({ rotate: Math.PI / 6, scale: 0.00005 });
  for (const m of [tiny, mul([2, 0, 0, 2, 0, 0], tiny)]) assert.throws(() => axisMap(m, "group"), UnsupportedCallError);
  const flat = matrixOf({ scale: 0.00005 });
  for (const m of [flat, mul([2, 0, 0, 2, 0, 0], flat)]) assert.equal(axisMap(m, "group").swapped, false);
});

test("axisMap: a skewed y column is not hidden by a long x column", () => {
  assert.throws(() => axisMap([100000, 0, 3, 1, 0, 0], "group"), UnsupportedCallError);
});
