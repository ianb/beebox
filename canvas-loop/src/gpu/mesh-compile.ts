// Spike (GPU-resident geometry): a picture version's flat shapes as triangle
// meshes in the picture's own coordinates, made once per version and drawn
// every frame under the placement's transform (mesh-pass.ts). Fills are
// triangulated (one simple ring: a fan when convex, else ear clipping); plain
// strokes are the renderer's own stroke rings (stroke.ts), each a convex
// piece, so a fan each. Every fill and every stroke has its own id: drawn with
// a depth value that falls with the id, a shape never blends over itself where
// its pieces overlap, and a later shape always lands over an earlier one.
// What a mesh cannot hold (text, a fill of several rings) stays a list of
// nodes, lowered every frame on the ordinary path at its place in paint
// order; anything else (brushes, effects, blends, groups that isolate,
// placements, masks) leaves the whole picture on the tile path.
import type { ColorParser } from "../scene/colors.js";
import { dashPolys } from "../scene/geometry/dash.js";
import { polylines } from "../scene/geometry/flatten.js";
import { dotRings, strokeRings } from "../scene/geometry/stroke.js";
import type { Box } from "../scene/bounds.js";
import { versionRect } from "../scene/bounds.js";
import { IDENTITY, mul } from "../scene/mat.js";
import type { Geom, Mat, PictureVersion, SceneNode, ShapeNode } from "../scene/nodes.js";
import { isSimpleRing } from "./rings.js";

/**
 * Device pixels per picture unit the outlines are flattened for, whatever the zoom: one mesh per version, so a frame
 * never depends on which zoom came first. At a device scale of 8 (zoom 4 at pixel ratio 2) the chord error is the
 * renderer's 0.05 px; it grows in proportion past that.
 */
export const MESH_SCALE = 8;

/** Bytes per vertex: x, y (f32), premultiplied colour (unorm8×4), shape id (u32). */
export const VERTEX_BYTES = 16;

export interface MeshRun {
  /** Interleaved vertices (`VERTEX_BYTES` each). */
  readonly vertices: ArrayBuffer;
  readonly indices: Uint32Array;
  /** Fills and strokes in the run: ids 0 … shapes − 1. */
  readonly shapes: number;
  /** Around every vertex, in picture coordinates. */
  readonly box: Box;
  /** An axis-aligned clip in picture coordinates, or undefined. */
  readonly clip: Box | undefined;
}

export type Segment = { readonly k: "mesh"; readonly run: MeshRun } | { readonly k: "nodes"; readonly nodes: readonly SceneNode[] };

export interface Compiled {
  readonly segments: readonly Segment[];
  /** Shapes in meshes, and nodes left to the ordinary path. */
  readonly meshed: number;
  readonly left: number;
}

class Builder {
  readonly #f: number[] = [];
  readonly #idx: number[] = [];
  #shapes = 0;
  #box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };

  get empty(): boolean {
    return this.#shapes === 0;
  }

