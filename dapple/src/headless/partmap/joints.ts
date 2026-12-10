// Where a part meets its parent: the part's pixels within JOINT_REACH of the
// parent's form a band along the shared edge. Its middle is the pivot, and its
// length is the limb's width there, which sizes the round tab a puppet draws at
// the joint so turning never opens a gap.
import type { Vec2 } from "../../core/paint.js";
import type { Grid } from "./pixels.js";

/** A part pixel this close (Manhattan distance) to its parent's pixels is on the joint. */
export const JOINT_REACH = 2;

export interface Joint {
  readonly pivot: Vec2;
  /** The band's length: twice the farthest joint pixel's distance from the pivot, in pixels. */
  readonly width: number;
}

const round = (n: number, places: number): number => Math.round(n * 10 ** places) / 10 ** places;

function touches(...args: [cls: Int16Array, input: { grid: Grid; x: number; y: number; parent: number }]): boolean {
  const [cls, { grid, x, y, parent }] = args;
  for (let dy = -JOINT_REACH; dy <= JOINT_REACH; dy++) {
    for (let dx = Math.abs(dy) - JOINT_REACH; dx <= JOINT_REACH - Math.abs(dy); dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < grid.w && ny < grid.h && cls[ny * grid.w + nx] === parent) return true;
    }
  }
  return false;
}

/** The joint between a part (its pixels) and its parent, or undefined when no pixel of the part is within reach. */
export function jointOf(...args: [cls: Int16Array, input: { grid: Grid; parent: number; pixels: readonly number[] }]): Joint | undefined {
  const [cls, { grid, parent, pixels }] = args;
  const band: Vec2[] = [];
  for (const i of pixels) {
    const x = i % grid.w, y = Math.floor(i / grid.w);
    if (touches(cls, { grid, x, y, parent })) band.push([x + 0.5, y + 0.5]);
  }
  if (band.length === 0) return undefined;
  const cx = band.reduce((s, [x]) => s + x, 0) / band.length;
  const cy = band.reduce((s, [, y]) => s + y, 0) / band.length;
  const reach = Math.max(...band.map(([x, y]) => Math.hypot(x - cx, y - cy)));
  // A pixel center stands half a pixel in from each end of the band.
  return { pivot: [round(cx, 1), round(cy, 1)], width: round(2 * reach + 1, 1) };
}
