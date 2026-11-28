// The mesh path's chunk builder (mesh-compile.ts): vertices (an anchor, a
// stroke offset, a paint and a shape id), indices, a paint table (solid
// colour, gradients with their stops, images) and commands in paint order.
// Consecutive shapes share a triangle command of up to GROUP shapes, the
// unit culling tests.
import type { Paint } from "../core/paint.js";
import type { Box } from "../scene/bounds.js";
import type { ColorParser } from "../scene/colors.js";
import { invert } from "../scene/mat.js";
import type { Mat, PictureVersion, PixelsVersion, SceneNode } from "../scene/nodes.js";
import type { Tris } from "./mesh-geometry.js";

/** Floats per vertex: anchor x, y; offset x, y; paint index (u32); shape id (u32). */
export const VERTEX_FLOATS = 6;
/** Floats per paint record: colour; inverse a, b, c, d; e, f, scaleY, half-width; gradient; kind, stop start, stop count (u32), opacity. */
export const PAINT_FLOATS = 20;
/** Shapes per drawn range: the unit culling tests. */
export const GROUP = 64;

export type Cmd =
  /** Triangles `first`…`first + count` (indices), in list coordinates bounded by `box` (offsets included). */
  | { readonly k: "tris"; readonly first: number; readonly count: number; readonly box: Box }
  /** A clip: its triangles enter one stencil level; `leave` is the index of its matching leave. */
  | { readonly k: "enter"; readonly first: number; readonly count: number; readonly box: Box; readonly leave: number }
  | { readonly k: "leave"; readonly first: number; readonly count: number }
  /** A `pixels` placement's quad (its paint samples the image). */
  | { readonly k: "image"; readonly first: number; readonly count: number; readonly box: Box; readonly image: PixelsVersion; readonly m: Mat }
  /** Nodes lowered every frame on the ordinary path, wrapped in the `at` and `clip` scopes around them in this list. */
  | { readonly k: "left"; readonly nodes: readonly SceneNode[]; readonly box: Box | undefined }
  /** `background`: the placed picture's box, filled each frame under its placement. */
  | { readonly k: "background"; readonly paint: Paint; readonly id: number }
  /** A nested meshable picture drawn in place under `m` (list coordinates; its translation snaps on the device). */
  | { readonly k: "place"; readonly version: PictureVersion; readonly m: Mat; readonly left: readonly SceneNode[] };

export interface Chunk {
  readonly vertices: Float32Array<ArrayBuffer>;
  readonly indices: Uint32Array<ArrayBuffer>;
  readonly paints: Float32Array<ArrayBuffer>;
  readonly stops: Float32Array<ArrayBuffer>;
  /** Shape ids the chunk uses: 0 … shapes − 1. */
  readonly shapes: number;
  readonly cmds: readonly Cmd[];
  readonly bytes: number;
}

export class Builder {
  readonly #v: number[] = [];
  readonly #i: number[] = [];
  readonly #p: number[] = [];
  readonly #s: number[] = [];
  readonly cmds: Cmd[] = [];
  #shapes = 0;
  /** The open triangle command: its first index, shapes and box. */
  #open: { first: number; shapes: number; box: { x0: number; y0: number; x1: number; y1: number } } | undefined;
  readonly #colors: ColorParser;
  readonly #step: number;

  constructor(colors: ColorParser, step: number) {
    this.#colors = colors;
    this.#step = step;
  }

  get step(): number {
    return this.#step;
  }

