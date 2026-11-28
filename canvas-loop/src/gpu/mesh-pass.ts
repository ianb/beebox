// Draw a mesh batch (mesh-place.ts) straight onto the layer that holds it,
// in its place among that layer's items (draws.ts): band by band (at most
// BAND rows each), each band one render pass with 4× multisampled colour and
// depth-stencil, cleared, resolved, then composited over the layer (normal
// blend: a batch is opaque, normal and unclipped). So a batch keeps no layer
// of its own, and the multisampled targets are one band tall. Ops run in
// paint order in every band (shape ranges whose box misses the band are
// skipped): shape draws compare the stencil equal to their clip level and
// depth `less` (shader-mesh.ts); entering a clip at level k increments where
// the stencil is k − 1 (so the members of a union count once), leaving
// decrements where it is k; neither writes colour or depth.
import type { Frame } from "./frame.js";
import { beginPass, timed } from "./frame.js";
import type { GlyphQuad, Job, R } from "./jobs.js";
import { heightOf, inter, isEmpty, widthOf } from "./jobs.js";
import type { Mat, PixelsVersion } from "../scene/nodes.js";
import { VERTEX_BYTES } from "./mesh-builder.js";
import type { Kept, MeshCache } from "./mesh-cache.js";
import { COMPOSITE_WGSL, MESH_WGSL } from "./shader-mesh.js";

/** One step of a batch: draw triangles of a kept chunk under `m` (chunk coordinates → canvas device px) over `box`, or enter or leave a clip. */
export type Op =
  | { readonly k: "draw"; readonly kept: Kept; readonly first: number; readonly count: number; readonly m: Mat; readonly base: number; readonly level: number; readonly box: R }
  | { readonly k: "image"; readonly kept: Kept; readonly first: number; readonly count: number; readonly m: Mat; readonly base: number; readonly level: number; readonly image: PixelsVersion; readonly box: R }
  | { readonly k: "enter" | "leave"; readonly kept: Kept; readonly first: number; readonly count: number; readonly m: Mat; readonly level: number }
  /** Glyph quads (device px) of one text's halo or fill, in `color` (premultiplied); quad i takes id `base + i`. */
  | { readonly k: "glyphs"; readonly quads: readonly GlyphQuad[]; readonly color: readonly [number, number, number, number]; readonly base: number; readonly level: number; readonly box: R };

/** A mesh job's batch: its ops in paint order. */
export interface MeshDraws {
  readonly ops: Op[];
}

const SAMPLES = 4;
/** Rows a band draws: the multisampled targets' height. */
const BAND = 512;
/** Multisampled targets are this many px wide steps. */
const BUCKET = 512;
/** Frames a target is kept unused (two seconds at 60 frames/s). */
const KEEP_FRAMES = 120;
/** Bytes per target px: 4 samples of colour and of depth-stencil, and the resolve. */
const PX_BYTES = SAMPLES * 8 + 4;
const UNIFORM_STRIDE = 256;

/** A glyph op's vertices this frame and its index ranges by glyph page. */
interface GlyphDraw {
  readonly vb: GPUBuffer;
  readonly ib: GPUBuffer;
  readonly pages: readonly { readonly group: GPUBindGroup; readonly first: number; readonly count: number }[];
}

interface Targets {
  readonly w: number;
  readonly color: GPUTexture;
  readonly depth: GPUTexture;
  readonly resolve: GPUTexture;
  frame: number;
}

type Pipe = "draw" | "image" | "enter" | "leave" | "glyphs";

/** Floats per glyph vertex: position (device px), texel in the cell, the cell on its page (x, y, w, h), colour (unorm8×4), id. */
const GLYPH_FLOATS = 10;

export class MeshPass {
  readonly #device: GPUDevice;
  readonly #pipes: Readonly<Record<Pipe, GPURenderPipeline>>;
  readonly #composite: GPURenderPipeline;
  readonly #g0: GPUBindGroupLayout;
  readonly #g2: GPUBindGroupLayout;
  readonly #gPage: GPUBindGroupLayout;
  readonly #c0: GPUBindGroupLayout;
  /** The paint table's layout (group 1), for the cache's bind groups. */
  readonly paintLayout: GPUBindGroupLayout;
  /** Band targets by width. */
  readonly #targets = new Map<number, Targets>();
  #frame = 0;

