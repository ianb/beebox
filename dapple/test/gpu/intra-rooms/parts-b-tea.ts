// Pieces shared by the Yellow Room, Solitude Cubes, Waiting Room, Static Garden,
// Ill-Fitting Lounge and Feedback Booth: molded chairs, placards, speech bubbles.
import type { Drawing, Vec2, DrawTools } from "@ianb/dapple";
import { at, blob, ellipsePts, mixHex, roundRectPts, stroke } from "./kit-tea.js";
import { m } from "./sizes-tea.js";

/** A molded 70s plastic chair seen from the side, on splayed tube legs. `seat` is the
 * seat height and `size` scales the shell (the Ill-Fitting Lounge shrinks both). */
export function moldedChair(d: DrawTools, x: number, depth: number, a: { color?: string; facing?: 1 | -1; seat?: number; size?: number; seed?: number; tilt?: number } = {}): Drawing {
  const out: Drawing[] = [];
  const c = a.color ?? "#e8783a", f = a.facing ?? 1, seed = a.seed ?? Math.round(x * 31);
  const s = a.size ?? 1, seatH = m(a.seat ?? 0.45);
  const [px, py] = at(x, 0, depth);
  const half = m(0.23) * s;
  // Legs: two visible tubes, splayed.
  for (const dx of [-1, 1]) out.push(stroke(d, [[px + dx * half * 0.7, py - seatH + 4], [px + dx * half * 1.05, py - 2]], { seed: seed + dx, strokeWidth: 3, color: "#a8a8b0", amp: 0.3 }));
  out.push(d.group({ translate: [px, py - seatH], rotate: (a.tilt ?? 0) * (180 / Math.PI) }, ((): Drawing => {
    const backH = m(0.42) * s;
    const shell: Vec2[] = [[f * half, 0], [f * half + f * 4, -m(0.05) * s], [-f * half * 0.7, -m(0.06) * s], [-f * half * 1.05, -backH], [-f * half * 1.35, -backH + 4], [-f * half * 1.1, -m(0.02)], [-f * half * 0.8, 6]];
    return blob(d, shell, { fill: c, light: mixHex(c, "#ffffff", 0.35), dark: mixHex(c, "#000000", 0.35), seed: seed + 3, line: 2.2, shadeSide: "bottom" });
  })()));
  out.push(blob(d, ellipsePts(px - half * 1.05, py - 2, 5, 2), { fill: "#2a2a2e", seed: seed + 5, line: 1 }));
  out.push(blob(d, ellipsePts(px + half * 1.05, py - 2, 5, 2), { fill: "#2a2a2e", seed: seed + 6, line: 1 }));
  return out;
}

/** A small signboard or label: a hand-inked rounded plate with lines of text. */
export function placard(d: DrawTools, cx: number, cy: number, lines: readonly string[], a: { w: number; size?: number; bg?: string; ink?: string; seed: number; rot?: number; line?: number }): Drawing {
  const size = a.size ?? 10, h = lines.length * size * 1.3 + 10;
  return d.group({ translate: [cx, cy], rotate: (a.rot ?? 0) * (180 / Math.PI) }, ((): Drawing => {
    const drawn: Drawing[] = [];
    drawn.push(blob(d, roundRectPts(-a.w / 2, -h / 2, a.w, h, 4), { fill: a.bg ?? "#e8dcc0", seed: a.seed, line: a.line ?? 1.6, amp: 0.5 }));
    for (const [i, s] of lines.entries()) drawn.push(d.text(s, { x: 0, y: -h / 2 + 5 + size * 0.65 + i * size * 1.3 }, { fontSize: size, fill: a.ink ?? "#3a2a20", align: "center", valign: "middle", fontWeight: "bold" }));
    return drawn;
  })());
}

/** A speech bubble, fading by `alpha`, its tail pointing down-left or down-right at (x, y). */
export function speech(d: DrawTools, x: number, y: number, text: string, alpha: number, a: { size?: number; side?: 1 | -1; bg?: string } = {}): Drawing {
  const out: Drawing[] = [];
  if (alpha <= 0.02) return out;
  const size = a.size ?? 10, side = a.side ?? 1;
  const w = d.textWidth(text, { fontSize: size, fontStyle: "italic" }) + 14, h = size + 10;
  const bx = x + side * 8 - (side < 0 ? w : 0), by = y - h - 10;
  const bg = a.bg ?? "248,244,232";
  out.push(d.roundRect(bx, by, w, h, 8, { fill: `rgba(${bg},${(alpha * 0.85).toFixed(3)})`, stroke: `rgba(36,28,23,${alpha.toFixed(3)})`, strokeWidth: 1.2 }));
  out.push(d.polygon([[x, y], [x + side * 10, by + h - 1], [x + side * 20, by + h - 1]], { fill: `rgba(${bg},${(alpha * 0.85).toFixed(3)})` }));
  out.push(d.text(text, { x: bx + w / 2, y: by + h / 2 }, { fontSize: size, fill: `rgba(36,28,23,${alpha.toFixed(3)})`, align: "center", valign: "middle", fontStyle: "italic" }));
  return out;
}

/** The 0..1 envelope of something that comes and goes every `period` frames,
 * showing for `on` of them, offset by `phase`. */
export function pulse(t: number, period: number, on: number, phase = 0): number {
  const u = (t + phase) % period;
  if (u > on) return 0;
  return Math.min(1, u / 8, (on - u) / 8);
}
