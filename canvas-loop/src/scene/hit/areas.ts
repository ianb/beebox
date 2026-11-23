// A leaf's hit area for the hit walk (walk.ts): the per-point tests, each as
// parts with a canvas box that holds every point the part can take, so a
// probe of many points (probe.ts) visits only the points near each part
// and a click tests its one point as before. Hit areas follow what the
// renderer draws (lower.ts): a fill by nonzero winding, a plain stroke by the
// renderer's own stroke rings, a brushed stroke by a band of weight / 2
// without wobble, text and a pixels placement by their boxes, a background by
// the box where its placement (or the root) set it. With a pad, each grows by
// that many canvas pixels.
import type { Vec2 } from "../../core/paint.js";
import type { Box } from "../bounds.js";
import { boxOf, transformed } from "../bounds.js";
import { polylines } from "../geometry/flatten.js";
import type { Poly } from "../geometry/flatten.js";
import { dashPolys } from "../geometry/dash.js";
import { dotRings, strokeRings } from "../geometry/stroke.js";
import { apply, maxScale } from "../mat.js";
import type { Geom, Mat, ShapeNode, ShapeStyle } from "../nodes.js";
import type { Hit, Probe } from "./probe.js";
import { Rows, winding } from "./winding.js";
/** A point under test: in the current coordinates, the transform to canvas (for flattening), and the canvas pixels a hit area grows by (`hitPad`; 0 on the first pass, which takes no padding). */
interface Here {
  readonly p: Vec2;
  readonly matrix: Mat;
  readonly pad: number;
}

function inBox(b: { x: number; y: number; w: number; h: number }, p: Vec2): boolean {
  return p[0] >= Math.min(b.x, b.x + b.w) && p[0] <= Math.max(b.x, b.x + b.w) && p[1] >= Math.min(b.y, b.y + b.h) && p[1] <= Math.max(b.y, b.y + b.h);
}

/** Whether `g`'s fill covers the point: rectangles and ellipses exactly, the rest flattened for the scale on screen, by nonzero winding. */
function filled(g: Geom, h: Here & { readonly rows?: () => Rows }): boolean {
  if (g.kind === "rect") return inBox(g, h.p);
  if (g.kind === "ellipse") {
    if (g.rx === 0 || g.ry === 0) return false;
    const dx = (h.p[0] - g.x) / g.rx;
    const dy = (h.p[1] - g.y) / g.ry;
    return dx * dx + dy * dy <= 1;
  }
  // `rows`: the same flattening, kept for a leaf or clip visit and bucketed by y, for a grid's many points.
  if (h.rows !== undefined) return h.rows().wind(h.p) !== 0;
  const polys = polylines(g, maxScale(h.matrix));
  return polys.reduce((w, poly) => w + winding(poly.pts, h.p), 0) !== 0;
}

/** The points a clip (each shape filled, their union) holds, tested in `s`; each shape is flattened once for the visit. */
export function clipTest(shapes: readonly Geom[], s: Scope): (c: Vec2) => boolean {
  const rows = shapes.map((g) => {
    let kept: Rows | undefined;
    return (): Rows => (kept ??= new Rows(polylines(g, maxScale(s.matrix))));
  });
  let tested = 0;
  return (c) => {
    tested++;
    return shapes.some((g, k) => filled(g, { ...hereOf(s, c), ...(tested <= INDEX_AFTER || rows[k] === undefined ? {} : { rows: rows[k] }) }));
  };
}

/** Whether the point is within `r` of an outline (its closing segment too when closed). */
function near(poly: Poly, a: { p: Vec2; r: number }): boolean {
  const pts = poly.pts;
  const n = pts.length / 2;
  const segs = poly.closed ? n : n - 1;
  const [px, py] = a.p;
  for (let i = 0; i < Math.max(segs, 1); i++) {
    const x0 = pts[2 * i] ?? 0;
    const y0 = pts[2 * i + 1] ?? 0;
    const x1 = pts[(2 * i + 2) % pts.length] ?? x0;
    const y1 = pts[(2 * i + 3) % pts.length] ?? y0;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const len2 = dx * dx + dy * dy;
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / len2));
    if (Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy)) <= a.r) return true;
  }
  return false;
}

