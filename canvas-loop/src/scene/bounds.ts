// Conservative boxes around what a drawing can put on the canvas, for the
// off-canvas check (off-canvas.ts): a shape's outline (an arc by its swept
// part), a stroke's width, a brush's spread, the reach of effects, text's
// laid-out lines, and a picture version's whole body. A box may be larger
// than the ink, never smaller; `undefined` means "can reach anywhere" (a light,
// or a shadow caster in a lit room).
import type { Effects, Material } from "../core/tea.js";
import { arcSweep } from "./geometry/flatten.js";
import { brushGrowth } from "./brush-reach.js";
import { det, matrixOf, maxScale, mul } from "./mat.js";
import type { Geom, Mat, PictureVersion, PixelsVersion, SceneNode, ShapeStyle } from "./nodes.js";

export interface Box {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

const EMPTY: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };

export function boxOf(points: readonly (readonly [number, number])[]): Box {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of points) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return { x0, y0, x1, y1 };
}

const union = (a: Box, b: Box): Box => ({ x0: Math.min(a.x0, b.x0), y0: Math.min(a.y0, b.y0), x1: Math.max(a.x1, b.x1), y1: Math.max(a.y1, b.y1) });
const pad = (b: Box, d: number): Box => ({ x0: b.x0 - d, y0: b.y0 - d, x1: b.x1 + d, y1: b.y1 + d });

/**
 * `b` under `m`: the box around its four corners, each corner summed as `apply` sums it (so a corner that adds
 * opposite infinities is NaN, as before). Called per entry per frame (mesh-place.ts): it allocates only the result.
 */
export function transformed(m: Mat, b: Box): Box {
  if (b.x0 > b.x1) return b;
  const [a, c, e] = [m[0], m[2], m[4]];
  const [bb, d, f] = [m[1], m[3], m[5]];
  const x00 = a * b.x0 + c * b.y0 + e;
  const x10 = a * b.x1 + c * b.y0 + e;
  const x01 = a * b.x0 + c * b.y1 + e;
  const x11 = a * b.x1 + c * b.y1 + e;
  const y00 = bb * b.x0 + d * b.y0 + f;
  const y10 = bb * b.x1 + d * b.y0 + f;
  const y01 = bb * b.x0 + d * b.y1 + f;
  const y11 = bb * b.x1 + d * b.y1 + f;
  return { x0: Math.min(x00, x10, x01, x11), y0: Math.min(y00, y10, y01, y11), x1: Math.max(x00, x10, x01, x11), y1: Math.max(y00, y10, y01, y11) };
}

/** An arc's swept part (its fill closes the chord): the end points and every axis direction it passes. */
function arcBox(g: Extract<Geom, { kind: "arc" }>): Box {
  const { sweep } = arcSweep(g.start, g.end);
  // Past 2^30 radians the quarter-turn count loses precision (and past 2^53 `k++` stops changing it): the whole circle.
  if (!(Math.abs(g.start) <= 2 ** 30)) return { x0: g.x - g.r, y0: g.y - g.r, x1: g.x + g.r, y1: g.y + g.r };
  const at = (a: number): [number, number] => [g.x + g.r * Math.cos(a), g.y + g.r * Math.sin(a)];
  const pts = [at(g.start), at(g.start + sweep)];
  for (let k = Math.ceil(g.start / (Math.PI / 2)); k * (Math.PI / 2) <= g.start + sweep; k++) pts.push(at(k * (Math.PI / 2)));
  return boxOf(pts);
}

/** A box around the shape's outline in its own coordinates (a path's control points bound its curves). */
export function geomBox(g: Geom): Box {
  switch (g.kind) {
    case "rect":
      return boxOf([[g.x, g.y], [g.x + g.w, g.y + g.h]]);
    case "ellipse":
      return { x0: g.x - g.rx, y0: g.y - g.ry, x1: g.x + g.rx, y1: g.y + g.ry };
    case "arc":
      return arcBox(g);
    case "poly":
      return boxOf(g.points);
    case "path": {
      const pts: [number, number][] = [];
      for (const c of g.commands) for (let i = 1; i + 1 < c.length; i += 2) pts.push([Number(c[i]), Number(c[i + 1])]);
      return boxOf(pts);
    }
  }
}

/** How far effects can carry ink past what they apply to, in the coordinates they are called in. */
export function effectsReach(e: Effects | undefined): number {
  if (e === undefined) return 0;
  const shadow = e.shadow === undefined ? 0 : Math.abs(e.shadow.x ?? 0) + Math.abs(e.shadow.y ?? 0) + 3 * (e.shadow.blur ?? 0);
  const blur = typeof e.blur === "number" ? e.blur : Math.max(...(e.blur ?? [0]));
  return Math.max(3 * blur, 3 * (e.glow?.blur ?? 0), shadow, (e.wash?.bleed ?? 0) * Math.SQRT2);
}

