// Draw a mesh batch (mesh-place.ts) straight onto the layer that holds it,
// in its place among that layer's items (draws.ts): band by band (at most
// BAND rows each), each band one render pass with 4× multisampled color and
// depth-stencil, cleared, resolved, then composited over the layer (normal
// blend: a batch is opaque, normal and unclipped). A batch that fills a
// placement layer by itself resolves into it directly or by row copies.
// The multisampled targets are at most one band tall. Ops run in
// paint order in every band (shape ranges whose box misses the band are
// skipped): shape draws compare the stencil equal to their clip level and
// depth `less` (shader-mesh.ts); entering a clip at level k increments where
// the stencil is k − 1 (so the members of a union count once), leaving
// decrements where it is k; neither writes color or depth.
import type { Slice } from "./arena.js";
import type { Frame, MeshDestination } from "./frame.js";
import { beginPass, timed } from "./frame.js";
import type { GlyphQuad, Job, R } from "./jobs.js";
import { heightOf, inter, isEmpty, widthOf } from "./jobs.js";
import type { Mat, PixelsVersion } from "../scene/nodes.js";
import { VERTEX_BYTES } from "./mesh-builder.js";
import type { Kept, MeshCache } from "./mesh-cache.js";
import { COMPOSITE_WGSL, MESH_WGSL } from "./shader-mesh.js";
import type { GlyphDraws } from "./mesh-glyph-draws.js";
import { GLYPH_FLOATS, glyphBuffers } from "./mesh-glyph-draws.js";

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
/** Bytes per target px: 4 samples of color and of depth-stencil, and the resolve. */
const PX_BYTES = SAMPLES * 8 + 4;
const UNIFORM_STRIDE = 256;

/** A uniform slot: a transform (chunk coordinates → canvas device px) and a base id. */
interface Slot {
  readonly m: Mat;
  readonly base: number;
}

const IDENTITY: Mat = [1, 0, 0, 1, 0, 0];

/**
 * Each op's uniform slot: a run of ops under one transform (the same matrix) and base id shares one, so consecutive
 * draws rebind nothing. A clip's enter and leave write neither depth nor ids, so they take any slot with their transform.
 */
function slotsOf(ops: readonly Op[]): { slots: Slot[]; at: number[] } {
  const slots: Slot[] = [];
  const at: number[] = [];
  for (const op of ops) {
    const m = op.k === "glyphs" ? IDENTITY : op.m;
    const last = slots.at(-1);
    // A clip's enter and leave take any base.
    const base = "base" in op ? op.base : undefined;
    if (last?.m !== m || (base !== undefined && last.base !== base)) slots.push({ m, base: base ?? 0 });
    at.push(slots.length - 1);
  }
  return { slots, at };
}

// Small isolated layers resolve straight into a pooled texture. Matching
// multisample attachments in four buckets per axis cost at most 30 MB in
// total. A large layer still uses the shared band to bound peak storage.
export function resolveSize(w: number, h: number): { w: number; h: number } | undefined {
  const side = (n: number): number => Math.max(64, 2 ** Math.ceil(Math.log2(n)));
  return Math.max(w, h) <= BAND ? { w: side(w), h: side(h) } : undefined;
}

interface Attachments {
  readonly color: GPUTexture;
  readonly depth: GPUTexture;
  frame: number;
}

interface Targets extends Attachments {
  readonly w: number;
  readonly resolve: GPUTexture;
}

