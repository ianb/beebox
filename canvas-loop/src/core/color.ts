// Colors as OKLCH triples: pick them by lightness, chroma and hue, write them
// out as CSS `oklch()` (which canvas-loop draws), and mix them in OKLab, where
// a straight line keeps the hue from swinging through gray. The code is the
// `color-tea.ts` the canvas-loop pieces copied between folders, kept exactly,
// so a piece that switches to it draws the same pixels.
import { clamp } from "./motion/math.js";

/** A color: `[lightness 0..1, chroma 0..~0.37, hue in degrees]`. Plain data, so it can live in a `Model`. */
export type Oklch = readonly [number, number, number];

/** The CSS color for an OKLCH triple, with optional alpha (0..1): `oklch(0.620 0.170 25.0 / 0.500)`. */
export function oklch(...args: [c: Oklch, alpha?: number]): string {
  const [c, alpha] = args;
  const [L, C, h] = c;
  const a = (alpha ?? 1) >= 1 ? "" : ` / ${(alpha ?? 1).toFixed(3)}`;
  return `oklch(${L.toFixed(3)} ${C.toFixed(3)} ${h.toFixed(1)}${a})`;
}

/** The color `u` of the way from `a` to `b`, along a straight line in OKLab. */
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

/**
 * The sRGB color of an OKLCH triple as `[r, g, b]`, each 0..1 (gamma-encoded,
 * clamped to the sRGB gamut). Shader code takes colors this way: `vec3f(r, g, b)`.
 */
export function toSrgb(c: Oklch): readonly [number, number, number] {
  const [L, C, hDeg] = c;
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const encode = (x: number): number => clamp(x <= 0.0031308 ? 12.92 * x : 1.055 * Math.max(0, x) ** (1 / 2.4) - 0.055);
  return [
    encode(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    encode(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    encode(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  ];
}
