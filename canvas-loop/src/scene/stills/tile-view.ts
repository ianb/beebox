// Which tiles of a built still the under layer shows for a frame
// (plan:canvas-loop-tiles-phase2.subplan, Track 2): the level nearest the frame's
// zoom in log2, and the tiles of a level that the canvas's box covers, plus
// one tile of margin. DOM-free, so tests run it in Node.
import type { Mat } from "../nodes.js";
import { TILE } from "./decl.js";
import type { StillLevel } from "./decl.js";
import type { UnderImageTransform } from "./under-frame.js";

/**
 * The level to show for a frame whose `matrix` maps still units to logical
 * pixels at `ratio` device pixels each: `d` device pixels per unit, and the
 * level whose `scale / 2^k` is nearest `d` in log2, between 0 and `coarsest`.
 */
export function levelFor(a: { matrix: Mat; ratio: number; scale: number; coarsest: number }): number {
  const d = Math.abs(a.matrix[0]) * a.ratio;
  const k = Math.round(Math.log2(a.scale / d));
  // A zero scale shows nothing: the coarsest level costs least.
  if (!Number.isFinite(k)) return a.coarsest;
  return Math.max(0, Math.min(a.coarsest, k));
}

/** A range of a level's tiles, inclusive; empty when `col0 > col1` or `row0 > row1`. */
export interface TileRange {
  readonly col0: number;
  readonly col1: number;
  readonly row0: number;
  readonly row1: number;
}

/** Every tile of a level. */
export const allTiles = (level: StillLevel): TileRange => ({ col0: 0, col1: level.cols - 1, row0: 0, row1: level.rows - 1 });

/**
 * The tiles of `level` that the box (CSS pixels, from 0, 0) covers when the
 * level's texels are placed by `t`, plus one tile on each side, clamped to
 * the level.
 */
export function tilesInView(level: StillLevel, a: { t: UnderImageTransform; box: { width: number; height: number } }): TileRange {
  const [tx, ty] = a.t.translate;
  const [sx, sy] = a.t.scale;
  const x0 = (0 - tx) / sx;
  const x1 = (a.box.width - tx) / sx;
  const y0 = (0 - ty) / sy;
  const y1 = (a.box.height - ty) / sy;
  return {
    col0: Math.max(0, Math.floor(x0 / TILE) - 1),
    col1: Math.min(level.cols - 1, Math.floor(x1 / TILE) + 1),
    row0: Math.max(0, Math.floor(y0 / TILE) - 1),
    row1: Math.min(level.rows - 1, Math.floor(y1 / TILE) + 1),
  };
}

/** The tiles of a range, nearest the box's center first (center to center, in the level's texels). */
export function tilesByDistance(range: TileRange, a: { t: UnderImageTransform; box: { width: number; height: number } }): { col: number; row: number }[] {
  const cx = (a.box.width / 2 - a.t.translate[0]) / a.t.scale[0];
  const cy = (a.box.height / 2 - a.t.translate[1]) / a.t.scale[1];
  const out: { col: number; row: number; d: number }[] = [];
  for (let row = range.row0; row <= range.row1; row++) {
    for (let col = range.col0; col <= range.col1; col++) out.push({ col, row, d: Math.hypot((col + 0.5) * TILE - cx, (row + 0.5) * TILE - cy) });
  }
  return out.toSorted((p, q) => p.d - q.d).map(({ col, row }) => ({ col, row }));
}
