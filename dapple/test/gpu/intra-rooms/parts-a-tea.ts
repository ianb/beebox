// Pieces shared by Intake, the Foyer, the Activity Hub, the Joyous Cafe, the
// Tranquil Pool and the Archive Console: equipment cabinets, tape reels, little
// screens and their symbols, blinking lamps, lit signs, music notes.
import type { Drawing, Vec2, DrawTools } from "@ianb/dapple";
import { INK, at, blob, ellipsePts, glow, hash, mixHex, rivet, roundRectPts, stroke } from "./kit-tea.js";
import { m } from "./sizes-tea.js";

/** A hue (0..360) at saturation s and value l (0..1) as #rrggbb, for colors that
 * move with time and still work with `glow`. */
export function hueHex(h: number, s: number, l: number): string {
  const k = (n: number): number => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number): number => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return `#${[0, 8, 4].map((n) => Math.round(f(n) * 255).toString(16).padStart(2, "0")).join("")}`;
}

/** A box of equipment standing against the wall: molded casing, a chrome strip, a
 * vent at the foot. x is its center (m), w and h its size (m). Returns its screen rect and its drawing. */
export function cabinet(d: DrawTools, x: number, w: number, h: number, a: { depth?: number; color?: string; seed: number }): { x: number; y: number; w: number; h: number; drawing: Drawing } {
  const [px, py] = at(x, 0, a.depth ?? 0.3);
  const pw = m(w), ph = m(h), c = a.color ?? "#c8bca0";
  const drawing = [
    blob(d, [[px - pw / 2, py], [px + pw / 2, py], [px + pw / 2 + 2, py - ph + 10], [px + pw / 2 - 10, py - ph], [px - pw / 2 + 10, py - ph], [px - pw / 2 - 2, py - ph + 10]], { fill: c, light: mixHex(c, "#ffffff", 0.3), dark: mixHex(c, "#000000", 0.35), seed: a.seed, shadeSide: "right", line: 2.4 }),
    stroke(d, [[px - pw / 2 + 6, py - ph + 14], [px + pw / 2 - 6, py - ph + 14]], { seed: a.seed + 1, strokeWidth: 3, color: "#e8e8ec", amp: 0.3 }),
    blob(d, roundRectPts(px - pw / 2 + 8, py - 30, pw - 16, 20, 4), { fill: mixHex(c, "#000000", 0.45), seed: a.seed + 2, line: 1.4, amp: 0.3 }),
    [0, 1, 2].map((i) => d.line(px - pw / 2 + 14, py - 25 + i * 5, px + pw / 2 - 14, py - 25 + i * 5, { stroke: "#1a1614", strokeWidth: 1.4 })),
    rivet(d, px - pw / 2 + 7, py - ph + 22),
    rivet(d, px + pw / 2 - 7, py - ph + 22),
  ];
  return { x: px - pw / 2, y: py - ph, w: pw, h: ph, drawing };
}

/** A screen's bezel and dark glass, at a screen rect (px). */
export function screenFrame(d: DrawTools, x: number, y: number, w: number, h: number, seed: number, bezel = "#4a4038"): Drawing {
  return [
    blob(d, roundRectPts(x - 5, y - 5, w + 10, h + 10, 8), { fill: bezel, seed, line: 1.8, amp: 0.5 }),
    blob(d, roundRectPts(x, y, w, h, Math.min(w, h) * 0.2), { fill: "#0e1412", seed: seed + 1, line: 1.6, amp: 0.4 }),
  ];
}

