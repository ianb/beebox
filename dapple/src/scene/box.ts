// Closed geometry bounds can be a point or a line. Pixel rectangles
// exclude their right and bottom edges, so zero width or height is empty.
export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export const EMPTY: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
export const isEmpty = (b: Box): boolean => b.x0 > b.x1 || b.y0 > b.y1;
export const union = (a: Box, b: Box): Box => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
export const inter = (a: Box, b: Box): Box => ({ x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });
export const pad = (b: Box, d: number): Box => ({ x0: b.x0 - d, y0: b.y0 - d, x1: b.x1 + d, y1: b.y1 + d });

export const EMPTY_PIXELS: Box = { x0: 0, y0: 0, x1: 0, y1: 0 };
export const noPixels = (b: Box): boolean => b.x1 <= b.x0 || b.y1 <= b.y0;
export const pixelUnion = (a: Box, b: Box): Box => noPixels(a) ? b : noPixels(b) ? a : union(a, b);
