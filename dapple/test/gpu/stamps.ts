// Stamp strokes for the GPU `dabs` entry (dapple-gpu-brushes.subplan.md,
// chunk 3): hue and light jitter on every tip and on colors where the HSL
// conversion has edge cases (gray, a hue near 0°/360°, near white and black),
// under a rotation and a non-uniform scale; dabs the stamp rule skips (alpha 0 at
// zero pressure, radii falling through 0.05); and the extremes of scatter,
// sizeJitter and wobble, for the mark's box.
import { GOLDEN } from "../brushes/golden-brushes.js";
import type { Drawing, DrawTools } from "../../src/core/tea.js";

export const STAMPS_SIZE = { width: 320, height: 240 };

export function drawJitter(d: DrawTools): Drawing {
  const out: Drawing[] = [];
  const colors = ["#c0392b", "#808080", "#ff0010", "#f2f0ff", "#0a0a14", "#2f6b3a"];
  for (const [i, stroke] of colors.entries()) {
    const y = 20 + i * 18;
    out.push(d.curve([[20, y], [70, y - 8], [130, y + 6]], false, { stroke, strokeWidth: 10, brush: { ...GOLDEN.chalk, hueJitter: 40, lightJitter: 0.25 } }));
    out.push(d.curve([[150, y], [200, y + 6], [240, y - 4]], false, { stroke, strokeWidth: 3, brush: { ...GOLDEN.pencil, hueJitter: 180, lightJitter: 1 } }));
  }
  out.push(d.group({ translate: [260, 60], rotate: 0.7 * (180 / Math.PI) }, d.circle(0, 0, 30, { stroke: "rgba(40, 90, 160, 0.6)", strokeWidth: 16, brush: { preset: "airbrush", hueJitter: 12, lightJitter: 0.1 } })));
  // Zero pressure at the ends: alpha 0 there. A pressure ramp from 0: radii from 0 up through 0.05.
  out.push(d.curve([[20, 200], [60, 190], [100, 205]], false, { stroke: "#333", strokeWidth: 6, brush: { ...GOLDEN.chalk, opacityByPressure: 1, hueJitter: 10 }, gesture: { pressure: [[0, 0], [0.3, 1], [0.7, 1], [1, 0]] } }));
  out.push(d.line(20, 225, 100, 225, { stroke: "#333", strokeWidth: 0.8, brush: { ...GOLDEN.pencil, sizeByPressure: 1, lightJitter: 0.1 }, gesture: { pressure: [[0, 0], [1, 1]] } }));
  out.push(d.group({ translate: [80, 160], scale: [1.8, 0.7] }, d.curve([[0, 0], [40, 30], [90, 0]], false, { stroke: "#6a7d4a", strokeWidth: 18, brush: { ...GOLDEN.wash, hueJitter: 25, lightJitter: 0.15 }, gesture: { wobble: 2 } })));
  return out;
}

export function drawExtremes(d: DrawTools): Drawing {
  const wide = { scatter: 10, sizeJitter: 1, sizeByPressure: 0 } as const;
  return [
    d.curve([[60, 60], [120, 40], [180, 70]], false, { stroke: "#000", strokeWidth: 8, brush: { preset: "chalk", ...wide }, gesture: { wobble: 12 } }),
    d.circle(160, 160, 20, { stroke: "#000", strokeWidth: 6, brush: { preset: "airbrush", ...wide }, gesture: { wobble: 20 } }),
    d.group({ translate: [250, 150], rotate: -0.4 * (180 / Math.PI), scale: 1.5 }, d.line(-20, 0, 20, 0, { stroke: "#000", strokeWidth: 4, brush: { preset: "pencil", ...wide }, gesture: { wobble: 8, pressure: "swell" } })),
  ];
}
