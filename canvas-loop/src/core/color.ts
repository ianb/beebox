// Colours as OKLCH triples: pick them by lightness, chroma and hue, write them
// out as CSS `oklch()` (which canvas-loop draws), and mix them in OKLab, where
// a straight line keeps the hue from swinging through grey. The code is the
// `color-tea.ts` the canvas-loop pieces copied between folders, kept exactly,
// so a piece that switches to it draws the same pixels.
import { clamp } from "./motion/math.js";

/** A colour: `[lightness 0..1, chroma 0..~0.37, hue in degrees]`. Plain data, so it can live in a `Model`. */
export type Oklch = readonly [number, number, number];

/** The CSS colour for an OKLCH triple, with optional alpha (0..1): `oklch(0.620 0.170 25.0 / 0.500)`. */
export function oklch(...args: [c: Oklch, alpha?: number]): string {
  const [c, alpha] = args;
  const [L, C, h] = c;
  const a = (alpha ?? 1) >= 1 ? "" : ` / ${(alpha ?? 1).toFixed(3)}`;
  return `oklch(${L.toFixed(3)} ${C.toFixed(3)} ${h.toFixed(1)}${a})`;
}

/** The colour `u` of the way from `a` to `b`, along a straight line in OKLab. */
export function mix(...args: [a: Oklch, b: Oklch, u: number]): Oklch {
  const [a, b, u] = args;
  const ar = (a[2] * Math.PI) / 180;
  const br = (b[2] * Math.PI) / 180;
  const L = a[0] + (b[0] - a[0]) * u;
  const x = a[1] * Math.cos(ar) + (b[1] * Math.cos(br) - a[1] * Math.cos(ar)) * u;
  const y = a[1] * Math.sin(ar) + (b[1] * Math.sin(br) - a[1] * Math.sin(ar)) * u;
  return [L, Math.hypot(x, y), ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360];
}

/** `c` lighter or darker (`l`), more or less vivid (`c`), and turned round the hue wheel (`h`, degrees). */
export function shift(c: Oklch, d: { readonly l?: number; readonly c?: number; readonly h?: number }): Oklch {
  const h = (c[2] + (d.h ?? 0) + 360) % 360;
  return [clamp(c[0] + (d.l ?? 0)), Math.max(0, c[1] + (d.c ?? 0)), h < 0 ? h + 360 : h];
}
