// Pickup's index (plan:canvas-loop-oil-paint-effects, track 2): the latest source added so far
// wins, whether it sits in the grid or is too big for it; a closed shape's closing edge counts.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { PickupSource } from "../../src/scene/pickup.js";
import { PickupIndex } from "../../src/scene/pickup.js";
import type { Geom, Mat } from "../../src/scene/nodes.js";

const ID: Mat = [1, 0, 0, 1, 0, 0];
const line = (a: readonly [number, number], b: readonly [number, number]): Geom => ({ kind: "poly", points: [a, b], closed: false });
const src = (geom: Geom, colour: number): PickupSource => ({ geom, matrix: ID, half: 4, colour });

test("the latest source under the point wins, across the grid and the sources too big for it", () => {
  const index = new PickupIndex();
  assert.equal(index.under([0, 0]), undefined, "no source");
  index.add(src(line([-5000, 0], [5000, 0]), 0xff0000));
  assert.equal(index.under([0, 0]), 0xff0000);
  index.add(src(line([-5, 0], [5, 0]), 0x0000ff));
  assert.equal(index.under([0, 0]), 0x0000ff);
  index.add(src(line([0, -5000], [0, 5000]), 0x00ff00));
  assert.equal(index.under([0, 0]), 0x00ff00);
  assert.equal(index.under([0, 20]), 0x00ff00, "only the broad green line passes there");
  assert.equal(index.under([300, 300]), undefined, "nothing within its half width");
});

test("a closed shape's closing edge counts; an open one's does not; a scaled source's half width is in device pixels", () => {
  const index = new PickupIndex();
  index.add(src({ kind: "rect", x: 0, y: 0, w: 100, h: 100 }, 0x123456));
  assert.equal(index.under([1, 50]), 0x123456);
  const open = new PickupIndex();
  open.add(src({ kind: "poly", points: [[0, 0], [100, 0], [100, 100], [0, 100]], closed: false }, 0x123456));
  assert.equal(open.under([1, 50]), undefined);
  const scaled = new PickupIndex();
  scaled.add({ geom: line([0, 0], [10, 0]), matrix: [3, 0, 0, 3, 0, 0], half: 6, colour: 0xabcdef });
  assert.equal(scaled.under([15, 5]), 0xabcdef);
  assert.equal(scaled.under([15, 7]), undefined);
});