/**
 * Whether a stroke along `g` turns a corner, where a miter join can reach past it. A stroked ellipse is flattened and
 * joined like a polygon: where its tip curves more tightly than a stroke weight (radius of curvature b² / a), the tip's
 * joins are sharp corners; a rounder ellipse's joins turn by little and reach about half a weight.
 */
function hasCorners(g: Geom, weight: number): boolean {
  // A circle's flattened joins all turn alike and by little, so even a small one's miters stay within a weight.
  if (g.kind === "ellipse") return g.rx !== g.ry && Math.min(g.rx, g.ry) ** 2 < weight * Math.max(g.rx, g.ry);
  return !(g.kind === "poly" && !g.closed && g.points.length <= 2);
}

/** How far a plain stroke reaches past the outline: up to a weight (a square cap), a miter at a corner up to `miterLimit / 2` weights. */
function plainReach(g: Geom, s: ShapeStyle): number {
  if (s.stroke === undefined || s.brush !== undefined) return 0;
  return s.join === "miter" && hasCorners(g, s.weight) ? Math.max(1, s.miterLimit / 2) * s.weight : s.weight;
}

/**
 * A shape's box under `m`: its outline padded by its plain stroke and its own
 * effects, transformed. A brushed mark is laid in brush space, after the
 * transform (scene/brush/expand.ts): its tip is `weight × √|det|` wide even
 * under a scale that squashes one axis, and its wobble is in those units. So
 * its reach (brush-reach.ts) at that width, its wobble and a 2 px edge pad
 * the transformed box.
 */
export function shapeBoxUnder(m: Mat, a: { geom: Geom; style: ShapeStyle }): Box {
  const { geom: g, style: s } = a;
  const box = transformed(m, pad(geomBox(g), plainReach(g, s) + effectsReach(s.effects)));
  if (s.brush === undefined) return box;
  return pad(box, (s.brush.gesture.wobble ?? 0) + brushGrowth(s.brush.brush, s.weight * Math.sqrt(Math.abs(det(m)))) + 2);
}

const casts = (m: Material | undefined): boolean => (m?.castsShadow ?? false) !== false;
const kept = new WeakMap<PictureVersion, Box | undefined>();

/** A version's box in its own coordinates: a sized picture's 0..width × 0..height, a self-sized one's from its drawing. */
export function versionRect(v: PictureVersion | PixelsVersion): Box {
  const x0 = v.kind === "picture" ? v.x : 0;
  const y0 = v.kind === "picture" ? v.y : 0;
  return { x0, y0, x1: x0 + v.width, y1: y0 + v.height };
}

/** Everything a version's body draws, in its own coordinates, or undefined when it holds a light or a shadow caster (placed in a lit room, it can reach anywhere). */
export function versionBox(v: PictureVersion | PixelsVersion): Box | undefined {
  if (v.kind === "pixels") return versionRect(v);
  if (kept.has(v)) return kept.get(v);
  const box = nodesBox(v.children, { m: [1, 0, 0, 1, 0, 0], ground: versionRect(v), own: false });
  kept.set(v, box);
  return box;
}

/**
 * Everything `nodes` can paint themselves, in their own coordinates, or null
 * when they paint nothing: a light adds nothing and a shadow caster counts by
 * its own ink (the shadows it casts fall where a lit room puts them). A
 * self-sizing picture's box (`v.picture` without a size). `background` has no
 * box here: the caller refuses it.
 */
export function inkBox(nodes: readonly SceneNode[]): Box | null {
  const box = nodesBox(nodes, { m: [1, 0, 0, 1, 0, 0], ground: EMPTY, own: true }) ?? EMPTY;
  return box.x0 > box.x1 || box.y0 > box.y1 ? null : box;
}

const reached = new WeakMap<PictureVersion, Map<string, Box>>();
/** Linear parts whose reach a version keeps (the ladder's steps and a few exact transforms). */
export const REACH_MEMO = 16;

/** Test hook: how many reach boxes `v` keeps. */
export const reachMemoSize = (v: PictureVersion): number => reached.get(v)?.size ?? 0;

/**
 * Everything a version's body draws or reads under linear part `lin` (its translation ignored), for a turned
 * picture's canonical layer (gpu/turns.ts): each nested picture's body under its composed transform (a brush keeps
 * its √|det| width there), a mask's artwork as well as its body (an effect or smudge in the artwork reads it), lights
 * and casters by their own ink. Each version is walked once per linear part. Empty: x0 > x1.
 */
