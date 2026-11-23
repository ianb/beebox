// The grid's row index of a fill's edges (winding.ts) gives `winding`'s sum at every point: on a thin triangle whose
// top is one ulp above a pixel row, on random rings at bucket boundaries and between, on a zigzag, and on a polygon
// too large to spread into Math.min.
import assert from "node:assert/strict";
import { test } from "node:test";
import type { Poly } from "../../../src/scene/geometry/flatten.js";
import { Rows, winding } from "../../../src/scene/hit/winding.js";

const direct = (polys: readonly Poly[], p: readonly [number, number]): number => polys.reduce((w, poly) => w + winding(poly.pts, p), 0);

test("a triangle whose top is one ulp above y = 1: the index and winding agree at (2, 1)", () => {
  const polys = [{ pts: [0, 1 + Number.EPSILON, 0, -6.2, 4, 1 + Number.EPSILON], closed: true }];
  assert.equal(new Rows(polys).wind([2, 1]), direct(polys, [2, 1]));
  assert.equal(direct(polys, [2, 1]), 1);
});

test("random rings, a zigzag and an odd ring: the index and winding agree at every probe point", () => {
  let seed = 7;
  const rand = (): number => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return seed / 2 ** 31;
  };
  const rings: Poly[][] = Array.from({ length: 20 }, () => Array.from({ length: 1 + Math.floor(rand() * 3) }, () => ({ pts: Array.from({ length: 2 * (3 + Math.floor(rand() * 40)) }, () => Math.round(rand() * 64) / 2), closed: true })));
  rings.push([{ pts: Array.from({ length: 4000 }, (_, i) => (i % 2 === 0 ? i / 40 : (i / 2) % 2 === 0 ? 0 : 60)), closed: true }]);
  rings.push([{ pts: [0, 0, 4, 0, 4], closed: true }]);
  for (const polys of rings) {
    const rows = new Rows(polys);
    for (let y = -1; y <= 65; y += 0.5) for (let x = -1; x <= 33; x += 0.5) assert.equal(rows.wind([x, y]), direct(polys, [x, y]), `(${x}, ${y})`);
  }
});

test("a 75,000-vertex polygon builds its index", () => {
  const pts = Array.from({ length: 150_000 }, (_, i) => (i % 2 === 0 ? 32 + 20 * Math.cos(i / 24_000) : 32 + 20 * Math.sin(i / 24_000)));
  assert.equal(new Rows([{ pts, closed: true }]).wind([32, 32]), direct([{ pts, closed: true }], [32, 32]));
});
