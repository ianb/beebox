// The kept-raster tile grid (rasters.ts) centers a picture's reach in a tile when it fits: its phase stays in
// [0, TILE) whatever the coordinates, a small picture drawn across its origin is one tile, and tile enumeration ends
// however far out the view is; a renderer's own tile size (the stills build's 512) cuts the same way.
import assert from "node:assert/strict";
import { test } from "node:test";
import { TILE, gridPhase, tilesOver } from "../../src/gpu/rasters.js";

test("a picture drawing at x0 = -1e20 has a phase in [0, 2048): a 100 px view is one tile, its index small", () => {
  const phase = gridPhase({ x0: -1e20, y0: -1e20, x1: -1e20 + 1e6, y1: -1e20 + 1e6 }, TILE);
  for (const p of phase) assert.ok(p >= 0 && p < TILE, `phase ${p}`);
  assert.deepEqual(tilesOver({ x0: 0, y0: 0, x1: 100, y1: 100 }, { phase, tile: TILE }), [{ x0: phase[0], y0: phase[1], x1: phase[0] + TILE, y1: phase[1] + TILE }]);
});

test("a reach that fits one tile is centered in it: [-3, 3) gets phase 1024; a 2,040 px reach from x = 1 keeps 4 px each side", () => {
  const phase = gridPhase({ x0: -3, y0: -3, x1: 3, y1: 3 }, TILE);
  assert.deepEqual(phase, [1024, 1024]);
  assert.deepEqual(tilesOver({ x0: -3, y0: -3, x1: 3, y1: 3 }, { phase, tile: TILE }), [{ x0: -1024, y0: -1024, x1: 1024, y1: 1024 }]);
  const wide = { x0: 1, y0: 1, x1: 2041, y1: 9 };
  assert.deepEqual(tilesOver(wide, { phase: gridPhase(wide, TILE), tile: TILE }).map((t) => [t.x0, t.x1]), [[-3, 2045]]);
  assert.equal(tilesOver({ x0: -3, y0: -3, x1: 3, y1: 3 }, { phase: [0, 0], tile: TILE }).length, 4, "the origin grid cuts it in four");
});

test("an empty reach gives the origin grid", () => {
  assert.deepEqual(gridPhase({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }, TILE), [0, 0]);
});

test("a view at x = 2^64, too far out to step by a tile, ends: no tile that rounds to nothing", () => {
  // At 2^64 a tile index is 2^53, where index + 1 rounds back to it: every tile there is empty.
  const tiles = tilesOver({ x0: 2 ** 64, y0: 0, x1: 2 ** 64 + 4096, y1: 100 }, { phase: [0, 0], tile: TILE });
  assert.ok(tiles.length <= 3, `${tiles.length} tiles`);
  for (const t of tiles) assert.ok(t.x0 < t.x1 && t.y0 < t.y1, JSON.stringify(t));
});

test("a tile side of 512: a 6 px reach is centered in one 512 px tile; a 1,000 px view at the origin grid is two by two", () => {
  const phase = gridPhase({ x0: -3, y0: -3, x1: 3, y1: 3 }, 512);
  assert.deepEqual(phase, [256, 256]);
  assert.deepEqual(tilesOver({ x0: -3, y0: -3, x1: 3, y1: 3 }, { phase, tile: 512 }), [{ x0: -256, y0: -256, x1: 256, y1: 256 }]);
  assert.equal(tilesOver({ x0: 0, y0: 0, x1: 1000, y1: 1000 }, { phase: [0, 0], tile: 512 }).length, 4);
});
