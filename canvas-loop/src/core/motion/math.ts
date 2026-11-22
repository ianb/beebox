// The numeric one-liners every sketch rewrites: clamp, lerp, remap,
// smoothstep, a modulo that is never negative, and the 0 → 1 → 0 arc.
import { type EaseName, ease } from "../ease.js";

/** `x` held to `lo..hi` (default 0..1). */
export function clamp(...args: [x: number, lo?: number, hi?: number]): number {
  const [x, lo, hi] = args;
  return Math.min(hi ?? 1, Math.max(lo ?? 0, x));
}

/** The point `u` of the way from `a` to `b`; `u` is not clamped. */
export function lerp(...args: [a: number, b: number, u: number]): number {
  const [a, b, u] = args;
  return a + (b - a) * u;
}

/** `x` mapped from the range `from` to the range `to`, clamped to it and eased: `remap(hour, [18, 21], [0, 1])`. */
export function remap(...args: [x: number, from: readonly [number, number], to: readonly [number, number], curve?: EaseName]): number {
  const [x, from, to, curve] = args;
  const span = from[1] - from[0];
  const u = span === 0 ? (x < from[0] ? 0 : 1) : clamp((x - from[0]) / span);
  return lerp(to[0], to[1], ease(curve ?? "linear", u));
}

/** Hermite smoothstep: 0 below `e0`, 1 above `e1`, a soft S between. */
export function smoothstep(...args: [e0: number, e1: number, x: number]): number {
  const [e0, e1, x] = args;
  const u = e1 === e0 ? (x < e0 ? 0 : 1) : clamp((x - e0) / (e1 - e0));
  return u * u * (3 - 2 * u);
}

/** `x` modulo `n`, never negative: `mod(-1, 5)` is 4. */
export function mod(x: number, n: number): number {
  return ((x % n) + n) % n;
}

/** An arc from 0 up to 1 and back to 0 as `u` goes 0..1: the lift of something thrown from one place to another. */
export function hump(u: number): number {
  return Math.sin(Math.PI * clamp(u));
}
