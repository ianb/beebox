// The hit walk (plan:canvas-loop-layout-text-hits.subplan, Track B): which
// named drawing of a recorded scene is under a point. Pure: the answer is a
// function of the scene and the point. The walk goes topmost first (children
// last to first), carries the point into each node's own coordinates, and
// stops at the first hit area that has a named node on its path. Unnamed
// drawings are not candidates, so a label over a named pan does not block it.
// Hit areas follow what the renderer draws (lower.ts): a fill by nonzero
// winding, a plain stroke by the renderer's own stroke rings, a brushed stroke
// by a band of weight / 2 without wobble, text by its box, a background by the canvas or the picture body's box, a
// pixels placement by its box. A point that hits nothing named is walked
// again with each drawing's `hitPad` growing its hit areas. Clips cut;
// mask artwork, effects, opacity and erasing drawings take no part. No box
// kept on a container contains every hit area, so containers are always
// entered; a shape is first tested against a box around its own outline and
// stroke, so a point far from it costs no flattening (chunk B2's timing check).
import type { Vec2 } from "../core/paint.js";
import { versionRect } from "./bounds.js";
import { polylines } from "./geometry/flatten.js";
import type { Poly } from "./geometry/flatten.js";
import { dashPolys } from "./geometry/dash.js";
import { dotRings, strokeRings } from "./geometry/stroke.js";
import { IDENTITY, apply, invert, maxScale, mul } from "./mat.js";
import type { Geom, Mat, PictureVersion, PlaceNode, Scene, SceneNode, ShapeNode, ShapeStyle } from "./nodes.js";

/** What is under a point: the innermost name and the named path, innermost first (`target === targets[0]`). */
export interface Hit {
  readonly target: string | undefined;
  readonly targets: readonly string[];
}

/**
 * Where the walk is: the point in the current coordinates, the transform to canvas (for flattening), whether a
 * background here covers the point, the names around, outermost first, and the canvas pixels a hit area grows by
 * (`hitPad`; 0 on the first pass, which takes no padding).
 */
interface Here {
  readonly p: Vec2;
  readonly matrix: Mat;
  readonly ground: boolean;
  readonly names: readonly string[];
  readonly pad: number;
}

/** Winding number of closed ring `r` (flat `[x0, y0, x1, y1, …]`) about `p`. */
function winding(r: readonly number[], p: Vec2): number {
  const [px, py] = p;
  let w = 0;
  const n = r.length;
  for (let i = 0; i < n; i += 2) {
    const x0 = r[i] ?? 0;
    const y0 = r[i + 1] ?? 0;
    const x1 = r[(i + 2) % n] ?? 0;
    const y1 = r[(i + 3) % n] ?? 0;
    const side = (x1 - x0) * (py - y0) - (px - x0) * (y1 - y0);
    if (y0 <= py) {
      if (y1 > py && side > 0) w++;
    } else if (y1 <= py && side < 0) w--;
  }
  return w;
}

function inBox(b: { x: number; y: number; w: number; h: number }, p: Vec2): boolean {
  return p[0] >= Math.min(b.x, b.x + b.w) && p[0] <= Math.max(b.x, b.x + b.w) && p[1] >= Math.min(b.y, b.y + b.h) && p[1] <= Math.max(b.y, b.y + b.h);
}

