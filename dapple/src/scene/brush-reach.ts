// How far a brushed stroke's marks reach past its centerline, in the units of
// its width: the GPU's mark boxes (gpu/marks.ts) and the scene's conservative
// boxes (bounds.ts) both use it, so a symbol that sizes itself from its
// drawing holds every mark the GPU lays.
import { NIB, nibOf } from "../core/brush/presets.js";
import type { BristleBrush, Brush } from "../core/brush/types.js";

/** How far a bristle wanders sideways, as a fraction of the brush's half-width (the `bristles` entry, shader-bristle.ts). */
const BRISTLE_DRIFT = 0.12;

/**
 * The bristles a stroke of `width` (brush space) draws with: `bristles`, or for a
 * paint body (`medium`) one per 2 units of width, 3 to `bristles`, so detail
 * scales with the mark and no strip is thinner than about a pixel.
 */
export function paintBristles(brush: BristleBrush, width: number): number {
  const n = Math.max(1, Math.round(brush.bristles));
  return brush.medium === undefined ? n : Math.min(n, Math.max(3, Math.round(width / 2)));
}

/**
 * How far past the centerline a bristle mark can reach: the outermost
 * bristle's offset (with spread and drift) plus half its thickest line. A
 * paint body (shader-bristle.ts) spreads by 0.25 of a spacing, drifts up to
 * 0.145 of the half width, swells 12% at its start and draws strips up to
 * 2.16 spacings thick.
 */
export function bristleReach(width: number, brush: BristleBrush): number {
  const n = paintBristles(brush, width);
  if (brush.medium !== undefined) return ((1 + 0.5 / n + 0.145) * 1.12 * width) / 2 + (width / n) * 1.1;
  // A dry hair drifts by up to 1.77 / n half-widths. Its nominal
  // center is at most 1 - 1 / n, with another spread / n of jitter.
  if (nibOf(brush) === NIB.bristle) return (1 + (0.77 + brush.spread + 2.09) / n) * width / 2;
  const offset = 1 + (brush.spread * 2) / n + BRISTLE_DRIFT;
  const thickest = (width / n) * 2.2 * (1 + brush.spread / 2);
  return (offset * width) / 2 + thickest / 2;
}

/**
 * How far past its centerline (wobble not included) a stroke of `width` with
 * `brush` can lay paint: for a stamp the largest dab, `width / 2 × (1 +
 * sizeJitter / 2)`, plus the largest scatter, `scatter × width / 2`; for ink
 * the largest capsule radius, `width / 2`; for bristle the outermost bristle
 * and the other half of its thickness again for a strip's miter; for a smear
 * one pick-up patch, `width`.
 */
export function brushGrowth(brush: Brush, width: number): number {
  switch (brush.kind) {
    case "ink":
      return width / 2;
    case "stamp":
      return (width / 2) * (1 + brush.sizeJitter / 2) + (brush.scatter * width) / 2;
    case "bristle":
      return bristleReach(width, brush) + (width / paintBristles(brush, width)) * 1.1 * (1 + brush.spread / 2);
    case "smear":
      return width;
  }
}
