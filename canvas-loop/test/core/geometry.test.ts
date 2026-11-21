import assert from "node:assert/strict";
import { test } from "node:test";
import { angle, box, dist, lerpPoint, polar, ring, wobble } from "../../src/core/geometry.js";

const near = (...args: [a: readonly number[], b: readonly number[], what: string]): void => {
  const [a, b, what] = args;
  for (const [i, x] of a.entries()) assert.ok(Math.abs(x - (b[i] ?? Number.NaN)) < 1e-9, `${what}: ${a} vs ${b}`);
};

test("points, distances and angles", () => {
  assert.equal(dist([0, 0], [3, 4]), 5);
  assert.equal(angle([0, 0], [0, 10]), Math.PI / 2, "y down: straight down is a quarter turn clockwise");
  assert.deepEqual(lerpPoint([0, 0], [10, 20], 0.25), [2.5, 5]);
  near(polar([10, 10], 5, Math.PI), [5, 10], "polar");
  near(ring([0, 0], { r: 10, ry: 5, n: 4 })[1] ?? [], [0, 5], "an ellipse's second point");
  assert.deepEqual(box(1, 2, 3, 4), [[1, 2], [4, 2], [4, 6], [1, 6]]);
});

test("wobble resamples every step and stays within amp of the outline", () => {
  const square = box(0, 0, 100, 100);
  const out = wobble(square, { seed: 5, amp: 3, step: 10 });
  assert.equal(out.length, 40, "ten points along each side");
  for (const [x, y] of out) {
    const off = Math.min(Math.abs(x), Math.abs(x - 100), Math.abs(y), Math.abs(y - 100));
    assert.ok(off <= 3 + 1e-9, `point ${x},${y} is ${off} from the square`);
  }
  assert.deepEqual(wobble(square, { seed: 5 }), wobble(square, { seed: 5 }), "the same seed, the same waver");
  assert.throws(() => wobble(square, { seed: 1, step: 0 }), /step/);
});

test("wobble returns nothing for no points and refuses a step too small to sample", () => {
  assert.deepEqual(wobble([], { seed: 1, closed: false }), []);
  assert.throws(() => wobble(box(0, 0, 100, 100), { seed: 1, step: Number.MIN_VALUE }), /larger step/);
});