  #paint(...[paint, a]: [Paint, { m: Mat; hw: number }]): number | undefined {
    const inv = invert(a.m);
    if (inv === undefined) return undefined;
    const at = this.#p.length / PAINT_FLOATS;
    const base = [inv[0], inv[1], inv[2], inv[3], inv[4], inv[5]];
    if (typeof paint === "string") {
      const [r, g, b, al] = this.#colors(paint);
      this.#p.push(r * al, g * al, b * al, al, ...base.slice(0, 4), base[4] ?? 0, base[5] ?? 0, 1, a.hw, 0, 0, 0, 0, 0, 0, 0, 1);
      return at;
    }
    const start = this.#s.length / 4;
    for (const [offset, css] of paint.stops) this.#s.push(offset, 0, 0, 0, ...this.#colors(css));
    const linear = paint.kind === "linear-gradient";
    const grad = linear ? [paint.x1, paint.y1, paint.x2, paint.y2] : [paint.x2, paint.y2, paint.r1, paint.r2];
    this.#p.push(0, 0, 0, 0, ...base.slice(0, 4), base[4] ?? 0, base[5] ?? 0, linear ? 1 : (paint.scaleY ?? 1), a.hw, ...grad, linear ? 1 : 2, start, paint.stops.length, 1);
    return at;
  }

  /** Image paint: list coordinates → the image's pixels, at `opacity`. */
  imagePaint(...[m, opacity]: [Mat, number]): number | undefined {
    const inv = invert(m);
    if (inv === undefined) return undefined;
    const at = this.#p.length / PAINT_FLOATS;
    this.#p.push(0, 0, 0, 0, inv[0], inv[1], inv[2], inv[3], inv[4], inv[5], 1, 0, 0, 0, 0, 0, 3, 0, 0, opacity);
    return at;
  }

  #close(): void {
    const o = this.#open;
    if (o === undefined) return;
    this.#open = undefined;
    const count = this.#i.length - o.first;
    if (count > 0) this.cmds.push({ k: "tris", first: o.first, count, box: { ...o.box } });
  }

  /** Write `tris` with `paint` and `id`; returns their index range and box (offsets included). */
  #write(...[tris, a]: [readonly Tris[], { paint: number; id: number }]): { first: number; count: number; box: Box } {
    const first = this.#i.length;
    const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
    for (const t of tris) {
      const base = this.#v.length / VERTEX_FLOATS;
      for (let k = 0; k + 1 < t.pts.length; k += 2) {
        const x = t.pts[k] ?? 0;
        const y = t.pts[k + 1] ?? 0;
        const ox = t.off?.[k] ?? 0;
        const oy = t.off?.[k + 1] ?? 0;
        this.#v.push(x, y, ox, oy, a.paint, a.id);
        const r = Math.abs(ox) + Math.abs(oy);
        box.x0 = Math.min(box.x0, x - r);
        box.y0 = Math.min(box.y0, y - r);
        box.x1 = Math.max(box.x1, x + r);
        box.y1 = Math.max(box.y1, y + r);
      }
      for (const i of t.idx) this.#i.push(base + i);
    }
    return { first, count: this.#i.length - first, box };
  }

  /** Triangles of one shape (a fill or a stroke) with `paint`, in the open triangle command. */
  shape(...[tris, paint]: [readonly Tris[], number]): void {
    const o = this.#open ?? { first: this.#i.length, shapes: 0, box: { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity } };
    this.#open = o;
    const { box } = this.#write(tris, { paint, id: this.#shapes++ });
    o.box = { x0: Math.min(o.box.x0, box.x0), y0: Math.min(o.box.y0, box.y0), x1: Math.max(o.box.x1, box.x1), y1: Math.max(o.box.y1, box.y1) };
    if (++o.shapes >= GROUP) this.#close();
  }

  /** A shape drawn by a command of its own (an image, a background), outside any triangle command, with its own id. */
  alone(...[tris, paint]: [readonly Tris[], number]): { first: number; count: number; box: Box } {
    this.#close();
    return this.#write(tris, { paint, id: this.#shapes++ });
  }

  /** A shape id in paint order for a shape drawn from elsewhere (a background's quad, made each frame). */
  reserve(): number {
    this.#close();
    return this.#shapes++;
  }

  /** A command other than triangles: it ends the open triangle command. */
  cmd(c: Cmd): number {
    this.#close();
    this.cmds.push(c);
    return this.cmds.length - 1;
  }

  /** Triangles drawn only into the stencil (a clip), outside any triangle command; they use no shape id. */
  stencil(tris: readonly Tris[]): { first: number; count: number; box: Box } {
    this.#close();
    return this.#write(tris, { paint: 0, id: 0 });
  }

  paintOf(...[paint, a]: [Paint, { m: Mat; hw: number }]): number | undefined {
    return this.#paint(paint, a);
  }

  finish(): Chunk {
    this.#close();
    const vertices = new Float32Array(this.#v.length);
    const u = new Uint32Array(vertices.buffer);
    for (let i = 0; i < this.#v.length; i++) {
      const k = i % VERTEX_FLOATS;
      if (k >= 4) u[i] = this.#v[i] ?? 0;
      else vertices[i] = this.#v[i] ?? 0;
    }
    const paints = new Float32Array(Math.max(PAINT_FLOATS, this.#p.length));
    const pu = new Uint32Array(paints.buffer);
    for (let i = 0; i < this.#p.length; i++) {
      const k = i % PAINT_FLOATS;
      if (k >= 16 && k <= 18) pu[i] = this.#p[i] ?? 0;
      else paints[i] = this.#p[i] ?? 0;
    }
    const indices = Uint32Array.from(this.#i);
    const stops = new Float32Array(Math.max(4, this.#s.length));
    stops.set(this.#s);
    return { vertices, indices, paints, stops, shapes: this.#shapes, cmds: this.cmds, bytes: vertices.byteLength + indices.byteLength + paints.byteLength + stops.byteLength };
  }
}

