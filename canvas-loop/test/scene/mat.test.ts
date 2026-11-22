// matrixOf: an `at` scope as one matrix, with `pivot` the fixed point of rotate, skew and scale.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Vec2 } from "../../src/core/paint.js";
import { apply, matrixOf } from "../../src/scene/mat.js";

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
