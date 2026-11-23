// The kept-raster tile grid (rasters.ts) starts 16 px before the corner of what a picture draws: its phase stays in
// [0, TILE) whatever the coordinates, a small picture drawn across its origin is one tile, and tile enumeration ends
// however far out the view is.
import assert from "node:assert/strict";
import { test } from "node:test";
import { TILE, gridPhase, tilesOver } from "../../src/gpu/rasters.js";

test("a picture drawing at x0 = -1e20 has a phase in [0, 2048): a 100 px view is one tile, its index small", () => {
  const phase = gridPhase({ x0: -1e20, y0: -1e20, x1: -1e20 + 1e6, y1: -1e20 + 1e6 });
  for (const p of phase) assert.ok(p >= 0 && p < TILE, `phase ${p}`);
  assert.deepEqual(tilesOver({ x0: 0, y0: 0, x1: 100, y1: 100 }, phase), [{ x0: phase[0], y0: phase[1], x1: phase[0] + TILE, y1: phase[1] + TILE }]);
});

test("a box from x0 = -3 has phase 2029 (16 px of margin) and one tile over [-3, 3)", () => {
  const phase = gridPhase({ x0: -3, y0: -3, x1: 3, y1: 3 });
  assert.deepEqual(phase, [2029, 2029]);
  assert.deepEqual(tilesOver({ x0: -3, y0: -3, x1: 3, y1: 3 }, phase), [{ x0: -19, y0: -19, x1: 2029, y1: 2029 }]);
  assert.equal(tilesOver({ x0: -3, y0: -3, x1: 3, y1: 3 }, [0, 0]).length, 4, "the origin grid cuts it in four");
});

test("an empty reach gives the origin grid", () => {
  assert.deepEqual(gridPhase({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }), [0, 0]);
});

test("a view at x = 2^64, too far out to step by a tile, ends: no tile that rounds to nothing", () => {
  // At 2^64 a tile index is 2^53, where index + 1 rounds back to it: every tile there is empty.
  const tiles = tilesOver({ x0: 2 ** 64, y0: 0, x1: 2 ** 64 + 4096, y1: 100 }, [0, 0]);
  assert.ok(tiles.length <= 3, `${tiles.length} tiles`);
  for (const t of tiles) assert.ok(t.x0 < t.x1 && t.y0 < t.y1, JSON.stringify(t));
});
