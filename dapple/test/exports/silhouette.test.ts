import assert from "node:assert/strict";
import { test } from "node:test";
import type { Vec2 } from "@ianb/dapple";
import { projectInks, projectSilhouette } from "@ianb/dapple/body";

const view = { width: 4, height: 4, scale: 1, origin: [0, 4] as const };
function tile(x: number, y: number) {
  return [x, y, 0, x + 1, y, 0, x + 1, y + 1, 0, x, y + 1, 0];
}
function grid(mask: number) {
  const positions: number[] = [],
    indices: number[] = [],
    inks: number[] = [];
  for (let i = 0; i < 9; i++)
    if (mask & (1 << i)) {
      const n = positions.length / 3;
      positions.push(...tile(i % 3, Math.floor(i / 3)));
      indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
      inks.push(1, 1);
    }
  return { positions, indices, inks };
}
function area(points: Vec2[]) {
  let total = 0;
  for (const [i, p] of points.entries()) {
    const q = points[(i + 1) % points.length];
    assert(q);
    assert.equal(Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]), 1);
    total += p[0] * q[1] - q[0] * p[1];
  }
  return total / 2;
}
test("indexed contours conserve area on every 3 by 3 occupancy pattern", () => {
  for (let mask = 0; mask < 512; mask++) {
    const mesh = grid(mask);
    const { outline, regions } = projectSilhouette(mesh, view);
    assert.deepEqual(outline, regions.get(1) ?? []);
    assert.equal(
      outline.reduce((sum, points) => sum + area(points), 0),
      mesh.inks.length / 2,
    );
  }
  assert.deepEqual(projectSilhouette(grid(17), view).outline.map(area), [1, 1]);
  assert.deepEqual(
    projectSilhouette(grid(495), view)
      .outline.map(area)
      .toSorted((a, b) => a - b),
    [-1, 9],
  );
});
test("turning around reveals the back ink and removes the occluded region", () => {
  const mesh = {
    positions: [...tile(0, 0), ...tile(0, 0).map((v, i) => (i % 3 === 2 ? 1 : v))],
    indices: [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7],
    inks: [2, 2, 1, 1],
  };
  assert.deepEqual([...projectSilhouette(mesh, view).regions.keys()], [1]);
  assert.deepEqual([...projectSilhouette(mesh, { ...view, origin: [4, 4], yaw: Math.PI }).regions.keys()], [2]);
  assert.deepEqual([...projectSilhouette(mesh, { ...view, shade: (ink) => ink + 3 }).regions.keys()], [4]);
});
test("bad mesh inputs fail before walking the grid", () => {
  assert.throws(() => projectSilhouette(grid(1), { ...view, width: 0 }));
  assert.throws(() => projectSilhouette({ ...grid(1), positions: [] }, view));
  assert.throws(() => projectSilhouette({ ...grid(1), inks: [1, 0] }, view));
  assert.throws(() => projectSilhouette(grid(1), { ...view, shade: () => NaN }));
});

test("pixel painters get visible material ids without tracing or narrowing the palette", () => {
  const mesh = {
    positions: [...tile(1, 2), ...tile(1, 2).map((v, i) => (i % 3 === 2 ? 1 : v))],
    indices: [0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7],
    inks: [2, 2, 70000, 70000],
  };
  const samples = projectInks(mesh, { ...view, shade: ink => ink + 1 });
  const expected = new Uint32Array(16);
  expected[5] = 70001;
  assert.deepEqual(samples, expected);
  samples.fill(3);
  assert.equal(projectInks(mesh, view)[5], 70000);
});
