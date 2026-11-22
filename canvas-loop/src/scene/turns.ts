// The canonical raster transform of a turned or scaled picture placement
// (plan:canvas-loop-picture-turns). A top-level placement
// whose device linear part `L` is not already canonical draws the picture
// once at `C = s·I`, where `s` is the smallest step of a fixed ladder (four
// per octave, from the pixel ratio) at or above `L`'s larger singular value,
// and composites that layer through the residual `L·C⁻¹`, whose singular
// values lie in [½, 1]: the layer is sampled at 1:1 or smaller, never
// enlarged. `C` depends on the placement alone, so a kept layer's bytes do not
// depend on history. A placement whose singular values are more than 2:1
// apart has no such step and keeps its exact transform.
import { det, maxScale } from "./mat.js";
import type { Mat } from "./nodes.js";

/** Ladder steps per doubling of scale: each step is 2^(1/4) ≈ 1.19 times the last. */
const STEPS = 4;
/** Relative tolerance on the comparisons with a step and with the minification limit. */
const TOL = 1e-6;

/**
 * How a placement under device linear part `m` draws: `exact` (no rotation, a scale on the ladder: the placement's
 * own transform, today's pixels), `canonical` (ladder step `step`, scale `scale` = ratio · 2^(step/4)), or `uneven`
 * (too anisotropic for any step, or singular: its exact transform).
 */
export type Turn = { readonly kind: "exact" } | { readonly kind: "canonical"; readonly scale: number; readonly step: number } | { readonly kind: "uneven" };

/** The ladder's step `k` at pixel ratio `ratio`: the represented value every comparison uses. */
export const stepScale = (...[k, ratio]: [number, number]): number => ratio * 2 ** (k / STEPS);

/** The turn of a placement with device linear part `m` (its translation ignored) at pixel ratio `ratio`. */
export function turnOf(...[m, ratio]: [Mat, number]): Turn {
  const most = maxScale(m);
  const least = most === 0 ? 0 : Math.abs(det(m)) / most;
  if (!(least > 0) || !Number.isFinite(most)) return { kind: "uneven" };
  const need = most * (1 - TOL);
  let step = Math.ceil(STEPS * Math.log2(need / ratio));
  while (stepScale(step - 1, ratio) >= need) step--;
  while (stepScale(step, ratio) < need) step++;
  const scale = stepScale(step, ratio);
  if (m[1] === 0 && m[2] === 0 && m[0] === scale && m[3] === scale) return { kind: "exact" };
  if (scale > 2 * least * (1 + TOL)) return { kind: "uneven" };
  // `+ 0`: a step rounded up from just below zero is −0; keys and comparisons want 0.
  return { kind: "canonical", scale, step: step + 0 };
}