/** Whether `g`'s fill covers the point: rectangles and ellipses exactly, the rest flattened for the scale on screen, by nonzero winding. */
function filled(g: Geom, h: Here): boolean {
  if (g.kind === "rect") return inBox(g, h.p);
  if (g.kind === "ellipse") {
    if (g.rx === 0 || g.ry === 0) return false;
    const dx = (h.p[0] - g.x) / g.rx;
    const dy = (h.p[1] - g.y) / g.ry;
    return dx * dx + dy * dy <= 1;
  }
  const polys = polylines(g, maxScale(h.matrix));
  return polys.reduce((w, poly) => w + winding(poly.pts, h.p), 0) !== 0;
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

/** Whether the point is in the box around the outline, grown by the farthest a stroke reaches (a plain miter at its limit reaches `miterLimit / 2` weights, a brushed stroke up to 5) and by `pad`, in local units. */
function nearOutline(n: ShapeNode, at: { p: Vec2; pad: number; band: number }): boolean {
  const s = n.style;
  const stroke = s.brush === undefined ? Math.max(1, s.miterLimit / 2) * s.weight : Math.max(5 * s.weight, at.band);
  const reach = at.pad + (s.stroke === undefined ? 0 : stroke);
  const p = at.p;
  const pts = outlinePoints(n.geom);
  const [px, py] = p;
  return pts.some(([x]) => x >= px - reach) && pts.some(([x]) => x <= px + reach) && pts.some(([, y]) => y >= py - reach) && pts.some(([, y]) => y <= py + reach);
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

/**
 * A brushed stroke's band, measured on the canvas: the renderer keeps the tip
 * round and scales its width by √|det| (RENDERER.md, "Coordinate spaces"),
 * so under a non-uniform scale the band is not `weight / 2` in local units.
 */
function brushedHit(polys: readonly Poly[], a: { h: Here; weight: number }): boolean {
  const [ma, mb, mc, md] = a.h.matrix;
  const r = (a.weight / 2) * Math.sqrt(Math.abs(ma * md - mb * mc)) + a.h.pad;
  const p = apply(a.h.matrix, a.h.p);
  return polys.some((poly) => {
    const pts: number[] = [];
    for (let i = 0; i + 1 < poly.pts.length; i += 2) pts.push(...apply(a.h.matrix, [poly.pts[i] ?? 0, poly.pts[i + 1] ?? 0]));
    return near({ pts, closed: poly.closed }, { p, r });
  });
}

/** Whether the point is within `h.pad` canvas pixels of the closed outline `ring` (local coordinates), measured on the canvas. */
function nearOnCanvas(ring: readonly number[], h: Here): boolean {
  const pts: number[] = [];
  for (let i = 0; i + 1 < ring.length; i += 2) pts.push(...apply(h.matrix, [ring[i] ?? 0, ring[i + 1] ?? 0]));
  return near({ pts, closed: true }, { p: apply(h.matrix, h.p), r: h.pad });
}

/**
 * A shape's hit area: its fill (any paint, `"transparent"` too) and its stroke. An erasing shape has none. With
 * `h.pad`, each grows by that many canvas pixels: a fill by its outline (each subpath taken closed), a plain stroke
 * by the rings it draws (so a dash gap wider than twice the pad stays a gap), a brushed stroke by its band.
 */
function shapeHit(n: ShapeNode, h: Here): boolean {
  const s = n.style;
  if (s.erase) return false;
  const [ma, mb, mc, md] = h.matrix;
  const most = maxScale(h.matrix);
  // Canvas lengths to local ones along the transform's shortest axis: a brushed band is measured on the canvas.
  const det = Math.abs(ma * md - mb * mc);
  const toLocal = most / det;
  const local = (canvas: number): number => (canvas === 0 ? 0 : canvas * toLocal);
  if (!nearOutline(n, { p: h.p, pad: local(h.pad), band: s.brush === undefined ? 0 : local((s.weight / 2) * Math.sqrt(det)) })) return false;
  const polys = (): Poly[] => polylines(n.geom, most);
  if (s.fill !== undefined && (filled(n.geom, h) || (h.pad > 0 && polys().some((poly) => nearOnCanvas(poly.pts, h))))) return true;
  if (s.stroke === undefined || s.weight <= 0) return false;
  if (s.brush !== undefined) return brushedHit(polys(), { h, weight: s.weight });
  return plainStrokeRings(polys(), { style: s, scale: most }).some((r) => winding(r, h.p) !== 0 || (h.pad > 0 && nearOnCanvas(r, h)));
}

/** Whether the point is in a box (text, a pixels placement), or with `h.pad` within that many canvas pixels of it. */
function boxHit(b: { x: number; y: number; w: number; h: number }, h: Here): boolean {
  if (inBox(b, h.p)) return true;
  return h.pad > 0 && nearOnCanvas([b.x, b.y, b.x + b.w, b.y, b.x + b.w, b.y + b.h, b.x, b.y + b.h], h);
}

const MISS: Hit = { target: undefined, targets: [] };

/** Whether a node or a picture body holds a name anywhere, kept per object: picture versions and their nodes live across frames. */
const holds = new WeakMap<SceneNode | PictureVersion, boolean>();

export function nameOf(n: SceneNode): string | undefined {
  return n.kind === "shape" || n.kind === "text" || n.kind === "at" || n.kind === "group" || n.kind === "place" ? n.name : undefined;
}

const padOf = (n: SceneNode): number => (n.kind === "shape" || n.kind === "text" || n.kind === "at" || n.kind === "group" || n.kind === "place" ? n.hitPad : 0);

/** Whether a node or a picture body holds a `hitPad` anywhere, kept per object as `holds` is. */
const pads = new WeakMap<SceneNode | PictureVersion, boolean>();

function holdsPad(n: SceneNode | PictureVersion): boolean {
  const known = pads.get(n);
  if (known !== undefined) return known;
  let found = n.kind !== "picture" && padOf(n) > 0;
  if (!found) {
    if (n.kind === "picture" || n.kind === "at" || n.kind === "group" || n.kind === "clip") found = n.children.some(holdsPad);
    else if (n.kind === "mask") found = n.body.some(holdsPad);
    else if (n.kind === "place" && n.picture.kind === "picture") found = holdsPad(n.picture);
  }
  pads.set(n, found);
  return found;
}

export function holdsName(n: SceneNode): boolean {
  const known = holds.get(n);
  if (known !== undefined) return known;
  let found = nameOf(n) !== undefined;
  if (!found) {
    if (n.kind === "at" || n.kind === "group" || n.kind === "clip") found = n.children.some(holdsName);
    else if (n.kind === "mask") found = n.body.some(holdsName);
    else if (n.kind === "place" && n.picture.kind === "picture") found = bodyHoldsName(n.picture);
  }
  holds.set(n, found);
  return found;
}

function bodyHoldsName(v: PictureVersion): boolean {
  const known = holds.get(v);
  if (known !== undefined) return known;
  const found = v.children.some(holdsName);
  holds.set(v, found);
  return found;
}

/** `h` moved into a scope with transform `m`, or undefined when `m` cannot be inverted (it draws nothing). */
function under<H extends Here>(h: H, m: Mat): H | undefined {
  const inv = invert(m);
  if (inv === undefined) return undefined;
  return { ...h, p: apply(inv, h.p), matrix: mul(h.matrix, m) };
}

function hitOf(names: readonly string[]): Hit | undefined {
  return names.length === 0 ? undefined : { target: names.at(-1), targets: names.toReversed() };
}

function walk(nodes: readonly SceneNode[], h: Here & { readonly padded: boolean }): Hit | undefined {
  for (let i = nodes.length - 1; i >= 0; i--) {
    const n = nodes[i];
    const hit = n === undefined ? undefined : node(n, h);
    if (hit !== undefined) return hit;
  }
  return undefined;
}

/** R7: the picture's body under the placement's translation, its background on the picture's box; a pixels image by its box. */
function place(n: PlaceNode, h: Here & { readonly padded: boolean }): Hit | undefined {
  if (n.erase) return undefined;
  const inner = under(h, [1, 0, 0, 1, n.x, n.y]);
  if (inner === undefined) return undefined;
  const v = n.picture;
  const r = versionRect(v);
  const ground = inBox({ x: r.x0, y: r.y0, w: v.width, h: v.height }, inner.p);
  if (v.kind === "pixels") return boxHit({ x: r.x0, y: r.y0, w: v.width, h: v.height }, inner) ? hitOf(h.names) : undefined;
  return walk(v.children, { ...inner, ground });
}

/** A subtree with no name in it or around it holds no candidate; on the padded pass, neither does one with no pad in it or around it. */
const noCandidate = (n: SceneNode, outer: Here & { readonly padded: boolean }): boolean => (outer.names.length === 0 && !holdsName(n)) || (outer.padded && outer.pad === 0 && !holdsPad(n));

function node(n: SceneNode, outer: Here & { readonly padded: boolean }): Hit | undefined {
  if (noCandidate(n, outer)) return undefined;
  const name = nameOf(n);
  const pad = outer.padded ? Math.max(outer.pad, padOf(n)) : 0;
  const h = { ...outer, names: name === undefined ? outer.names : [...outer.names, name], pad };
  switch (n.kind) {
    case "shape":
      return shapeHit(n, h) ? hitOf(h.names) : undefined;
    case "text":
      return !n.erase && boxHit(n.box, h) ? hitOf(h.names) : undefined;
    case "background":
      return h.ground ? hitOf(h.names) : undefined;
    case "at": {
      const inner = under(h, n.matrix);
      return inner === undefined ? undefined : walk(n.children, inner);
    }
    case "group":
      if (n.clip !== undefined && !n.clip.some((g) => filled(g, h))) return undefined;
      return walk(n.children, h);
    case "clip":
      return n.shapes.some((g) => filled(g, h)) ? walk(n.children, h) : undefined;
    case "mask":
      return walk(n.body, h);
    case "place":
      return place(n, h);
    case "light":
    case "debug":
      return undefined;
  }
}

/**
 * The named drawing under `point` (canvas coordinates) in `scene`: topmost first, innermost name first. A point that
 * hits nothing named is tried again with each drawing's `hitPad`, so padding only catches near misses: every point
 * that hits a drawing hits it whatever the pads around.
 */
export function hitTest(scene: Scene, point: Vec2): Hit {
  const ground = inBox({ x: 0, y: 0, w: scene.width, h: scene.height }, point);
  const start = { p: point, matrix: IDENTITY, ground, names: [], pad: 0 };
  return walk(scene.children, { ...start, padded: false }) ?? walk(scene.children, { ...start, padded: true }) ?? MISS;
}