/** A broken screen: a star of cracks and a strip of tape saying so. */
export function crackedScreen(d: DrawTools, x: number, y: number, w: number, h: number, seed: number, label = "OUT OF ORDER"): Drawing {
  const out: Drawing[] = [];
  const cx = x + w * (0.3 + hash(seed, 0, 1) * 0.4), cy = y + h * (0.3 + hash(seed, 1, 1) * 0.4);
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 + hash(seed, i, 2);
    const r = Math.min(w, h) * (0.35 + hash(seed, i, 3) * 0.4);
    out.push(stroke(d, [[cx, cy], [cx + Math.cos(ang) * r * 0.5 + 3, cy + Math.sin(ang) * r * 0.5], [cx + Math.cos(ang) * r, cy + Math.sin(ang) * r]], { seed: seed + i, strokeWidth: 1, color: "#8a9aa0", amp: 0.8 }));
  }
  out.push(d.group({ translate: [x + w / 2, y + h / 2], rotate: -0.18 * (180 / Math.PI) }, [
    d.rect(-w * 0.55, -7, w * 1.1, 14, { fill: "rgba(232,222,170,0.92)" }),
    d.text(label, { x: 0, y: 0 }, { fontSize: 8, fill: "#7a1a1a", align: "center", valign: "middle", fontWeight: "bold" }),
  ]));
  return out;
}

/** A tape reel, turned to angle `ang`. Cheap enough to draw every frame. */
export function reel(d: DrawTools, cx: number, cy: number, r: number, ang: number, fullness = 0.7): Drawing {
  const out: Drawing[] = [];
  out.push(d.circle(cx, cy, r, { fill: "#d8d8dc", stroke: INK, strokeWidth: 1.8 }));
  out.push(d.circle(cx, cy, r * (0.3 + fullness * 0.6), { fill: "#5a3a26" }));
  out.push(d.circle(cx, cy, r * 0.28, { fill: "#d8d8dc", stroke: INK, strokeWidth: 1.2 }));
  for (let i = 0; i < 3; i++) {
    const a = ang + (i / 3) * Math.PI * 2;
    out.push(d.circle(cx + Math.cos(a) * r * 0.16, cy + Math.sin(a) * r * 0.16, r * 0.07, { fill: INK }));
  }
  out.push(d.circle(cx, cy, r * 0.05, { fill: INK }));
  return out;
}

/** A row of indicator lamps blinking in a pattern of their own. */
export function lamps(d: DrawTools, x: number, y: number, n: number, t: number, a: { seed: number; gap?: number; colors?: readonly string[]; rate?: number }): Drawing {
  const out: Drawing[] = [];
  const colors = a.colors ?? ["#ff4a3a", "#f8c840", "#5ae07a"];
  const gap = a.gap ?? 9, rate = a.rate ?? 12;
  for (let i = 0; i < n; i++) {
    const on = hash(i, Math.floor((t + hash(i, 0, a.seed) * rate) / rate), a.seed) < 0.55;
    const c = colors[i % colors.length] ?? "#ff4a3a";
    out.push(d.circle(x + i * gap, y, 2.6, { fill: on ? c : mixHex(c, "#1a1414", 0.75) }));
    if (on) out.push(glow(d, x + i * gap, y, { rx: 9, color: c, alpha: 0.5 }));
  }
  return out;
}

/** An ECG-style trace scrolling across a screen rect. */
export function trace(d: DrawTools, x: number, y: number, w: number, h: number, t: number, color: string, beat = 46): Drawing {
  const pts: Vec2[] = [];
  const mid = y + h * 0.6;
  for (let i = 0; i <= 40; i++) {
    const u = i / 40, ph = ((u * w + t * 2) % beat) / beat;
    const k = ph < 0.08 ? -Math.sin((ph / 0.08) * Math.PI) * 0.9 : ph < 0.13 ? Math.sin(((ph - 0.08) / 0.05) * Math.PI) * 0.35 : ph > 0.3 && ph < 0.42 ? -Math.sin(((ph - 0.3) / 0.12) * Math.PI) * 0.18 : 0;
    pts.push([x + 3 + u * (w - 6), mid + k * h * 0.5]);
  }
  return [
    d.curve(pts, false, { stroke: color, strokeWidth: 1.6 }),
    glow(d, x + w / 2, mid, { rx: w * 0.6, ry: h * 0.6, color, alpha: 0.18 }),
  ];
}

