import { wobble, ring } from "@ianbicking/canvas-loop/geometry";
import { oklch } from "@ianbicking/canvas-loop/color";

export const outline = wobble(ring([30, 20], { r: 12, n: 12 }), { seed: 3 });
export const ink: string = oklch([0.4, 0.1, 260]);
