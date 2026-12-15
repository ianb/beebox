import assert from "node:assert/strict";
import { test } from "node:test";
import { angle, arcPoint, box, dist, lerpPoint, polar, ring, twoBone, wobble } from "../../src/core/geometry.js";

const near = (...args: [a: readonly number[], b: readonly number[], what: string]): void => {
  const [a, b, what] = args;
  for (const [i, x] of a.entries()) assert.ok(Math.abs(x - (b[i] ?? Number.NaN)) < 1e-9, `${what}: ${a} vs ${b}`);
};

test("points, distances and angles", () => {
  assert.equal(dist([0, 0], [3, 4]), 5);
  assert.equal(angle([0, 0], [0, 10]), 90, "y down: straight down is a quarter turn clockwise");
  assert.deepEqual(lerpPoint([0, 0], [10, 20], 0.25), [2.5, 5]);
  near(polar([10, 10], 5, 180), [5, 10], "polar");
  near(ring([0, 0], { r: 10, n: 4, start: 90 })[0] ?? [], [0, 10], "ring starts at a clockwise quarter turn");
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

test("twoBone bends the middle joint the way asked and clamps to its reach", () => {
  const leg = twoBone([0, 0], [0, 20], { upper: 14, lower: 14, bend: -1 });
  assert.ok(leg.joint[0] > 0, "bend -1 turns the knee anticlockwise from straight down: toward +x");
  assert.ok(Math.abs(dist(leg.joint, [0, 0]) - 14) < 1e-9 && Math.abs(dist(leg.joint, leg.end) - 14) < 1e-9);
  assert.equal(leg.reached, true);
  const far = twoBone([0, 0], [0, 100], { upper: 14, lower: 14, bend: 1 });
  assert.deepEqual([far.reached, Math.round(far.end[1])], [false, 28]);
  const onRoot = twoBone([5, 5], [5, 5], { upper: 14, lower: 10, bend: 1 });
  assert.ok([...onRoot.joint, ...onRoot.end].every(Number.isFinite), "a target on the root gives numbers, not NaN");
  assert.deepEqual([onRoot.reached, Math.round(dist(onRoot.end, [5, 5]))], [false, 4], "folded as far as it goes, straight down");
});

test("an arc bows off the straight line, left of travel for a positive bend", () => {
  near(arcPoint([0, 0], [100, 0], 0, 0.3), [0, 0], "starts at a");
  near(arcPoint([0, 0], [100, 0], 1, 0.3), [100, 0], "ends at b");
  near(arcPoint([0, 0], [100, 0], 0.5, 0.3), [50, -30], "a move right bows up by bend × distance");
  near(arcPoint([0, 0], [100, 0], 0.5, -0.3), [50, 30], "a negative bend bows the other way");
  near(arcPoint([0, 0], [100, 0], 0.5, 0.5), [50, -50], "0.5 is a half circle");
  near(arcPoint([0, 0], [0, 100], 0.5, 0.2), [20, 50], "a move down bows to the screen's right");
  near(arcPoint([0, 0], [100, 0], 0.25, 0.5), [50 - 50 * Math.SQRT1_2, -50 * Math.SQRT1_2], "an even pace: a quarter of the way is a quarter of the sweep");
  assert.deepEqual(arcPoint([0, 0], [10, 20], 0.25, 0), lerpPoint([0, 0], [10, 20], 0.25), "no bend is a straight line");
  assert.deepEqual(arcPoint([5, 5], [5, 5], 0.5, 0.3), [5, 5], "no distance stays put");
  assert.throws(() => arcPoint([0, 0], [1, 0], 0.5, Number.NaN), /bend/);
});
