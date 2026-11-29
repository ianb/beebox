// Cache budgets sized to the view (plan:canvas-loop-memory, Track 8): the mesh
// cache and the kept picture rasters keep `SCREENS` views' worth of bytes, at
// 4 bytes a device pixel, between a floor (a small view still keeps a small
// figure whole) and each cache's fixed ceiling. What a cache keeps grows with
// how much of a large figure has been seen; this bounds it by what fits on
// screen. Each cache keeps the working set of the frame it last drew whatever
// the budget.
//
// Chosen 2026-11-28 on the neighbourhood map at 1512×945, pixel ratio 1.89
// (2858×1786 device px): its mesh working set is 57-85 MB a frame (12-18
// bytes a view pixel) and its tiles 35-37 MB, so 6 views (122 MB) keep a
// pan-and-zoom session's chunks and tiles and refuse only far-away ones.

/** Views' worth of bytes a cache keeps. */
const SCREENS = 6;
/** Bytes a view pixel counts for. */
const PIXEL_BYTES = 4;
/** The smallest budget, whatever the view. */
const FLOOR = 16 * 1024 * 1024;

/** A cache's budget in bytes for a view of `view` device px, at most `ceiling`. */
export function viewBudget(...[view, ceiling]: [{ readonly w: number; readonly h: number }, number]): number {
  return Math.min(ceiling, Math.max(FLOOR, SCREENS * view.w * view.h * PIXEL_BYTES));
}
