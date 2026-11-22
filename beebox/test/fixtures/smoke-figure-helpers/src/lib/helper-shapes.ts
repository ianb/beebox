import { wobble, ring } from "@ianbicking/canvas-loop/geometry";
import { oklch } from "@ianbicking/canvas-loop/color";
import bar from "./bar.png";

export const outline = wobble(ring([30, 20], { r: 12, n: 12 }), { seed: 3 });
export const ink: string = oklch([0.4, 0.1, 260]);
/** Shared box code may import an image too; the box's tsc types it as bytes. */
export const barBytes: number = bar.length;
