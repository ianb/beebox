import assert from "node:assert/strict";
import { test } from "node:test";
import { coverRows, fabricPoint, traceGuide, type FabricRow } from "@ianb/dapple/geometry";

test("keep a protruding knee between cloth knots and space around both legs", () => {
  const garment = [[0, 0, 8], [10, 0, 8]] as const;
  const near = [[0, 2, 4], [3, -5, 1], [10, 2, 3]] as const;
  const far = [[0, 1, 4], [6, 5, 10], [12, 6, 7]] as const;
  const fitted = coverRows(garment, { body: [near, far], clearance: 1 });
  assert.deepEqual(fitted, [[0, 0, 8], [3, -6, 8], [6, -3, 11], [10, 0, 9]]);
  assert.deepEqual(coverRows(fitted, { body: [near, far], clearance: 1 }), fitted);
  assert.deepEqual(coverRows(garment, { body: [] }), garment);
});

test("fit a short boot only over its covered range", () => {
  const boot = [[3, 1, 3], [5, 1, 3]] as const;
  assert.deepEqual(coverRows(boot, { body: [[[0, 0, 2], [6, 0, 8]]] }), [[3, 0, 5], [5, 0, 7]]);
  const bad: FabricRow[] = [[0, 4, 2], [1, 5, 6]];
  assert.throws(() => coverRows(boot, { body: [bad] }), /increasing/);
  assert.throws(() => coverRows(boot.toReversed(), { body: [] }), /increasing/);
  assert.throws(() => coverRows(boot, { body: [], clearance: -1 }), /clearance/);
});

test("fabric coordinates map to the moving surface, including the far seam", () => {
  const grid = [[[0, 0], [4, 8]], [[10, 2], [14, 8]], [[18, 0], [22, 10]]] as const;
  assert.deepEqual(fabricPoint(grid, [0.25, 0.5]), [7, 4.5]);
  assert.deepEqual(fabricPoint(grid, [1, 1]), [22, 10]);
  assert.throws(() => fabricPoint(grid, [1.1, 1]), /fabric u/);
  assert.throws(() => fabricPoint([], [0, 0]), /grid/);
});

test("keeping the same grid makes room for off-grid peaks on either side", () => {
  const cloth = [[0, 0, 10], [10, 0, 10], [20, 0, 10]] as const;
  const body = [[[0, 1, 9], [2, -3, 6], [8, 0, 11], [10, 1, 9]]] as const;
  assert.deepEqual(coverRows(cloth, { body, keepRows: true }), [[0, -3, 11], [10, -3, 11], [20, 0, 10]]);
});

test("traceGuide samples absolute screen headings in order at midpoints", () => {
  const samples: number[] = [];
  const points = traceGuide([5, 8], {
    length: 12, segments: 4,
    heading(u) { samples.push(u); return (u - 0.125) * 360; },
  });
  assert.deepEqual(samples, [0.125, 0.375, 0.625, 0.875]);
  assert.deepEqual(points.map(([x, y]) => [Math.round(x), Math.round(y)]),
    [[5, 8], [8, 8], [8, 11], [5, 11], [5, 8]]);
});

test("a stationary root can carry a moving band of constant-length guides", () => {
  for (const t of [0, 1, 0.3, 0]) {
    const grid = [0, 8].map(x => traceGuide([x, 0], {
      length: 120, segments: 24, heading: u => 90 + 50 * u * Math.sin(t - 3 * u),
    }));
    assert.deepEqual(fabricPoint(grid, [0.5, 0]), [4, 0]);
    let prev = fabricPoint(grid, [0.5, 0]);
    for (let i = 1; i <= 24; i++) {
      const next = fabricPoint(grid, [0.5, i / 24]);
      assert.ok(Math.abs(Math.hypot(next[0] - prev[0], next[1] - prev[1]) - 5) < 1e-10);
      prev = next;
    }
  }
});

test("traceGuide rejects invalid geometry and headings", () => {
  const valid = { length: 5, segments: 1, heading: () => 90 };
  for (const bad of [{ length: 0 }, { length: Infinity }, { segments: 0 },
    { segments: 1.2 }, { heading: () => NaN }]) {
    assert.throws(() => traceGuide([1, 2], { ...valid, ...bad }), /traceGuide/);
  }
  assert.throws(() => traceGuide([NaN, 2], valid), /traceGuide/);
});