/** Points whose box holds a shape's outline: an arc's whole circle, a path's control points (which hold its curves). */
function outlinePoints(g: Geom): readonly Vec2[] {
  switch (g.kind) {
    case "rect":
      return [[g.x, g.y], [g.x + g.w, g.y + g.h]];
    case "ellipse":
      return [[g.x - g.rx, g.y - g.ry], [g.x + g.rx, g.y + g.ry]];
    case "arc":
      return [[g.x - g.r, g.y - g.r], [g.x + g.r, g.y + g.r]];
    case "poly":
      return g.points;
    case "path":
      return g.commands.flatMap((c) => {
        const pts: Vec2[] = [];
        for (let i = 1; i + 1 < c.length; i += 2) pts.push([Number(c[i]), Number(c[i + 1])]);
        return pts;
      });
  }
}

/** A plain stroke's rings, dashes split off first: the same steps as the renderer's (gpu/shape-geometry.ts). */
function plainStrokeRings(polys: readonly Poly[], at: { style: ShapeStyle; scale: number }): number[][] {
  const dash = at.style.dash;
  return polys.flatMap((p) => {
    if (dash === undefined) return strokeRings(p, at);
    const { pieces, dots } = dashPolys(p, { dash, offset: at.style.dashOffset });
    return [...pieces.flatMap((q) => strokeRings(q, at)), ...dots.flatMap((d) => dotRings(d, at))];
  });
}

/** Whether the point is within `h.pad` canvas pixels of the closed outline `ring` (local coordinates), measured on the canvas. */
function nearOnCanvas(ring: readonly number[], h: Here): boolean {
  const pts: number[] = [];
  for (let i = 0; i + 1 < ring.length; i += 2) pts.push(...apply(h.matrix, [ring[i] ?? 0, ring[i + 1] ?? 0]));
  return near({ pts, closed: true }, { p: apply(h.matrix, h.p), r: h.pad });
}

/**
 * Where the walk is: the transform to canvas, a canvas point in these coordinates, where a background here fills
 * (the box where its placement or the root set it, in that scope's coordinates), the names around, outermost
 * first, and the pad.
 */
export interface Scope {
  /** The open points the walk answers here (narrowed by the clips around). */
  readonly probe: Probe;
  readonly matrix: Mat;
  readonly local: (c: Vec2) => Vec2;
  readonly ground: { readonly rect: { x: number; y: number; w: number; h: number }; readonly matrix: Mat; readonly local: (c: Vec2) => Vec2 };
  readonly names: readonly string[];
  readonly pad: number;
  readonly padded: boolean;
  /** The transforms here are too ill-conditioned for a part's canvas box to hold every point its test takes: a grid tests every open point. */
  readonly imprecise: boolean;
}

const hereOf = (s: Scope, c: Vec2): Here => ({ p: s.local(c), matrix: s.matrix, pad: s.pad });
const grown = (b: Box, d: number): Box => ({ x0: b.x0 - d, y0: b.y0 - d, x1: b.x1 + d, y1: b.y1 + d });
const rectBox = (r: { x: number; y: number; w: number; h: number }): Box => boxOf([[r.x, r.y], [r.x + r.w, r.y + r.h]]);

/** One piece of a leaf's hit area: a canvas box holding every point it can take, and its test at a canvas point. Classes, so a click's walk makes no closures per leaf. */
interface Part {
  box(): Box;
  test(c: Vec2): boolean;
}

function hitOf(names: readonly string[]): Hit | undefined {
  return names.length === 0 ? undefined : { target: names.at(-1), targets: names.toReversed() };
}

export const MISS: Hit = { target: undefined, targets: [] };

/** Claim for the names around (`s.names`) the open points each part takes, in order; `gate` (a shape's cheap box test) runs first. */
export function claimParts(parts: readonly Part[], a: { s: Scope; gate?: Part }): void {
  const { probe } = a.s;
  let hit: Hit | undefined;
  for (const part of parts) {
    for (const i of probe.near(a.s.imprecise ? EVERYWHERE : part)) {
      const c = probe.at(i);
      if ((a.gate === undefined || a.gate.test(c)) && part.test(c)) probe.claim(i, (hit ??= hitOf(a.s.names) ?? MISS));
    }
  }
}

/** Whether an open point near `part.box()` passes `part.test`. */
function someNear(part: Part, s: Scope): boolean {
  for (const i of s.probe.near(s.imprecise ? EVERYWHERE : part)) if (part.test(s.probe.at(i))) return true;
  return false;
}

