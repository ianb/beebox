// rectPiece: a piece that is one ring once around an axis-aligned rectangle carries its bounds in its own pixels
// (drawn without an atlas cell); anything else does not.
import assert from "node:assert/strict";
import { test } from "node:test";
import { linShape, placePiece, rectPiece } from "../../src/gpu/geometry-cache.js";
import { cutRings } from "../../src/gpu/rings.js";

const cut = { x0: 0, y0: 0, x1: 100, y1: 100 };

test("a rectangle, either way round, with repeated or mid-side points, is a rect piece in its own pixels", () => {
  const p = placePiece(linShape([[10.25, 20.5, 40.75, 20.5, 40.75, 30, 10.25, 30]]), { tx: 0.5, ty: 0, cut });
  assert.deepEqual(p?.box, { x0: 10, y0: 20, x1: 42, y1: 30 });
  assert.deepEqual(p?.rect, [0.75, 0.5, 31.25, 10]);
  const back = placePiece(linShape([[10, 20, 10, 30, 20, 30, 30, 30, 30, 20, 10, 20]]), { tx: 0, ty: 0, cut });
  assert.deepEqual(back?.rect, [0, 0, 20, 10]);
});

test("a rectangle across the cut is cut to a rect piece", () => {
  const p = placePiece(linShape([[-50, -50, 150, -50, 150, 60.5, -50, 60.5]]), { tx: 0, ty: 0, cut });
  assert.deepEqual(p?.rect, [0, 0, 100, 60.5]);
});

test("a turned rectangle, a rectangle with a hole, a ring twice around, and an L shape are not", () => {
  const turned = [10, 20, 40, 20.001, 40, 30, 10, 30];
  const hole = [[0, 0, 50, 0, 50, 50, 0, 50], [10, 10, 10, 20, 20, 20, 20, 10]];
  const twice = [0, 0, 10, 0, 10, 10, 0, 10, 0, 0, 10, 0, 10, 10, 0, 10];
  const ell = [0, 0, 20, 0, 20, 10, 10, 10, 10, 20, 0, 20];
  const spur = [10, 20, 10, 30, 30, 30, 20, 30, 30, 30, 30, 20];
  for (const rings of [[turned], hole, [twice], [ell], [spur]]) assert.equal(placePiece(linShape(rings), { tx: 0, ty: 0, cut })?.rect, undefined, JSON.stringify(rings));
  const bare = { rings: [[0, 0, 10, 0, 10, 10, 0, 10]], box: { x0: 0, y0: 0, x1: 10, y1: 10 }, ox: 0, oy: 0 };
  assert.deepEqual(rectPiece(bare).rect, [0, 0, 10, 10]);
});

test("a ring twice around far from the origin is not a rect piece, though its area cancels to the box's", () => {
  const [x, y] = [268435457, 268435458];
  const twice = [x, y, x + 4, y, x + 4, y + 8, x, y + 8, x, y, x + 4, y, x + 4, y + 8, x, y + 8];
  assert.equal(placePiece(linShape([twice]), { tx: -268435456.5, ty: -268435458, cut })?.rect, undefined);
});

test("a cut slanted edge is interpolated, not moved onto the side", () => {
  const [ring] = cutRings([[-1e18, -1e18, 8, 8, 8, 0]], { x0: 0, y0: 0, x1: 20, y1: 20 });
  for (let i = 0; i + 1 < (ring ?? []).length; i += 2) assert.ok((ring?.[i] ?? 0) >= 0, JSON.stringify(ring));
});
