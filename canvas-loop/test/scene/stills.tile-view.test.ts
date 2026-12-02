// Which tiles of a built still the under layer shows
// (plan:canvas-loop-tiles-phase2.subplan, Track 2): the level nearest the zoom in
// log2, clamped to the levels; the tiles a box covers plus one of margin,
// through the same per-level transform the layer places; nearest the center
// first.
import assert from "node:assert/strict";
import { test } from "node:test";
import { stillLevels } from "../../src/scene/stills/decl.js";
import type { StillLevel } from "../../src/scene/stills/decl.js";
import { allTiles, levelFor, tilesByDistance, tilesInView } from "../../src/scene/stills/tile-view.js";
import { underTransform } from "../../src/scene/stills/under-frame.js";
import type { Mat } from "../../src/scene/nodes.js";

// The map's ground at scale 4: five levels, 3840×7840 texels down to 240×490.
const LEVELS = stillLevels({ width: 960, height: 1960, scale: 4 });
const level = (k: number): StillLevel => LEVELS[k] ?? assert.fail(`no level ${String(k)}`);

test("levelFor: the level nearest the zoom in log2, between 0 and the coarsest", () => {
  const at = (s: number, ratio: number): number => levelFor({ matrix: [s, 0, 0, s, 13, -7], ratio, scale: 4, coarsest: 4 });
  // d = |m0| × ratio device px per unit: 4 is level 0's own scale, 2 level 1's.
  assert.deepEqual([at(2, 2), at(1, 2), at(0.5, 2), at(0.25, 2), at(0.125, 2)], [0, 1, 2, 3, 4]);
  // Past level 0 (sharper than built) and past the coarsest, clamped.
  assert.deepEqual([at(8, 2), at(0.01, 2), at(0, 2)], [0, 4, 4]);
  // At a boundary in log2 the nearer wins: 4/d = 2^0.49 rounds to 0, 2^0.51 to 1.
  assert.deepEqual([at(4 / 2 ** 0.49, 1), at(4 / 2 ** 0.51, 1)], [0, 1]);
  // A mirrored matrix zooms by its magnitude.
  assert.equal(levelFor({ matrix: [-1, 0, 0, -1, 0, 0], ratio: 2, scale: 4, coarsest: 4 }), 1);
});

const view = (a: { matrix: Mat; ratio: number; box: { width: number; height: number }; k: number }): { t: ReturnType<typeof underTransform>; box: { width: number; height: number } } => {
  const backing = { width: Math.round(a.box.width * a.ratio), height: Math.round(a.box.height * a.ratio), ratio: a.ratio };
  return { t: underTransform({ matrix: a.matrix, backing, box: a.box, still: { scale: level(a.k).scale } }), box: a.box };
};

test("tilesInView: the tiles the box covers plus one of margin, clamped, through the level's own transform", () => {
  // 1440×900 CSS px at DPR 2, level 0 at its own scale (1 texel per device px): 2880×1800 texels in view from the origin.
  const fit = view({ matrix: [2, 0, 0, 2, 0, 0], ratio: 2, box: { width: 1440, height: 900 }, k: 0 });
  assert.deepEqual(tilesInView(level(0), fit), { col0: 0, col1: 6, row0: 0, row1: 4 });
  // Panned 3000 texels right and 5000 down (750 × 1250 units at 2 px per unit).
  const panned = view({ matrix: [2, 0, 0, 2, -1500, -2500], ratio: 2, box: { width: 1440, height: 900 }, k: 0 });
  assert.deepEqual(tilesInView(level(0), panned), { col0: 4, col1: 7, row0: 8, row1: 14 });
  // Level 1 at the same zoom holds half the texels in view: fewer tiles.
  const coarser = view({ matrix: [2, 0, 0, 2, -1500, -2500], ratio: 2, box: { width: 1440, height: 900 }, k: 1 });
  assert.deepEqual(tilesInView(level(1), coarser), { col0: 1, col1: 3, row0: 3, row1: 7 });
  // A view past the still's edge holds none of its own tiles, only the margin's clamp.
  const away = view({ matrix: [2, 0, 0, 2, 5000, 0], ratio: 2, box: { width: 1440, height: 900 }, k: 0 });
  const range = tilesInView(level(0), away);
  assert.ok(range.col0 > range.col1, `empty: ${JSON.stringify(range)}`);
  assert.deepEqual(allTiles(level(4)), { col0: 0, col1: 0, row0: 0, row1: 0 });
});

test("tilesByDistance: every tile of the range once, nearest the box's center first", () => {
  const v = view({ matrix: [2, 0, 0, 2, -1500, -2500], ratio: 2, box: { width: 1440, height: 900 }, k: 0 });
  const order = tilesByDistance({ col0: 4, col1: 7, row0: 8, row1: 13 }, v);
  assert.equal(order.length, 4 * 6);
  assert.equal(new Set(order.map((x) => `${String(x.col)}-${String(x.row)}`)).size, 24);
  // The center is at texel (3000 + 1440, 5000 + 900) = (4440, 5900): tile (8, 11) is outside the range; (7, 11) is nearest.
  assert.deepEqual(order[0], { col: 7, row: 11 });
  assert.deepEqual(order.at(-1), { col: 4, row: 8 });
});