export function versionReach(...[v, lin]: [PictureVersion, Mat]): Box {
  const m: Mat = [lin[0], lin[1], lin[2], lin[3], 0, 0];
  const key = m.join(",");
  const memo = reached.get(v) ?? new Map<string, Box>();
  reached.set(v, memo);
  const hit = memo.get(key);
  if (hit !== undefined) return hit;
  // A background fills the picture's box under the placement, whatever `at` it is under (lower.ts): in raster space here.
  const box = reachOf(v.children, { m, ground: transformed(m, versionRect(v)) });
  // Bounded: a picture animated through ever-new transforms keeps only its latest few boxes.
  if (memo.size >= REACH_MEMO) memo.delete(memo.keys().next().value ?? key);
  memo.set(key, box);
  return box;
}

/** `ground`: the box a background fills, already in raster space. */
function reachOf(...[nodes, a]: [readonly SceneNode[], { m: Mat; ground: Box }]): Box {
  let box = EMPTY;
  for (const n of nodes) box = union(box, nodeReach(n, a));
  return box;
}

function nodeReach(...[n, a]: [SceneNode, { m: Mat; ground: Box }]): Box {
  switch (n.kind) {
    case "group":
      return pad(reachOf(n.children, a), effectsReach(n.effects) * maxScale(a.m));
    case "at":
      return reachOf(n.children, { ...a, m: mul(a.m, n.matrix) });
    case "clip":
      return reachOf(n.children, a);
    case "mask":
      return union(reachOf(n.body, a), reachOf(n.mask, a));
    case "place": {
      // As the renderer lowers it: each placement's device translation snaps to whole device pixels (draft 2.6), so a
      // deep chain of fractional offsets does not drift the box off the ink.
      const u = mul(a.m, matrixOf({ translate: [n.x, n.y] }));
      const t: Mat = [u[0], u[1], u[2], u[3], Math.round(u[4]), Math.round(u[5])];
      if (n.picture.kind === "pixels") return transformed(t, versionRect(n.picture));
      const b = versionReach(n.picture, t);
      return { x0: b.x0 + t[4], y0: b.y0 + t[5], x1: b.x1 + t[4], y1: b.y1 + t[5] };
    }
    case "light":
      return EMPTY;
    case "background":
      return a.ground;
    case "shape":
    case "text":
    case "debug":
      return nodeBox(n, { m: a.m, ground: EMPTY, own: true }) ?? EMPTY;
  }
}

const owned = new WeakMap<PictureVersion, Box>();

/** A placed version's own ink, for `inkBox`: a background fills its box. Found once per version, so a version placed many times over, nested, is walked once. */
function ownBox(v: PictureVersion | PixelsVersion): Box {
  if (v.kind === "pixels") return versionRect(v);
  const hit = owned.get(v);
  if (hit !== undefined) return hit;
  const box = nodesBox(v.children, { m: [1, 0, 0, 1, 0, 0], ground: versionRect(v), own: true }) ?? EMPTY;
  owned.set(v, box);
  return box;
}

/** `ground`: the box a background fills; `own`: lights and shadow casters count by their own ink instead of reaching anywhere. */
function nodesBox(nodes: readonly SceneNode[], a: { m: Mat; ground: Box; own: boolean }): Box | undefined {
  let box = EMPTY;
  for (const n of nodes) {
    const b = nodeBox(n, a);
    if (b === undefined) return undefined;
    box = union(box, b);
  }
  return box;
}

function nodeBox(n: SceneNode, a: { m: Mat; ground: Box; own: boolean }): Box | undefined {
  const { m } = a;
  switch (n.kind) {
    case "shape":
      return casts(n.style.material) && !a.own ? undefined : shapeBoxUnder(m, n);
    case "text": {
      // Each line from its first pen position to two sizes past its last (a glyph is narrower), a line height either side.
      const halo = n.halo?.width ?? 0;
      const lines = n.lines.map((l): Box => pad({ x0: Math.min(...l.xs), y0: l.y - 1.5 * n.size, x1: Math.max(...l.xs) + 2 * n.size, y1: l.y + 1.5 * n.size }, halo));
      return transformed(m, lines.reduce(union, EMPTY));
    }
    case "background":
      return transformed(m, a.ground);
    case "at":
      return nodesBox(n.children, { ...a, m: mul(m, n.matrix) });
    case "group": {
      const inner = nodesBox(n.children, a);
      return inner === undefined ? undefined : pad(inner, effectsReach(n.effects) * maxScale(m));
    }
    case "clip":
      return nodesBox(n.children, a);
    case "mask":
      return nodesBox(n.body, a);
    case "place": {
      if (casts(n.material) && !a.own) return undefined;
      const inner = a.own ? ownBox(n.picture) : versionBox(n.picture);
      return inner === undefined ? undefined : transformed(mul(m, matrixOf({ translate: [n.x, n.y] })), inner);
    }
    case "light":
      return a.own ? EMPTY : undefined;
    case "debug":
      return EMPTY;
  }
}