  constructor(device: GPUDevice) {
    this.#device = device;
    const module = device.createShaderModule({ code: MESH_WGSL });
    const vis = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    const dyn = (binding: number): GPUBindGroupLayoutEntry => ({ binding, visibility: vis, buffer: { type: "uniform", hasDynamicOffset: true } });
    this.#g0 = device.createBindGroupLayout({ entries: [dyn(0), dyn(1)] });
    this.paintLayout = device.createBindGroupLayout({ entries: [0, 1].map((binding) => ({ binding, visibility: vis, buffer: { type: "read-only-storage" as const } })) });
    this.#g2 = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "unfilterable-float" } }] });
    this.#gPage = device.createBindGroupLayout({ entries: [{ binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "unfilterable-float" } }] });
    this.#c0 = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "unfilterable-float" } }, { binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: { type: "uniform", hasDynamicOffset: true } }] });
    const over: GPUBlendComponent = { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" };
    const vertex: GPUVertexState = {
      module,
      entryPoint: "vs",
      buffers: [{ arrayStride: VERTEX_BYTES, attributes: [{ shaderLocation: 0, offset: 0, format: "float32x2" }, { shaderLocation: 1, offset: 8, format: "float16x2" }, { shaderLocation: 2, offset: 12, format: "uint32" }, { shaderLocation: 3, offset: 16, format: "uint32" }] }],
    };
    const face = (compare: GPUCompareFunction, passOp: GPUStencilOperation): GPUStencilFaceState => ({ compare, passOp, failOp: "keep", depthFailOp: "keep" });
    const make = (p: { fs: string; layouts: GPUBindGroupLayout[]; color: boolean; stencil: GPUStencilOperation; depth: boolean }): GPURenderPipeline =>
      device.createRenderPipeline({
        layout: device.createPipelineLayout({ bindGroupLayouts: p.layouts }),
        vertex,
        fragment: { module, entryPoint: p.fs, targets: [{ format: "rgba8unorm", blend: { color: over, alpha: over }, writeMask: p.color ? GPUColorWrite.ALL : 0 }] },
        primitive: { topology: "triangle-list", cullMode: "none" },
        depthStencil: { format: "depth24plus-stencil8", depthWriteEnabled: p.depth, depthCompare: p.depth ? "less" : "always", stencilFront: face("equal", p.stencil), stencilBack: face("equal", p.stencil), stencilReadMask: 0xff, stencilWriteMask: p.stencil === "keep" ? 0 : 0xff },
        multisample: { count: SAMPLES },
      });
    const g = [this.#g0, this.paintLayout];
    this.#pipes = {
      draw: make({ fs: "fs", layouts: g, color: true, stencil: "keep", depth: true }),
      image: make({ fs: "fsImage", layouts: [...g, this.#g2], color: true, stencil: "keep", depth: true }),
      enter: make({ fs: "fs", layouts: g, color: false, stencil: "increment-clamp", depth: false }),
      leave: make({ fs: "fs", layouts: g, color: false, stencil: "decrement-clamp", depth: false }),
      glyphs: device.createRenderPipeline({
        layout: device.createPipelineLayout({ bindGroupLayouts: [this.#g0, this.#gPage] }),
        vertex: { module, entryPoint: "vsGlyph", buffers: [{ arrayStride: GLYPH_FLOATS * 4, attributes: [{ shaderLocation: 0, offset: 0, format: "float32x2" }, { shaderLocation: 1, offset: 8, format: "float32x2" }, { shaderLocation: 2, offset: 16, format: "float32x4" }, { shaderLocation: 3, offset: 32, format: "unorm8x4" }, { shaderLocation: 4, offset: 36, format: "uint32" }] }] },
        fragment: { module, entryPoint: "fsGlyph", targets: [{ format: "rgba8unorm", blend: { color: over, alpha: over } }] },
        primitive: { topology: "triangle-list", cullMode: "none" },
        depthStencil: { format: "depth24plus-stencil8", depthWriteEnabled: true, depthCompare: "less", stencilFront: face("equal", "keep"), stencilBack: face("equal", "keep"), stencilReadMask: 0xff, stencilWriteMask: 0 },
        multisample: { count: SAMPLES },
      }),
    };
    const cm = device.createShaderModule({ code: COMPOSITE_WGSL });
    this.#composite = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.#c0] }),
      vertex: { module: cm, entryPoint: "cv" },
      fragment: { module: cm, entryPoint: "cf", targets: [{ format: "rgba8unorm", blend: { color: over, alpha: over } }] },
    });
  }

  /** Bytes of the band targets kept. */
  get targetBytes(): number {
    let n = 0;
    for (const t of this.#targets.values()) n += t.w * BAND * PX_BYTES;
    return n;
  }

  /** A new frame (every renderer frame): drop targets unused for two seconds of frames. */
  beginFrame(): void {
    this.#frame++;
    // One width serves every batch: a narrower target the last frame did not use goes (once its frame is submitted).
    const widest = Math.max(0, ...[...this.#targets.values()].map((t) => t.w));
    for (const [k, t] of this.#targets) {
      if (t.frame >= this.#frame - KEEP_FRAMES && (t.w === widest || t.frame >= this.#frame - 1)) continue;
      this.#free(t);
      this.#targets.delete(k);
    }
  }

  #free(t: Targets): void {
    for (const x of [t.color, t.depth, t.resolve]) x.destroy();
  }

  /** Band targets at least `lw` wide: the narrowest kept one that fits, else a new one, after which narrower ones go. */
  #targetsFor(lw: number): Targets {
    const w = Math.max(BUCKET, Math.ceil(lw / BUCKET) * BUCKET);
    let t: Targets | undefined;
    // The widest kept set serves every batch it fits, so narrower ones go unused and are dropped (beginFrame).
    for (const c of this.#targets.values()) if (c.w >= w && (t === undefined || c.w > t.w)) t = c;
    if (t === undefined) {
      const tex = (format: GPUTextureFormat, sampleCount: number): GPUTexture => this.#device.createTexture({ size: [w, BAND], format, sampleCount, usage: GPUTextureUsage.RENDER_ATTACHMENT | (sampleCount === 1 ? GPUTextureUsage.TEXTURE_BINDING : 0) });
      t = { w, color: tex("rgba8unorm", SAMPLES), depth: tex("depth24plus-stencil8", SAMPLES), resolve: tex("rgba8unorm", 1), frame: this.#frame };
      this.#targets.set(w, t);
    }
    t.frame = this.#frame;
    return t;
  }

  /** Draw `job`'s batch over `into.tex` (a layer whose texel (0, 0) is device px `into.rect`'s corner). */
  encodeInto(...[job, a]: [Job, { f: Frame; cache: MeshCache; tex: GPUTexture; rect: R }]): void {
    const { f } = a;
    const r = inter(job.rect, a.rect);
    if (isEmpty(r)) return;
    const [w, h] = [widthOf(r), heightOf(r)];
    const t = this.#targetsFor(w);
    const ops = job.mesh?.ops ?? [];
    const bands = Math.ceil(h / BAND);
    // Per op its transform into the batch's pixels; per band its offset and size (dynamic offsets into one buffer).
    const data = new ArrayBuffer((ops.length + bands) * UNIFORM_STRIDE);
    for (const [i, op] of ops.entries()) {
      const m = op.k === "glyphs" ? ([1, 0, 0, 1, 0, 0] as const) : op.m;
      new Float32Array(data, i * UNIFORM_STRIDE, 6).set([m[0], m[1], m[2], m[3], m[4] - r.x0, m[5] - r.y0]);
      new Uint32Array(data, i * UNIFORM_STRIDE + 32, 1).set(["base" in op ? op.base : 0]);
    }
    const glyphs = this.#glyphBuffers(ops, f);
    // A band's slot: its offset and size in the batch (the mesh shader), then where it lies on the layer (the composite).
    for (let b = 0; b < bands; b++) new Float32Array(data, (ops.length + b) * UNIFORM_STRIDE, 6).set([0, b * BAND, w, Math.min(BAND, h - b * BAND), r.x0 - a.rect.x0, r.y0 + b * BAND - a.rect.y0]);
    const uni = this.#device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.#device.queue.writeBuffer(uni, 0, data);
    f.temp.push(uni);
    const g0 = this.#device.createBindGroup({ layout: this.#g0, entries: [{ binding: 0, resource: { buffer: uni, size: 48 } }, { binding: 1, resource: { buffer: uni, size: 16 } }] });
    const c0 = this.#device.createBindGroup({ layout: this.#c0, entries: [{ binding: 0, resource: t.resolve.createView() }, { binding: 1, resource: { buffer: uni, size: 32 } }] });
    for (let b = 0; b < bands; b++) {
      const y0 = r.y0 + b * BAND;
      const bh = Math.min(BAND, r.y1 - y0);
      this.#band({ ops, glyphs, f, cache: a.cache, t, g0, bandAt: (ops.length + b) * UNIFORM_STRIDE, rect: { x0: r.x0, y0, x1: r.x1, y1: y0 + bh } });
      // Composite the band over the layer, where it lies.
      const [x, y] = [r.x0 - a.rect.x0, y0 - a.rect.y0];
      const pass = beginPass(f, { tex: a.tex, clear: false, kind: "draw" });
      pass.setViewport(x, y, w, bh, 0, 1);
      pass.setScissorRect(x, y, w, bh);
      pass.setPipeline(this.#composite);
      pass.setBindGroup(0, c0, [(ops.length + b) * UNIFORM_STRIDE]);
      pass.draw(3);
      f.stats.draws++;
      pass.end();
      f.work.charge("composited", w * bh, undefined);
    }
  }

  /** One band: every op, shape ranges whose box misses the band skipped, resolved into the band target. */
  #band(a: { ops: readonly Op[]; glyphs: ReadonlyMap<Op, GlyphDraw>; f: Frame; cache: MeshCache; t: Targets; g0: GPUBindGroup; bandAt: number; rect: R }): void {
    const { f, t } = a;
    f.stats.passes++;
    const pass = f.enc.beginRenderPass({
      colorAttachments: [{ view: t.color.createView(), resolveTarget: t.resolve.createView(), loadOp: "clear", clearValue: [0, 0, 0, 0], storeOp: "discard" }],
      depthStencilAttachment: { view: t.depth.createView(), depthLoadOp: "clear", depthClearValue: 1, depthStoreOp: "discard", stencilLoadOp: "clear", stencilClearValue: 0, stencilStoreOp: "discard" },
      ...timed(f, "raster"),
    });
    // The band's own size, whatever target serves it, so a vertex lands on the same sub-pixel position every time.
    pass.setViewport(0, 0, widthOf(a.rect), heightOf(a.rect), 0, 1);
    let pipe: Pipe | undefined;
    for (const [i, op] of a.ops.entries()) {
      if ("box" in op && isEmpty(inter(op.box, a.rect))) continue;
      const glyph = op.k === "glyphs" ? a.glyphs.get(op) : undefined;
      if (op.k === "glyphs") {
        if (glyph === undefined) continue;
        if (pipe !== "glyphs") {
          pipe = "glyphs";
          pass.setPipeline(this.#pipes.glyphs);
        }
        pass.setStencilReference(op.level);
        pass.setBindGroup(0, a.g0, [i * UNIFORM_STRIDE, a.bandAt]);
        for (const p of glyph.pages) {
          pass.setBindGroup(1, p.group);
          pass.setVertexBuffer(0, glyph.vb);
          pass.setIndexBuffer(glyph.ib, "uint32");
          pass.drawIndexed(p.count, 1, p.first);
          f.stats.draws++;
        }
        continue;
      }
      const gpu = a.cache.gpu(op.kept, { layout: this.paintLayout, temp: f.temp });
      if (pipe !== op.k) {
        pipe = op.k;
        pass.setPipeline(this.#pipes[op.k]);
      }
      pass.setStencilReference(op.k === "enter" ? op.level - 1 : op.level);
      pass.setBindGroup(0, a.g0, [i * UNIFORM_STRIDE, a.bandAt]);
      pass.setBindGroup(1, gpu.group);
      if (op.k === "image") pass.setBindGroup(2, this.#device.createBindGroup({ layout: this.#g2, entries: [{ binding: 0, resource: f.image(op.image).createView() }] }));
      pass.setVertexBuffer(0, gpu.vb);
      pass.setIndexBuffer(gpu.ib, gpu.format);
      pass.drawIndexed(op.count, 1, op.first);
      f.stats.draws++;
    }
    pass.end();
  }

  /** Each glyph op's quads as vertices (their cells are packed on glyph pages by now), drawn page by page. */
  #glyphBuffers(...[ops, f]: [readonly Op[], Frame]): Map<Op, GlyphDraw> {
    const out = new Map<Op, GlyphDraw>();
    for (const op of ops) {
      if (op.k !== "glyphs") continue;
      const v = new Float32Array(op.quads.length * 4 * GLYPH_FLOATS);
      const u = new Uint32Array(v.buffer);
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
          const o = (i * 4 + k) * GLYPH_FLOATS;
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
        run.idx.push(i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2);
      }
      const all: number[] = [];
      const pages: GlyphDraw["pages"][number][] = [];
      for (const run of runs) {
        const tex = f.glyphPages[run.page]?.tex;
        if (tex === undefined) continue;
        pages.push({ group: this.#device.createBindGroup({ layout: this.#gPage, entries: [{ binding: 2, resource: tex.createView() }] }), first: all.length, count: run.idx.length });
        for (const i of run.idx) all.push(i);
      }
      if (all.length === 0) continue;
      const buffer = (data: ArrayBufferView<ArrayBuffer>, usage: number): GPUBuffer => {
        const b = this.#device.createBuffer({ size: Math.max(16, Math.ceil(data.byteLength / 4) * 4), usage: usage | GPUBufferUsage.COPY_DST });
        this.#device.queue.writeBuffer(b, 0, data);
        f.temp.push(b);
        return b;
      };
      out.set(op, { vb: buffer(v, GPUBufferUsage.VERTEX), ib: buffer(Uint32Array.from(all), GPUBufferUsage.INDEX), pages });
    }
    return out;
  }

  /** Free every target (sleep, device loss, the renderer's end). */
  destroy(): void {
    for (const t of this.#targets.values()) this.#free(t);
    this.#targets.clear();
  }
}
