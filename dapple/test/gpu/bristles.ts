// Bristle strokes for the GPU `bristles` entry (dapple-gpu-brushes.subplan.md,
// chunk 7): a plain stroke, a closed loop, sharp corners (miters), a dry stroke
// whose bristles skip, one bristle and 64, no spread and full spread, wobble,
// a rotation and a non-uniform scale, a one-sample dot (alone and beside a
// longer contour), and hue and light jitter on colors where the HSL conversion
// has edge cases (gray, a hue near 0°/360°, near white and black).
import { GOLDEN } from "../brushes/golden-brushes.js";
import type { Drawing, DrawTools } from "../../src/core/tea.js";

export const BRISTLES_SIZE = { width: 360, height: 300 };

export function drawBristles(d: DrawTools): Drawing {
  return [
    d.curve([[20, 30], [80, 12], [140, 40], [200, 22]], false, { stroke: "#1d2a44", strokeWidth: 14, brush: GOLDEN.bristle }),
    d.circle(270, 45, 28, { stroke: "#b0563a", strokeWidth: 10, brush: GOLDEN.bristle }),
    d.path([["M", 20, 80], ["L", 60, 110], ["L", 100, 78], ["L", 104, 120], ["L", 150, 84]], { stroke: "#2f6b3a", strokeWidth: 12, brush: GOLDEN.bristle, gesture: { pressure: "even" } }),
    d.line(170, 100, 340, 100, { stroke: "#333", strokeWidth: 16, brush: { ...GOLDEN.bristle, load: 0.15 }, gesture: { pressure: "even" } }),
    d.line(20, 140, 160, 150, { stroke: "#3b5d8a", strokeWidth: 8, brush: { ...GOLDEN.bristle, bristles: 1, spread: 0 } }),
    d.line(180, 140, 340, 150, { stroke: "#3b5d8a", strokeWidth: 20, brush: { ...GOLDEN.bristle, bristles: 64, spread: 1 }, gesture: { wobble: 2 } }),
    d.group({ translate: [90, 200], rotate: 0.5 * (180 / Math.PI), scale: [1.6, 0.6] }, d.curve([[-50, 0], [0, 20], [50, -10]], false, { stroke: "#6a3b7a", strokeWidth: 14, brush: GOLDEN.bristle, gesture: { wobble: 1 } })),
    d.line(200, 190, 200, 190, { stroke: "#000", strokeWidth: 10, brush: GOLDEN.bristle }),
    d.path([["M", 230, 190], ["L", 230, 190], ["M", 250, 180], ["L", 330, 200]], { stroke: "#000", strokeWidth: 10, brush: GOLDEN.bristle }),
  ];
}

export function drawBristleJitter(d: DrawTools): Drawing {
  const out: Drawing[] = [];
  const colors = ["#c0392b", "#808080", "#ff0010", "#f2f0ff", "#0a0a14", "#2f6b3a"];
  for (const [i, stroke] of colors.entries()) {
    const y = 20 + i * 40;
    out.push(d.curve([[20, y], [90, y - 10], [170, y + 8]], false, { stroke, strokeWidth: 14, brush: { ...GOLDEN.bristle, hueJitter: 40, lightJitter: 0.25 } }));
    out.push(d.curve([[190, y], [260, y + 8], [340, y - 6]], false, { stroke, strokeWidth: 10, brush: { ...GOLDEN.bristle, hueJitter: 180, lightJitter: 1 } }));
  }
  out.push(d.line(30, 270, 30, 270, { stroke: "#c0392b", strokeWidth: 12, brush: { ...GOLDEN.bristle, hueJitter: 90, lightJitter: 0.4 } }));
  return out;
}
