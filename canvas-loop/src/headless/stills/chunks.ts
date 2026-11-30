// The chunk grid a stills build renders (plan:canvas-loop-tiles, Track 2): the
// still's image, `width` × `height` units at `scale` texels each, cut into
// squares of `size` device pixels from the top left; the last row and column
// are cut short, so the chunks cover the image exactly once.
import { stillTexels } from "../../scene/stills/decl.js";

/** A build renders a still in squares this many device pixels across. */
export const STILL_CHUNK = 1024;

/** One chunk: its top-left and size in the image's pixels. */
export interface StillChunk {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The chunks covering a still's image, row by row; `size` defaults to `STILL_CHUNK`. */
export function chunksOf(still: { width: number; height: number; scale: number; size?: number }): StillChunk[] {
  const size = still.size ?? STILL_CHUNK;
  const image = stillTexels(still);
  const out: StillChunk[] = [];
  for (let y = 0; y < image.height; y += size) {
    for (let x = 0; x < image.width; x += size) out.push({ x, y, width: Math.min(size, image.width - x), height: Math.min(size, image.height - y) });
  }
  return out;
}
