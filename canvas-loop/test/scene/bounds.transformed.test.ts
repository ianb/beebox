// transformed: the box of a box under a matrix, computed without per-corner arrays, equals the box around the
// four transformed corners bit for bit (rotations, flips, skews, degenerate and huge scales).
import assert from "node:assert/strict";
import { test } from "node:test";
import { boxOf, transformed } from "../../src/scene/bounds.js";
import { apply } from "../../src/scene/mat.js";
import type { Mat } from "../../src/scene/nodes.js";

test("transformed equals the box around the four transformed corners exactly", () => {
  let seed = 7;
  const rand = (): number => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed / 2 ** 31;
  };
  const pick = (): number => [0, 1, -1, 0.5, 1e-7, 3e9][Math.floor(rand() * 6)] ?? 0;
  const value = (): number => (rand() < 0.3 ? pick() : (rand() - 0.5) * 2000);
  for (let i = 0; i < 20_000; i++) {
    const m: Mat = [value(), value(), value(), value(), value(), value()];
    const xs = [value(), value()].toSorted((a, b) => a - b);
    const ys = [value(), value()].toSorted((a, b) => a - b);
    const b = { x0: xs[0] ?? 0, y0: ys[0] ?? 0, x1: xs[1] ?? 0, y1: ys[1] ?? 0 };
    const want = boxOf([apply(m, [b.x0, b.y0]), apply(m, [b.x1, b.y0]), apply(m, [b.x0, b.y1]), apply(m, [b.x1, b.y1])]);
    assert.deepEqual(transformed(m, b), want, `m ${m.join(",")} box ${JSON.stringify(b)}`);
  }
});

test("a corner that adds opposite infinities is NaN, as the corner-by-corner box makes it", () => {
  const b = { x0: -1e308, y0: -1e308, x1: 1e308, y1: 1e308 };
  const box = transformed([2, 0, 2, 1, 0, 0], b);
  assert.ok(Number.isNaN(box.x0) && Number.isNaN(box.x1), JSON.stringify(box));
});

test("an empty box stays empty", () => {
  const empty = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  assert.equal(transformed([2, 0, 0, 2, 5, 5], empty), empty);
});