/** A lit sign box (frame and face); its light is `signGlow`. */
export function signBox(d: DrawTools, cx: number, cy: number, w: number, h: number, text: string, a: { seed: number; face?: string; ink?: string; size?: number }): Drawing {
  const out: Drawing[] = [];
  out.push(blob(d, roundRectPts(cx - w / 2 - 6, cy - h / 2 - 6, w + 12, h + 12, 6), { fill: "#3a3836", light: "#6a6866", seed: a.seed, line: 2.2, amp: 0.6 }));
  out.push(blob(d, roundRectPts(cx - w / 2, cy - h / 2, w, h, 3), { fill: a.face ?? "#f0e8c8", seed: a.seed + 1, line: 1.4, amp: 0.4 }));
  out.push(d.text(text, { x: cx, y: cy + 1 }, { fontSize: a.size ?? 14, fill: a.ink ?? "#2a2018", align: "center", valign: "middle", fontWeight: "bold", fontFamily: "Helvetica, Arial, sans-serif" }));
  for (const dx of [-w / 2 + 10, w / 2 - 10]) out.push(stroke(d, [[cx + dx, cy - h / 2 - 6], [cx + dx, cy - h / 2 - 22]], { seed: a.seed + 2 + dx, strokeWidth: 1.6 }));
  return out;
}

/** Music notes rising from (x, y) and drifting, fading as they go. */
export function notes(d: DrawTools, x: number, y: number, t: number, a: { color: string; seed: number; n?: number; rise?: number }): Drawing {
  const out: Drawing[] = [];
  const n = a.n ?? 4, rise = a.rise ?? 110;
  for (let i = 0; i < n; i++) {
    const u = ((t * 0.012 + i / n + hash(i, 0, a.seed) * 0.2) % 1);
    const nx = x + Math.sin(u * 6 + i * 2) * 18 + (hash(i, 1, a.seed) - 0.5) * 30, ny = y - u * rise;
    const alpha = Math.sin(u * Math.PI);
    const c = `rgba(${[1, 3, 5].map((s) => Number.parseInt(a.color.slice(s, s + 2), 16)).join(",")},${alpha.toFixed(3)})`;
    out.push(d.ellipse(nx, ny, 4.5, 3.4, { fill: c }));
    out.push(d.line(nx + 4, ny, nx + 4, ny - 14, { stroke: c, strokeWidth: 1.6 }));
    if (i % 2 === 0) out.push(d.line(nx + 4, ny - 14, nx + 11, ny - 10, { stroke: c, strokeWidth: 2 }));
  }
  return out;
}

/** A thick cable lying slack between two points (px). */
export function cable(d: DrawTools, a: Vec2, b: Vec2, sag: number, seed: number, color = "#2a2a2e"): Drawing {
  const pts: Vec2[] = Array.from({ length: 9 }, (_, i): Vec2 => {
    const u = i / 8;
    return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u + Math.sin(u * Math.PI) * sag];
  });
  return stroke(d, pts, { seed, strokeWidth: 3.4, color, amp: 1.5 });
}

/** A dial with a needle at `u` (0..1). */
export function dial(d: DrawTools, cx: number, cy: number, r: number, u: number, seed: number): Drawing {
  const out: Drawing[] = [];
  out.push(blob(d, ellipsePts(cx, cy, r, r, 14), { fill: "#f0e8d0", seed, line: 1.4, amp: 0.3 }));
  const ang = Math.PI * (1.15 + u * 0.7);
  out.push(d.line(cx, cy + r * 0.3, cx + Math.cos(ang) * r * 0.85, cy + r * 0.3 + Math.sin(ang) * r * 0.85, { stroke: "#a01a1a", strokeWidth: 1.4 }));
  return out;
}