const EVERYWHERE = { box: (): Box => ({ x0: -Infinity, y0: -Infinity, x1: Infinity, y1: Infinity }) };

/** A shape's cheap first test: the box around its outline and stroke reach , in local units. */
class Gate implements Part {
  readonly #s: Scope;
  readonly #geom: Geom;
  readonly #reach: number;
  #outline: Box | undefined;

  /** `pad` and `band` (a brushed stroke's half width) in local units: the box is grown by the farthest a stroke reaches (a plain miter at its limit reaches `miterLimit / 2` weights, a brushed stroke up to 5) and by `pad`. */
  constructor(n: ShapeNode, a: { s: Scope; pad: number; band: number }) {
    const st = n.style;
    const stroke = st.brush === undefined ? Math.max(1, st.miterLimit / 2) * st.weight : Math.max(5 * st.weight, a.band);
    [this.#s, this.#geom, this.#reach] = [a.s, n.geom, a.pad + (st.stroke === undefined ? 0 : stroke)];
  }

  /** The outline's own box, found once per leaf visit. */
  get #own(): Box {
    return (this.#outline ??= boxOf(outlinePoints(this.#geom)));
  }

  box(): Box {
    return transformed(this.#s.matrix, grown(this.#own, this.#reach));
  }

  test(c: Vec2): boolean {
    const [px, py] = this.#s.local(c);
    const [o, reach] = [this.#own, this.#reach];
    return o.x1 >= px - reach && o.x0 <= px + reach && o.y1 >= py - reach && o.y0 <= py + reach;
  }
}

/** A fill (any paint, `"transparent"` too), grown with the pad by its outline, each subpath taken closed; it lies in the gate's box. */
class Fill implements Part {
  readonly #geom: Geom;
  readonly #s: Scope;
  readonly #gate: Gate;
  readonly #flat: () => Poly[];
  #rows: Rows | undefined;
  /** Points tested: a click's few use plain winding; a grid's many build the row index. */
  #tested = 0;

  constructor(geom: Geom, a: { s: Scope; gate: Gate; flat: () => Poly[] }) {
    [this.#geom, this.#s, this.#gate, this.#flat] = [geom, a.s, a.gate, a.flat];
  }

  #index(): Rows {
    return (this.#rows ??= new Rows(this.#flat()));
  }

  box(): Box {
    return this.#gate.box();
  }

  test(c: Vec2): boolean {
    const h = hereOf(this.#s, c);
    this.#tested++;
    return filled(this.#geom, this.#tested > INDEX_AFTER ? { ...h, rows: () => this.#index() } : h) || (h.pad > 0 && this.#flat().some((poly) => nearOnCanvas(poly.pts, h)));
  }
}

/** Points a fill or clip tests before it indexes its edges by row. */
const INDEX_AFTER = 64;

/** One ring a plain stroke draws, grown with the pad. */
class Ring implements Part {
  readonly #r: readonly number[];
  readonly #s: Scope;

  constructor(r: readonly number[], s: Scope) {
    [this.#r, this.#s] = [r, s];
  }

  box(): Box {
    const r = this.#r;
    return grown(transformed(this.#s.matrix, boxOf(Array.from({ length: r.length >> 1 }, (_, i): Vec2 => [r[2 * i] ?? 0, r[2 * i + 1] ?? 0]))), this.#s.pad);
  }

  test(c: Vec2): boolean {
    const h = hereOf(this.#s, c);
    return winding(this.#r, h.p) !== 0 || (h.pad > 0 && nearOnCanvas(this.#r, h));
  }
}

/** One canvas segment of a brushed stroke's band, `r` canvas px each side (the pad included). */
class Segment implements Part {
  readonly #seg: Poly;
  readonly #s: Scope;
  readonly #r: number;

  constructor(seg: Poly, a: { s: Scope; r: number }) {
    [this.#seg, this.#s, this.#r] = [seg, a.s, a.r];
  }

  box(): Box {
    const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = this.#seg.pts;
    return grown(boxOf([[x0, y0], [x1, y1]]), this.#r);
  }

  test(c: Vec2): boolean {
    return near(this.#seg, { p: apply(this.#s.matrix, this.#s.local(c)), r: this.#r });
  }
}

/** A brushed stroke's band as one part per segment, measured on the canvas: the renderer keeps the tip round and scales its width by √|det| (RENDERER.md, "Coordinate spaces"). */
function bandParts(polys: readonly Poly[], a: { s: Scope; weight: number }): Part[] {
  const { s } = a;
  const [ma, mb, mc, md] = s.matrix;
  const r = (a.weight / 2) * Math.sqrt(Math.abs(ma * md - mb * mc)) + s.pad;
  return polys.flatMap((poly) => {
    const pts: number[] = [];
    for (let i = 0; i + 1 < poly.pts.length; i += 2) pts.push(...apply(s.matrix, [poly.pts[i] ?? 0, poly.pts[i + 1] ?? 0]));
    const n = pts.length / 2;
    const segs = poly.closed ? n : n - 1;
    return Array.from({ length: Math.max(segs, 1) }, (_, i): Part => {
      const x0 = pts[2 * i] ?? 0;
      const y0 = pts[2 * i + 1] ?? 0;
      return new Segment({ pts: [x0, y0, pts[(2 * i + 2) % pts.length] ?? x0, pts[(2 * i + 3) % pts.length] ?? y0], closed: false }, { s, r });
    });
  });
}

/** A canvas length in local units (`k` local units a canvas pixel); 0 stays 0 whatever `k`. */
function scaled(canvas: number, k: number): number {
  return canvas === 0 ? 0 : canvas * k;
}

/**
 * A shape's hit area: its fill and its stroke. An erasing shape has none. With `pad`, each grows by that many canvas
 * pixels: a fill by its outline, a plain stroke by the rings it draws (so a dash gap wider than twice the pad stays a
 * gap), a brushed stroke by its band. The stroke's parts are built only while a point near it is open.
 */
export function shapeLeaf(n: ShapeNode, s: Scope): void {
  const st = n.style;
  if (st.erase) return;
  const [ma, mb, mc, md] = s.matrix;
  const most = maxScale(s.matrix);
  // Canvas lengths to local ones along the transform's shortest axis: a brushed band is measured on the canvas.
  const det = Math.abs(ma * md - mb * mc);
  const toLocal = most / det;
  const pad = scaled(s.pad, toLocal);
  const band = st.brush === undefined ? 0 : scaled((st.weight / 2) * Math.sqrt(det), toLocal);
  const gate = new Gate(n, { s, pad, band });
  // Nothing is built for a shape no open point is near (a click's usual case).
  if (!someNear(gate, s)) return;
  let polys: Poly[] | undefined;
  const flat = (): Poly[] => (polys ??= polylines(n.geom, most));
  if (st.fill !== undefined) claimParts([new Fill(n.geom, { s, gate, flat })], { s, gate });
  if (st.stroke === undefined || st.weight <= 0 || !someNear(gate, s)) return;
  const parts = st.brush === undefined ? plainStrokeRings(flat(), { style: st, scale: most }).map((r) => new Ring(r, s)) : bandParts(flat(), { s, weight: st.weight });
  claimParts(parts, { s, gate });
}

/** A box (text, a pixels placement), or with `pad` within that many canvas pixels of it. */
export class BoxPart implements Part {
  readonly #b: { x: number; y: number; w: number; h: number };
  readonly #s: Scope;

  constructor(b: { x: number; y: number; w: number; h: number }, s: Scope) {
    [this.#b, this.#s] = [b, s];
  }

  box(): Box {
    return grown(transformed(this.#s.matrix, rectBox(this.#b)), this.#s.pad);
  }

  test(c: Vec2): boolean {
    const [b, h] = [this.#b, hereOf(this.#s, c)];
    return inBox(b, h.p) || (h.pad > 0 && nearOnCanvas([b.x, b.y, b.x + b.w, b.y, b.x + b.w, b.y + b.h, b.x, b.y + b.h], h));
  }
}

/** A background's ground: the box where its placement (or the root) set it, in that scope's coordinates. */
export class GroundPart implements Part {
  readonly #g: Scope["ground"];

  constructor(g: Scope["ground"]) {
    this.#g = g;
  }

  box(): Box {
    return transformed(this.#g.matrix, rectBox(this.#g.rect));
  }

  test(c: Vec2): boolean {
    return inBox(this.#g.rect, this.#g.local(c));
  }
}
