// The mesh path's chunk builder (mesh-compile.ts): vertices (an anchor, a
// stroke offset, a paint and a shape id), indices, a paint table (solid
// colour, gradients with their stops, images) and commands in paint order.
// Consecutive shapes share a triangle command of up to GROUP shapes, the
// unit culling tests.
import type { Paint } from "../core/paint.js";
import type { Box } from "../scene/bounds.js";
import type { ColorParser } from "../scene/colors.js";
import { invert } from "../scene/mat.js";
import type { Mat, PictureVersion, PixelsVersion, SceneNode, TextNode } from "../scene/nodes.js";
import type { Tris } from "./mesh-geometry.js";

/** Floats per vertex: anchor x, y; offset x, y; paint index (u32); shape id (u32). */
export const VERTEX_FLOATS = 6;
/** Bytes per packed vertex. */
export const VERTEX_BYTES = 20;

/** `x` as an IEEE half float's bits (round to nearest; a stroke offset needs no more). */
const scratchF = new Float32Array(1);
const scratchU = new Uint32Array(scratchF.buffer);

export function half(x: number): number {
  scratchF[0] = x;
  const b = scratchU[0] ?? 0;
  const sign = (b >>> 16) & 0x8000;
  const exp = ((b >>> 23) & 0xff) - 127 + 15;
  const mant = b & 0x7fffff;
  if (exp <= 0) return exp < -10 ? sign : sign | ((mant | 0x800000) >> (14 - exp));
  if (exp >= 31) return sign | 0x7c00;
  const r = sign | (exp << 10) | (mant >> 13);
  return mant & 0x1000 ? r + 1 : r;
}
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
  /** Text drawn as glyph quads in the batch, under `m` (list coordinates); ids `id` … for its halo's glyphs, then its fill's. */
  | { readonly k: "text"; readonly node: TextNode; readonly m: Mat; readonly id: number; readonly box: Box | undefined }
  /** `background`: the placed picture's box, filled each frame under its placement. */
  | { readonly k: "background"; readonly paint: Paint; readonly id: number }
  /** A nested meshable picture drawn in place under `m` (list coordinates; its translation snaps on the device). */
  | { readonly k: "place"; readonly version: PictureVersion; readonly m: Mat; readonly left: readonly SceneNode[] };

/** A chunk's arrays, read only to upload it. */
export interface ChunkArrays {
  /** `VERTEX_BYTES` per vertex: anchor x, y (f32), offset x, y (f16), paint and shape id (u32). */
  readonly vertices: ArrayBuffer;
  /** 16-bit while the chunk has at most 65,535 vertices. */
  readonly indices: Uint16Array<ArrayBuffer> | Uint32Array<ArrayBuffer>;
  readonly paints: Float32Array<ArrayBuffer>;
  readonly stops: Float32Array<ArrayBuffer>;
}

export interface Chunk {
  /** Its arrays until its upload's frame has validated (mesh-cache.ts), then undefined. */
  cpu: ChunkArrays | undefined;
  readonly indexCount: number;
  /** Shape ids the chunk uses: 0 … shapes − 1. */
  readonly shapes: number;
  readonly cmds: readonly Cmd[];
  /** The arrays' bytes. */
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
  reserve(n?: number): number {
    this.#close();
    const id = this.#shapes;
    this.#shapes += n ?? 1;
    return id;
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
    const n = this.#v.length / VERTEX_FLOATS;
    const vertices = new ArrayBuffer(n * VERTEX_BYTES);
    const f32 = new Float32Array(vertices);
    const u16 = new Uint16Array(vertices);
    const u32 = new Uint32Array(vertices);
    for (let i = 0; i < n; i++) {
      const v = (k: number): number => this.#v[i * VERTEX_FLOATS + k] ?? 0;
      f32[i * 5] = v(0);
      f32[i * 5 + 1] = v(1);
      u16[i * 10 + 4] = half(v(2));
      u16[i * 10 + 5] = half(v(3));
      u32[i * 5 + 3] = v(4);
      u32[i * 5 + 4] = v(5);
    }
    const paints = new Float32Array(Math.max(PAINT_FLOATS, this.#p.length));
    const pu = new Uint32Array(paints.buffer);
    for (let i = 0; i < this.#p.length; i++) {
      const k = i % PAINT_FLOATS;
      if (k >= 16 && k <= 18) pu[i] = this.#p[i] ?? 0;
      else paints[i] = this.#p[i] ?? 0;
    }
    const indices = n <= 0xffff ? Uint16Array.from(this.#i) : Uint32Array.from(this.#i);
    const stops = new Float32Array(Math.max(4, this.#s.length));
    stops.set(this.#s);
    return { cpu: { vertices, indices, paints, stops }, indexCount: indices.length, shapes: this.#shapes, cmds: this.cmds, bytes: vertices.byteLength + indices.byteLength + paints.byteLength + stops.byteLength };
  }
}