  /** One shape (a fill or a stroke): its triangles over `rings` (already in picture coordinates), in `color`. */
  shape(tris: readonly { pts: readonly number[]; idx: readonly number[] }[], color: number): void {
    const id = this.#shapes++;
    for (const t of tris) {
      const base = this.#f.length / 4;
      for (let i = 0; i + 1 < t.pts.length; i += 2) {
        const x = t.pts[i] ?? 0;
        const y = t.pts[i + 1] ?? 0;
        this.#f.push(x, y, color, id);
        if (x < this.#box.x0) this.#box.x0 = x;
        if (y < this.#box.y0) this.#box.y0 = y;
        if (x > this.#box.x1) this.#box.x1 = x;
        if (y > this.#box.y1) this.#box.y1 = y;
      }
      for (const i of t.idx) this.#idx.push(base + i);
    }
  }

  run(clip: Box | undefined): MeshRun {
    const n = this.#f.length / 4;
    const vertices = new ArrayBuffer(n * VERTEX_BYTES);
    const fv = new Float32Array(vertices);
    const uv = new Uint32Array(vertices);
    for (let i = 0; i < n; i++) {
      fv[i * 4] = this.#f[i * 4] ?? 0;
      fv[i * 4 + 1] = this.#f[i * 4 + 1] ?? 0;
      uv[i * 4 + 2] = this.#f[i * 4 + 2] ?? 0;
      uv[i * 4 + 3] = this.#f[i * 4 + 3] ?? 0;
    }
    return { vertices, indices: Uint32Array.from(this.#idx), shapes: this.#shapes, box: { ...this.#box }, clip };
  }
}

const cross = (r: readonly number[], [a, b, c]: readonly [number, number, number]): number => {
  const ax = r[2 * a] ?? 0;
  const ay = r[2 * a + 1] ?? 0;
  return ((r[2 * b] ?? 0) - ax) * ((r[2 * c + 1] ?? 0) - ay) - ((r[2 * b + 1] ?? 0) - ay) * ((r[2 * c] ?? 0) - ax);
};

function signedArea(r: readonly number[]): number {
  let a = 0;
  const n = r.length / 2;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    a += (r[2 * i] ?? 0) * (r[2 * j + 1] ?? 0) - (r[2 * j] ?? 0) * (r[2 * i + 1] ?? 0);
  }
  return a / 2;
}

function inside(r: readonly number[], a: { p: number; t: readonly [number, number, number]; s: number }): boolean {
  const [i, j, k] = a.t;
  return cross(r, [i, j, a.p]) * a.s >= 0 && cross(r, [j, k, a.p]) * a.s >= 0 && cross(r, [k, i, a.p]) * a.s >= 0;
}

/** Triangles over one simple ring (indices into its points); undefined when ear clipping finds no ear. */
export function triangulate(r: readonly number[]): number[] | undefined {
  const n = r.length / 2;
  if (n < 3) return [];
  const s = Math.sign(signedArea(r));
  if (s === 0) return [];
  let convex = true;
  for (let i = 0; i < n && convex; i++) if (cross(r, [i, (i + 1) % n, (i + 2) % n]) * s < 0) convex = false;
  const out: number[] = [];
  if (convex) {
    for (let i = 1; i + 1 < n; i++) out.push(0, i, i + 1);
    return out;
  }
  const left = Array.from({ length: n }, (_, i) => i);
  let guard = 0;
  while (left.length > 3) {
    let cut = false;
    for (let k = 0; k < left.length; k++) {
      const a = left[(k + left.length - 1) % left.length] ?? 0;
      const b = left[k] ?? 0;
      const c = left[(k + 1) % left.length] ?? 0;
      const turn = cross(r, [a, b, c]) * s;
      if (turn === 0) {
        // A straight or doubled point: drop it.
        left.splice(k, 1);
        cut = true;
        break;
      }
      if (turn < 0) continue;
      if (left.some((p) => p !== a && p !== b && p !== c && inside(r, { p, t: [a, b, c], s }))) continue;
      out.push(a, b, c);
      left.splice(k, 1);
      cut = true;
      break;
    }
    if (!cut || ++guard > 4 * n) return undefined;
  }
  out.push(left[0] ?? 0, left[1] ?? 0, left[2] ?? 0);
  return out;
}

/** A fan over each ring: right for the stroke's convex pieces. */
const fans = (rings: readonly (readonly number[])[]): { pts: readonly number[]; idx: number[] }[] =>
  rings.filter((r) => r.length >= 6).map((r) => ({ pts: r, idx: Array.from({ length: r.length / 2 - 2 }, (_, i) => [0, i + 1, i + 2]).flat() }));

const under = (m: Mat, r: readonly number[]): number[] => {
  const o: number[] = [];
  for (let i = 0; i + 1 < r.length; i += 2) {
    const x = r[i] ?? 0;
    const y = r[i + 1] ?? 0;
    o.push(m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]);
  }
  return o;
};

/** A solid paint as premultiplied unorm8×4 (r in the low byte), or undefined for a gradient. */
function packed(paint: ShapeNode["style"]["fill"], colors: ColorParser): number | undefined {
  if (typeof paint !== "string") return undefined;
  const [r, g, b, a] = colors(paint);
  const q = (v: number): number => Math.max(0, Math.min(255, Math.round(v * 255)));
  return (q(r * a) | (q(g * a) << 8) | (q(b * a) << 16) | (q(a) << 24)) >>> 0;
}

/** A shape's fill triangles in picture coordinates under `m`; undefined when its outline is not one simple ring. */
function fillTris(g: Geom, m: Mat): { pts: readonly number[]; idx: readonly number[] }[] | undefined {
  const rings = polylines(g, MESH_SCALE).map((p) => p.pts).filter((r) => r.length >= 6);
  if (rings.length !== 1 || rings[0] === undefined) return rings.length === 0 ? [] : undefined;
  const pts = under(m, rings[0]);
  // A crossing ring can turn one way at every vertex and pass as convex: only a proven simple ring is triangulated.
  if (g.kind !== "rect" && g.kind !== "ellipse" && g.kind !== "arc" && !isSimpleRing(pts)) return undefined;
  const idx = triangulate(pts);
  return idx === undefined ? undefined : [{ pts, idx }];
}

function strokeTris(n: ShapeNode, m: Mat): { pts: readonly number[]; idx: readonly number[] }[] {
  const s = n.style;
  const at = { style: s, scale: MESH_SCALE };
  const rings = polylines(n.geom, MESH_SCALE).flatMap((p) => {
    if (s.dash === undefined) return strokeRings(p, at);
    const { pieces, dots } = dashPolys(p, { dash: s.dash, offset: s.dashOffset });
    return [...pieces.flatMap((q) => strokeRings(q, at)), ...dots.flatMap((d) => dotRings(d, at))];
  });
  return fans(rings.map((r) => under(m, r)));
}

const plainNormal = (n: { blend: string; erase: boolean }): boolean => n.blend === "normal" && !n.erase;

/** An axis-aligned rectangle clip, as a box in its own coordinates; undefined for any other clip. */
function rectClip(shapes: readonly Geom[]): Box | undefined {
  const g = shapes.length === 1 ? shapes[0] : undefined;
  if (g === undefined) return undefined;
  if (g.kind === "rect") return { x0: Math.min(g.x, g.x + g.w), y0: Math.min(g.y, g.y + g.h), x1: Math.max(g.x, g.x + g.w), y1: Math.max(g.y, g.y + g.h) };
  if (g.kind !== "poly" || g.points.length !== 4) return undefined;
  const xs = g.points.map((p) => p[0]);
  const ys = g.points.map((p) => p[1]);
  const box = { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
  const onCorner = g.points.every((p) => (p[0] === box.x0 || p[0] === box.x1) && (p[1] === box.y0 || p[1] === box.y1));
  // Four distinct corners in perimeter order: each side moves along exactly one axis (no bow tie, no repeated corner).
  const sides = g.points.every((p, i) => {
    const q = g.points[(i + 1) % 4] ?? p;
    return (p[0] === q[0]) !== (p[1] === q[1]);
  });
  return onCorner && sides && box.x1 > box.x0 && box.y1 > box.y0 ? box : undefined;
}

const meet = (a: Box | undefined, b: Box): Box => (a === undefined ? b : { x0: Math.max(a.x0, b.x0), y0: Math.max(a.y0, b.y0), x1: Math.min(a.x1, b.x1), y1: Math.min(a.y1, b.y1) });

interface Ctx {
  readonly m: Mat;
  readonly clip: Box | undefined;
  /** Wraps nodes left to the ordinary path in the `at` and `clip` scopes around them. */
  readonly wrap: (nodes: SceneNode[]) => SceneNode[];
}

class Compiler {
  readonly segments: Segment[] = [];
  meshed = 0;
  left = 0;
  #b = new Builder();
  #clip: Box | undefined;
  #pending: SceneNode[] = [];
  #pendingWrap: Ctx["wrap"] | undefined;
  readonly #colors: ColorParser;
  readonly #ground: Box;

  constructor(colors: ColorParser, ground: Box) {
    this.#colors = colors;
    this.#ground = ground;
  }

  /** Why the picture stays on the tile path (the first reason met). */
  why = "";

  #no(why: string): false {
    this.why = why;
    return false;
  }

  #flushMesh(): void {
    if (!this.#b.empty) this.segments.push({ k: "mesh", run: this.#b.run(this.#clip) });
    this.#b = new Builder();
  }

  #flushNodes(): void {
    if (this.#pending.length > 0 && this.#pendingWrap !== undefined) this.segments.push({ k: "nodes", nodes: this.#pendingWrap(this.#pending) });
    this.#pending = [];
    this.#pendingWrap = undefined;
  }

  #mesh(clip: Box | undefined): Builder {
    this.#flushNodes();
    const same = clip === this.#clip || (clip !== undefined && this.#clip !== undefined && clip.x0 === this.#clip.x0 && clip.y0 === this.#clip.y0 && clip.x1 === this.#clip.x1 && clip.y1 === this.#clip.y1);
    if (!same) {
      this.#flushMesh();
      this.#clip = clip;
    }
    return this.#b;
  }

  #leave(n: SceneNode, c: Ctx): void {
    this.#flushMesh();
    if (this.#pendingWrap !== c.wrap) this.#flushNodes();
    this.#pendingWrap = c.wrap;
    this.#pending.push(n);
    this.left++;
  }

  /** False when `nodes` hold something that keeps the picture on the tile path. */
  nodes(nodes: readonly SceneNode[], c: Ctx): boolean {
    for (const n of nodes) if (!this.#node(n, c)) return false;
    return true;
  }

  #node(n: SceneNode, c: Ctx): boolean {
    switch (n.kind) {
      case "shape":
        return this.#shape(n, c);
      case "background": {
        const color = packed(n.paint, this.#colors);
        if (color === undefined) return this.#no("gradient background");
        const g = this.#ground;
        this.#mesh(c.clip).shape([{ pts: [g.x0, g.y0, g.x1, g.y0, g.x1, g.y1, g.x0, g.y1], idx: [0, 1, 2, 0, 2, 3] }], color);
        this.meshed++;
        return true;
      }
      case "at": {
        const m = mul(c.m, n.matrix);
        return this.nodes(n.children, { m, clip: c.clip, wrap: (ns) => c.wrap([{ kind: "at", name: undefined, hitPad: 0, matrix: n.matrix, children: ns }]) });
      }
      case "clip": {
        const box = rectClip(n.shapes);
        if (box === undefined || c.m[1] !== 0 || c.m[2] !== 0) return this.#no("clip that is not an axis-aligned rectangle");
        const [x0, x1] = [c.m[0] * box.x0 + c.m[4], c.m[0] * box.x1 + c.m[4]];
        const [y0, y1] = [c.m[3] * box.y0 + c.m[5], c.m[3] * box.y1 + c.m[5]];
        const clip = meet(c.clip, { x0: Math.min(x0, x1), y0: Math.min(y0, y1), x1: Math.max(x0, x1), y1: Math.max(y0, y1) });
        // Disjoint clips: nothing inside draws (lights do not reach here: a lit group keeps the tile path).
        if (clip.x1 <= clip.x0 || clip.y1 <= clip.y0) return true;
        return this.nodes(n.children, { m: c.m, clip, wrap: (ns) => c.wrap([{ kind: "clip", shapes: n.shapes, children: ns }]) });
      }
      case "group":
        // An unclipped, opaque, normal group without effects or lighting composites as its children would.
        if (n.opacity !== 1 || n.blend !== "normal" || n.effects !== undefined || n.lighting !== undefined || n.clip !== undefined) return this.#no("isolating group");
        return this.nodes(n.children, c);
      case "text":
        if (!plainNormal(n)) return this.#no("blended text");
        this.#leave(n, c);
        return true;
      case "debug":
      case "light":
        return true;
      case "mask":
      case "place":
        return this.#no(n.kind);
    }
  }

  #shape(n: ShapeNode, c: Ctx): boolean {
    const s = n.style;
    if (s.brush !== undefined || s.effects !== undefined || !plainNormal(s)) return this.#no(s.brush !== undefined ? "brush" : s.effects !== undefined ? "effects" : "blend or erase");
    const fill = s.fill === undefined ? undefined : packed(s.fill, this.#colors);
    const stroke = s.stroke === undefined || s.weight <= 0 ? undefined : packed(s.stroke, this.#colors);
    if ((s.fill !== undefined && fill === undefined) || (s.stroke !== undefined && s.weight > 0 && stroke === undefined)) return this.#no("gradient paint");
    const tris = fill === undefined ? [] : fillTris(n.geom, c.m);
    if (tris === undefined) {
      this.#leave(n, c);
      return true;
    }
    const b = this.#mesh(c.clip);
    if (fill !== undefined) b.shape(tris, fill);
    if (stroke !== undefined) b.shape(strokeTris(n, c.m), stroke);
    this.meshed++;
    return true;
  }

  finish(): void {
    this.#flushMesh();
    this.#flushNodes();
  }
}

const compiled = new WeakMap<PictureVersion, Compiled | null>();
/** Spike diagnostics: per picture key, the last version's outcome. */
export const verdicts = new Map<string, string>();
Reflect.set(globalThis, "__canvasLoopMeshVerdicts", verdicts);

/** `v`'s meshes and the nodes left to the ordinary path, made once per version; undefined when `v` stays on the tile path. */
export function compiledOf(v: PictureVersion, colors: ColorParser): Compiled | undefined {
  const hit = compiled.get(v);
  if (hit !== undefined) return hit ?? undefined;
  const c = new Compiler(colors, versionRect(v));
  const ok = c.nodes(v.children, { m: IDENTITY, clip: undefined, wrap: (ns) => ns });
  c.finish();
  const out = ok && c.meshed > 0 ? { segments: c.segments, meshed: c.meshed, left: c.left } : null;
  compiled.set(v, out);
  verdicts.set(v.key, out === null ? c.why || "no flat shapes" : `meshed ${String(c.meshed)}, left ${String(c.left)}`);
  return out ?? undefined;
}
