// The chunk grid a stills build renders (plan:canvas-loop-tiles-phase2.subplan, Track 1):
// one level's raster cut into squares of `size` device pixels from the top
// left, `size` a whole number of tiles. A chunk reads one texel further right
// and down where another chunk follows, so each tile it holds carries its
// overlap texel; the last row and column are cut short.
import { TILE } from "../../scene/stills/decl.js";
import type { StillLevel } from "../../scene/stills/decl.js";

/** A build renders a level in squares this many device pixels across (two tiles). */
export const STILL_CHUNK = 1024;

/** One chunk: its top-left and size in the level's texels, overlap included. */
export interface StillChunk {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A chunk size that is not a whole number of tiles. */
export class ChunkSizeError extends Error {
  name = "ChunkSizeError";
  constructor(options: { size: number }) {
    super(`canvas-loop: a stills chunk is a whole number of ${String(TILE)}-texel tiles, got ${String(options.size)}`);
  }
}

/** The chunks covering a level's raster, row by row; `size` defaults to `STILL_CHUNK`. */
export function chunksOf(level: { width: number; height: number }, size?: number): StillChunk[] {
  const step = size ?? STILL_CHUNK;
  if (!Number.isInteger(step / TILE) || step <= 0) throw new ChunkSizeError({ size: step });
  const out: StillChunk[] = [];
  for (let y = 0; y < level.height; y += step) {
    for (let x = 0; x < level.width; x += step) {
      const width = Math.min(step, level.width - x) + (x + step < level.width ? 1 : 0);
      const height = Math.min(step, level.height - y) + (y + step < level.height ? 1 : 0);
      out.push({ x, y, width, height });
    }
  }
  return out;
}

/** The tiles whose origin lies in a chunk's stride (`size`, default `STILL_CHUNK`): the chunk holds each whole, overlap included, and each tile is in one chunk. */
export function tilesIn(level: StillLevel, a: { chunk: StillChunk; size?: number }): { col: number; row: number }[] {
  const step = a.size ?? STILL_CHUNK;
  const { chunk } = a;
  const out: { col: number; row: number }[] = [];
  for (let row = chunk.y / TILE; row < level.rows && row * TILE < chunk.y + step; row++) {
    for (let col = chunk.x / TILE; col < level.cols && col * TILE < chunk.x + step; col++) out.push({ col, row });
  }
  return out;
}