type Pipe = "draw" | "image" | "enter" | "leave" | "glyphs";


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
  readonly #small = new Map<string, Attachments>();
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
    for (const t of this.#small.values()) n += t.color.width * t.color.height * SAMPLES * 8;
    return n;
  }

  /** A new frame (every renderer frame): drop targets unused for two seconds of frames. */
  beginFrame(): void {
    this.#frame++;
    for (const [k, t] of this.#small) {
      if (t.frame >= this.#frame - KEEP_FRAMES) continue;
      t.color.destroy();
      t.depth.destroy();
      this.#small.delete(k);
    }
    // One width serves the shared bands. Drop narrower targets unused last frame, after submission.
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

  #direct(resolve: GPUTexture): Targets {
    const { width: w, height: h } = resolve;
    const key = `${w}x${h}`;
    let t = this.#small.get(key);
    if (t === undefined) {
      const tex = (format: GPUTextureFormat): GPUTexture => this.#device.createTexture({ size: [w, h], format, sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT });
      t = { color: tex("rgba8unorm"), depth: tex("depth24plus-stencil8"), frame: this.#frame };
      this.#small.set(key, t);
    }
    t.frame = this.#frame;
    return { ...t, w, resolve };
  }

  /** Shared band at least `lw` wide. Keep only the widest in steady use. */
  #targetsFor(lw: number): Targets {
    const w = Math.max(BUCKET, Math.ceil(lw / BUCKET) * BUCKET);
    let t: Targets | undefined;
    // The widest kept set serves every batch it fits, so narrower ones go unused and are dropped (beginFrame).
    for (const c of this.#targets.values()) if (c.w >= w && (t === undefined || c.w > t.w)) t = c;
    if (t === undefined) {
      const tex = (format: GPUTextureFormat, sampleCount: number): GPUTexture => this.#device.createTexture({ size: [w, BAND], format, sampleCount, usage: GPUTextureUsage.RENDER_ATTACHMENT | (sampleCount === 1 ? GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_SRC : 0) });
      t = { w, color: tex("rgba8unorm", SAMPLES), depth: tex("depth24plus-stencil8", SAMPLES), resolve: tex("rgba8unorm", 1), frame: this.#frame };
      this.#targets.set(w, t);
    }
    t.frame = this.#frame;
    return t;
  }

  /** Draw `job`'s batch over `into.tex` (a layer whose texel (0, 0) is device px `into.rect`'s corner). */
  encodeInto(...[job, a]: [Job, MeshDestination & { f: Frame; cache: MeshCache }]): void {
    const { f } = a;
    const r = inter(job.rect, a.rect);
    if (isEmpty(r)) return;
    const [w, h] = [widthOf(r), heightOf(r)];
    const direct = a.replace === true && resolveSize(w, h) !== undefined;
    const t = direct ? this.#direct(a.tex) : this.#targetsFor(w);
    const ops = job.mesh?.ops ?? [];
    const bands = Math.ceil(h / BAND);
    const { slots, at } = slotsOf(ops);
    // Per slot its transform into the batch's pixels and base id; per band its offset and size (dynamic offsets into one buffer).
    const data = new ArrayBuffer((slots.length + bands) * UNIFORM_STRIDE);
    for (const [i, slot] of slots.entries()) {
      const m = slot.m;
      new Float32Array(data, i * UNIFORM_STRIDE, 6).set([m[0], m[1], m[2], m[3], m[4] - r.x0, m[5] - r.y0]);
      new Uint32Array(data, i * UNIFORM_STRIDE + 32, 1).set([slot.base]);
    }
    const glyphs = glyphBuffers(ops, { f, layout: this.#gPage });
    // A band's slot: its offset and size in the batch (the mesh shader), then where it lies on the layer (the composite).
    for (let b = 0; b < bands; b++) new Float32Array(data, (slots.length + b) * UNIFORM_STRIDE, 6).set([0, b * BAND, w, Math.min(BAND, h - b * BAND), r.x0 - a.rect.x0, r.y0 + b * BAND - a.rect.y0]);
    // The groups bind the arena page from its start, so one serves every batch on the page, frame after frame
    // (bind-groups.ts); dynamic offsets add the slice's start (a multiple of the uniform offset alignment).
    const uni = f.arena.write(data);
    const g0 = f.groups.get(this.#g0, [{ buffer: uni.buffer, offset: 0, size: 48 }, { buffer: uni.buffer, offset: 0, size: 16 }]);
    const c0 = a.replace === true ? undefined : f.groups.get(this.#c0, [t.resolve, { buffer: uni.buffer, offset: 0, size: 32 }]);
    for (let b = 0; b < bands; b++) {
      const y0 = r.y0 + b * BAND;
      const bh = Math.min(BAND, r.y1 - y0);
      this.#band({ ops, at, glyphs, f, cache: a.cache, t, g0, base: uni.offset, bandAt: uni.offset + (slots.length + b) * UNIFORM_STRIDE, rect: { x0: r.x0, y0, x1: r.x1, y1: y0 + bh } });
      if (direct) continue;
      if (c0 === undefined) {
        // No prior contents: copy exactly the resolved rows, including the
        // transparent ones. No clear, load or blend over an empty layer.
        f.enc.copyTextureToTexture({ texture: t.resolve }, { texture: a.tex, origin: [0, b * BAND] }, [w, bh]);
        f.stats.copies++;
        continue;
      }
      // Composite the band over the layer, where it lies.
      const [x, y] = [r.x0 - a.rect.x0, y0 - a.rect.y0];
      const pass = beginPass(f, { tex: a.tex, clear: false, kind: "draw" });
      pass.setViewport(x, y, w, bh, 0, 1);
      pass.setScissorRect(x, y, w, bh);
      pass.setPipeline(this.#composite);
      pass.setBindGroup(0, c0, [uni.offset + (slots.length + b) * UNIFORM_STRIDE]);
      pass.draw(3);
      f.stats.draws++;
      pass.end();
      f.work.charge("composited", w * bh, undefined);
    }
  }

  /** One band: every op, shape ranges whose box misses the band skipped, resolved into the band target; each draw sets only the state that changed. */
  #band(a: { ops: readonly Op[]; at: readonly number[]; glyphs: GlyphDraws; f: Frame; cache: MeshCache; t: Targets; g0: GPUBindGroup; base: number; bandAt: number; rect: R }): void {
    const { f, t } = a;
    f.stats.passes++;
    const pass = f.enc.beginRenderPass({
      colorAttachments: [{ view: t.color.createView(), resolveTarget: t.resolve.createView(), loadOp: "clear", clearValue: [0, 0, 0, 0], storeOp: "discard" }],
      depthStencilAttachment: { view: t.depth.createView(), depthLoadOp: "clear", depthClearValue: 1, depthStoreOp: "discard", stencilLoadOp: "clear", stencilClearValue: 0, stencilStoreOp: "discard" },
      ...timed(f, "raster"),
    });
    // The band's own size, whatever target serves it, so a vertex lands on the same sub-pixel position every time.
    pass.setViewport(0, 0, widthOf(a.rect), heightOf(a.rect), 0, 1);
    // What is bound: the pipeline, the stencil reference, group 0's slot, group 1, and the vertex and index buffers.
    let pipe: Pipe | undefined;
    let ref = -1;
    let slot = -1;
    let group: GPUBindGroup | undefined;
    let buffers: Slice | undefined;
    const pipeline = (p: Pipe): void => {
      if (pipe !== p) pass.setPipeline(this.#pipes[p]);
      pipe = p;
    };
    const set = (s: { ref: number; slot: number; group: GPUBindGroup; vb: Slice; ib: Slice; format: GPUIndexFormat }): void => {
      if (ref !== s.ref) pass.setStencilReference(s.ref);
      if (slot !== s.slot) pass.setBindGroup(0, a.g0, [a.base + s.slot * UNIFORM_STRIDE, a.bandAt]);
      if (group !== s.group) pass.setBindGroup(1, s.group);
      if (buffers !== s.vb) {
        pass.setVertexBuffer(0, s.vb.buffer, s.vb.offset, s.vb.size);
        pass.setIndexBuffer(s.ib.buffer, s.format, s.ib.offset, s.ib.size);
      }
      [ref, slot, group, buffers] = [s.ref, s.slot, s.group, s.vb];
    };
    for (const [i, op] of a.ops.entries()) {
      if ("box" in op && isEmpty(inter(op.box, a.rect))) continue;
      const at = a.at[i] ?? 0;
      if (op.k === "glyphs") {
        const glyph = a.glyphs.ops.get(op);
        if (glyph === undefined || a.glyphs.vb === undefined || a.glyphs.ib === undefined) continue;
        pipeline("glyphs");
        for (const p of glyph) {
          set({ ref: op.level, slot: at, group: p.group, vb: a.glyphs.vb, ib: a.glyphs.ib, format: "uint32" });
          pass.drawIndexed(p.count, 1, p.first);
          f.stats.draws++;
        }
        continue;
      }
      if (op.count === 0) continue; // A degenerate stencil has no triangles or buffers.
      const gpu = a.cache.gpu(op.kept, { layout: this.paintLayout, temp: f.temp });
      pipeline(op.k);
      set({ ref: op.k === "enter" ? op.level - 1 : op.level, slot: at, group: gpu.group, vb: gpu.vb, ib: gpu.ib, format: gpu.format });
      if (op.k === "image") pass.setBindGroup(2, f.groups.get(this.#g2, [f.image(op.image)]));
      pass.drawIndexed(op.count, 1, op.first);
      f.stats.draws++;
    }
    pass.end();
  }

  /** Free every target (sleep, device loss, the renderer's end). */
  destroy(): void {
    for (const t of this.#targets.values()) this.#free(t);
    this.#targets.clear();
    for (const t of this.#small.values()) {
      t.color.destroy();
      t.depth.destroy();
    }
    this.#small.clear();
  }
}
