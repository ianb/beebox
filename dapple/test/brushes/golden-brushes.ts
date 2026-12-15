// Explicit inputs for the frozen CPU expansion and Skia pixel comparisons.
// Those fixtures describe the generic brush algorithms at these settings.
import type { Brush } from "../../src/core/brush/types.js";

export const GOLDEN = {
  marker: { kind: "ink", opacity: 0.7, grain: 0.1, thinning: 0.15, blend: "multiply" },
  pencil: { kind: "stamp", opacity: 0.95, grain: 0.75, tip: "hard", spacing: 0.3, flow: 0.35, sizeByPressure: 0.5, opacityByPressure: 0.7, scatter: 0.15, sizeJitter: 0.3 },
  chalk: { kind: "stamp", opacity: 1, grain: 0.8, tip: "hard", spacing: 0.15, flow: 0.6, sizeByPressure: 0.3, opacityByPressure: 0.5, scatter: 0.25, sizeJitter: 0.4 },
  wash: { kind: "stamp", opacity: 0.8, grain: 0.25, tip: "soft", spacing: 0.08, flow: 0.3, sizeByPressure: 0.25, opacityByPressure: 0.4, scatter: 0.05, sizeJitter: 0.15 },
  bristle: { kind: "bristle", opacity: 1, grain: 0.35, bristles: 14, flow: 0.75, load: 1, spread: 0.9 },
} as const satisfies Record<string, Brush>;
