// /geometry vectors: zero vectors have stated answers, and cross counts a clockwise-on-screen turn as positive.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Vec2 } from "../../src/core/paint.js";
import { add, cross, dot, length, normalize, project, reflect, rotate, scale, sub } from "../../src/core/vector.js";

const near = (got: Vec2, want: Vec2): void => {
  assert.ok(Math.abs(got[0] - want[0]) < 1e-9 && Math.abs(got[1] - want[1]) < 1e-9, `got ${got.join(",")}, want ${want.join(",")}`);
};

test("arithmetic", () => {
  assert.deepEqual(add([1, 2], [3, 4]), [4, 6]);
  assert.deepEqual(sub([1, 2], [3, 5]), [-2, -3]);
  assert.deepEqual(scale([1, -2], 3), [3, -6]);
  assert.equal(dot([1, 2], [3, 4]), 11);
  assert.equal(length([3, 4]), 5);
});

test("cross is positive for a clockwise turn on screen (right, then down)", () => {
  assert.equal(cross([1, 0], [0, 1]), 1);
  assert.equal(cross([0, 1], [1, 0]), -1);
});

test("zero vectors: normalize and project give [0, 0], reflect off a zero normal is unchanged", () => {
  assert.deepEqual(normalize([0, 0]), [0, 0]);
  near(normalize([3, 4]), [0.6, 0.8]);
  assert.deepEqual(project([3, 4], [0, 0]), [0, 0]);
  near(project([3, 4], [2, 0]), [3, 0]);
  assert.deepEqual(reflect([1, -1], [0, 0]), [1, -1]);
});

test("reflect normalizes a non-unit normal", () => {
  near(reflect([1, -1], [0, 2]), [1, 1]);
});

test("rotate turns clockwise on screen, about the origin or a point", () => {
  near(rotate([1, 0], Math.PI / 2), [0, 1]);
  near(rotate([20, 0], Math.PI / 2, [10, 0]), [10, 10]);
});
