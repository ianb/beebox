// A text line as glyph quads: each glyph's cell, rasterized at the line's
// device scale, mapped onto the device by the call's transform. Under a
// translation, uniform scale and rotation the pen snaps to a quarter pixel and
// the cell, rasterized at the rotation (to `TURN_STEP`), lands on whole device
// pixels, so the glyph is copied unresampled; under skew or a mirror it is
// resampled bilinearly.
import { fontPrefix } from "../core/text/measure.js";
import type { Mat, TextLine, TextNode, TextRunSpan } from "../scene/nodes.js";
import type { GlyphCache } from "./glyphs.js";
import { TURN_STEP } from "./glyphs.js";
import type { GlyphQuad, R } from "./jobs.js";
import { inter, isEmpty } from "./jobs.js";

function quarter(v: number): { whole: number; frac: number } {
  const q = Math.round((v - Math.floor(v)) * 4) / 4;
  return q >= 1 ? { whole: Math.floor(v) + 1, frac: 0 } : { whole: Math.floor(v), frac: q };
}

/** The quads for one line of `n`, its fill or its halo, under device transform `matrix`. */
export function lineQuads(n: TextNode, a: { line: TextLine; halo: boolean; matrix: Mat; glyphs: GlyphCache; visible: R }): GlyphQuad[] {
  const m = a.matrix;
  const s = Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2]));
  if (!(s > 0) || !Number.isFinite(s)) return [];
  const tol = 1e-9 * s;
  // A uniform scale and rotation (no skew, no mirror): its glyphs are rasterized turned and copied, as level text is.
  const aligned = Math.abs(m[0] - m[3]) <= tol && Math.abs(m[1] + m[2]) <= tol && m[0] * m[3] - m[1] * m[2] > 0;
  const turn = aligned ? Math.round(Math.atan2(m[1], m[0]) / TURN_STEP) * TURN_STEP : 0;
  // A runs text takes each glyph's size, style and baseline move from its run.
  const runOf = (i: number): TextRunSpan | undefined => n.runs?.find((r) => i >= r.from && i < r.to);
  const fontOf = (run: TextRunSpan | undefined): string => `${fontPrefix(run ?? n)} ${Math.round((run ?? n).fontSize * s * 64) / 64}px ${n.fontFamily}`;
  const halo = a.halo && n.halo !== undefined ? n.halo.width * s : 0;
  // Device → texels of the cell, relative to the pen: s · M⁻¹ (linear).
  const k = s / (m[0] * m[3] - m[1] * m[2]);
  // Device → texels: the identity for an aligned cell (the cell is already turned), else s · M⁻¹.
  const inv = aligned ? ([1, 0, 0, 1] as const) : ([m[3] * k, -m[1] * k, -m[2] * k, m[0] * k] as const);
  const lin = aligned ? ([s, 0, 0, s] as const) : ([m[0], m[1], m[2], m[3]] as const);
  const out: GlyphQuad[] = [];
  for (const [i, ch] of a.line.glyphs.entries()) {
    const run = runOf(i);
    const x = a.line.xs[i] ?? 0;
    const y = a.line.y + (run?.dy ?? 0);
    let px = m[0] * x + m[2] * y + m[4];
    let py = m[1] * x + m[3] * y + m[5];
    let fx = 0;
    let fy = 0;
    if (aligned) {
      const qx = quarter(px);
      const qy = quarter(py);
      fx = qx.frac;
      fy = qy.frac;
      px = qx.whole + fx;
      py = qy.whole + fy;
    }
    const cell = a.glyphs.cell({ font: fontOf(run), ch, baseline: n.baseline, halo, fx, fy, turn });
    if (cell === undefined) continue;
    const t: [number, number] = [cell.ax - (inv[0] * px + inv[2] * py), cell.ay - (inv[1] * px + inv[3] * py)];
    // The cell's corners back on the device: pen + (M/s)·(texel − anchor).
    const corners = ([[0, 0], [cell.w, 0], [0, cell.h], [cell.w, cell.h]] as const).map(([u, v]) => {
      const du = u - cell.ax;
      const dv = v - cell.ay;
      return [px + (lin[0] * du + lin[2] * dv) / s, py + (lin[1] * du + lin[3] * dv) / s] as const;
    });
    const xs = corners.map((c) => c[0]);
    const ys = corners.map((c) => c[1]);
    const box = inter({ x0: Math.floor(Math.min(...xs)), y0: Math.floor(Math.min(...ys)), x1: Math.ceil(Math.max(...xs)), y1: Math.ceil(Math.max(...ys)) }, a.visible);
    if (!isEmpty(box)) out.push({ box, a: inv, t, cell });
  }
  return out;
}
