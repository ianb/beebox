// A mesh batch's glyph quads (mesh-pass.ts) as vertices: one vertex and one
// index buffer per batch each frame, drawn page run by page run.
import type { Frame } from "./frame.js";
import type { Op } from "./mesh-pass.js";

/** Floats per glyph vertex: position (device px), texel in the cell, the cell on its page (x, y, w, h), colour (unorm8×4), id. */
export const GLYPH_FLOATS = 10;

/** A run of one glyph op's indices on one glyph page. */
interface GlyphRange {
  readonly group: GPUBindGroup;
  readonly first: number;
  readonly count: number;
}

/** A batch's glyph vertices and indices this frame, and each glyph op's runs in them. */
export interface GlyphDraws {
  readonly ops: ReadonlyMap<Op, readonly GlyphRange[]>;
  readonly vb: GPUBuffer | undefined;
  readonly ib: GPUBuffer | undefined;
}

/**
 * Every glyph op's quads as vertices (their cells are packed on glyph pages by now) in one vertex buffer and one
 * index buffer for the batch; each op draws page run by page run.
 */
export function glyphBuffers(...[ops, a]: [readonly Op[], { f: Frame; device: GPUDevice; layout: GPUBindGroupLayout }]): GlyphDraws {
const { f, device } = a;
  const ranges = new Map<Op, GlyphRange[]>();
  const quads = ops.reduce((n, op) => n + (op.k === "glyphs" ? op.quads.length : 0), 0);
  if (quads === 0) return { ops: ranges, vb: undefined, ib: undefined };
  const v = new Float32Array(quads * 4 * GLYPH_FLOATS);
  const u = new Uint32Array(v.buffer);
  const all: number[] = [];
  const groups = new Map<number, GPUBindGroup>();
  const pageGroup = (page: number): GPUBindGroup | undefined => {
    const tex = f.glyphPages[page]?.tex;
    if (tex === undefined) return undefined;
    const g = groups.get(page) ?? device.createBindGroup({ layout: a.layout, entries: [{ binding: 2, resource: tex.createView() }] });
    groups.set(page, g);
    return g;
  };
  let q0 = 0;
  for (const op of ops) {
    if (op.k !== "glyphs") continue;
    // Runs of consecutive quads on one page, in paint order (a page switch starts a run, never reorders).
    const runs: { page: number; idx: number[] }[] = [];
    const q8 = (x: number): number => Math.max(0, Math.min(255, Math.round(x * 255)));
    const colour = (q8(op.color[0]) | (q8(op.color[1]) << 8) | (q8(op.color[2]) << 16) | (q8(op.color[3]) << 24)) >>> 0;
    for (const [i, q] of op.quads.entries()) {
      const slot = q.cell.slot;
      if (slot === undefined) continue;
      // Device px → texel in the cell: a·p + t, at the cell's corners.
      const [a0, a1, a2, a3] = q.a;
      const [t0, t1] = q.t;
      const det = a0 * a3 - a1 * a2;
      const corners = ([[0, 0], [q.cell.w, 0], [0, q.cell.h], [q.cell.w, q.cell.h]] as const).map(([uu, vv]): [number, number, number, number] => {
        const [du, dv] = [uu - t0, vv - t1];
        return [(a3 * du - a2 * dv) / det, (-a1 * du + a0 * dv) / det, uu, vv];
      });
      for (const [k, c] of corners.entries()) {
        const o = ((q0 + i) * 4 + k) * GLYPH_FLOATS;
        v.set([c[0], c[1], c[2], c[3], slot.x, slot.y, q.cell.w, q.cell.h], o);
        u[o + 8] = colour;
        // The op's uniform carries its base id: a quad adds only its index.
        u[o + 9] = i;
      }
      let run = runs.at(-1);
      if (run?.page !== slot.page) {
        run = { page: slot.page, idx: [] };
        runs.push(run);
      }
      const g = (q0 + i) * 4;
      run.idx.push(g, g + 1, g + 2, g + 1, g + 3, g + 2);
    }
    q0 += op.quads.length;
    const pages: GlyphRange[] = [];
    for (const run of runs) {
      const group = pageGroup(run.page);
      if (group === undefined) continue;
      pages.push({ group, first: all.length, count: run.idx.length });
      for (const i of run.idx) all.push(i);
    }
    if (pages.length > 0) ranges.set(op, pages);
  }
  if (all.length === 0) return { ops: ranges, vb: undefined, ib: undefined };
  const buffer = (data: ArrayBufferView<ArrayBuffer>, usage: number): GPUBuffer => {
    const b = device.createBuffer({ size: Math.max(16, Math.ceil(data.byteLength / 4) * 4), usage: usage | GPUBufferUsage.COPY_DST });
    device.queue.writeBuffer(b, 0, data);
    f.temp.push(b);
    return b;
  };
  return { ops: ranges, vb: buffer(v, GPUBufferUsage.VERTEX), ib: buffer(Uint32Array.from(all), GPUBufferUsage.INDEX) };
}
