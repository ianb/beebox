// Draw a mesh batch (mesh-place.ts) into its layer: one render pass with 4×
// multisampled colour and depth-stencil, cleared and resolved in targets
// kept by size (rounded up to 512 px), then copied into the batch's pooled
// layer. Ops run in paint order: shape draws compare the
// stencil equal to their clip level and depth `less` (shader-mesh.ts);
// entering a clip at level k increments where the stencil is k − 1 (so the
// members of a union count once), leaving decrements where it is k; neither
// writes colour or depth.
import type { Frame } from "./frame.js";
import { timed } from "./frame.js";
import type { Job } from "./jobs.js";
import { heightOf, widthOf } from "./jobs.js";
import type { Mat, PixelsVersion } from "../scene/nodes.js";
import { VERTEX_FLOATS } from "./mesh-builder.js";
import type { Kept, MeshCache } from "./mesh-cache.js";
import { MESH_WGSL } from "./shader-mesh.js";

/** One step of a batch: draw triangles of a kept chunk under `m` (chunk coordinates → canvas device px), or enter or leave a clip. */
export type Op =
  | { readonly k: "draw"; readonly kept: Kept; readonly first: number; readonly count: number; readonly m: Mat; readonly base: number; readonly level: number }
  | { readonly k: "image"; readonly kept: Kept; readonly first: number; readonly count: number; readonly m: Mat; readonly base: number; readonly level: number; readonly image: PixelsVersion }
  | { readonly k: "enter" | "leave"; readonly kept: Kept; readonly first: number; readonly count: number; readonly m: Mat; readonly level: number };

/** A mesh job's batch: its ops in paint order. */
export interface MeshDraws {
  readonly ops: Op[];
}

const SAMPLES = 4;
/** Multisampled targets are sized in steps of this many px. */
const BUCKET = 512;
/** Frames a target is kept unused (two seconds at 60 frames/s). */
const KEEP_FRAMES = 120;
/** Bytes of multisampled targets kept between frames (a frame that needs more keeps more for itself). */
const TARGET_BUDGET = 256 * 1024 * 1024;

interface Targets {
  readonly w: number;
  readonly h: number;
  readonly color: GPUTexture;
  readonly depth: GPUTexture;
  /** The single-sampled resolve, copied into each batch's own layer. */
  readonly resolve: GPUTexture;
  frame: number;
}
const UNIFORM_STRIDE = 256;

type Pipe = "draw" | "image" | "enter" | "leave";

export class MeshPass {
  readonly #device: GPUDevice;
  readonly #pipes: Readonly<Record<Pipe, GPURenderPipeline>>;
  readonly #g0: GPUBindGroupLayout;
  readonly #g2: GPUBindGroupLayout;
  /** The paint table's layout (group 1), for the cache's bind groups. */
  readonly paintLayout: GPUBindGroupLayout;
  /** Multisampled colour and depth-stencil targets by size, kept while frames use them. */
  readonly #targets = new Map<string, Targets>();
  #frame = 0;

  constructor(device: GPUDevice) {
    this.#device = device;
    const module = device.createShaderModule({ code: MESH_WGSL });
    const vis = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    this.#g0 = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: vis, buffer: { type: "uniform", hasDynamicOffset: true } }] });
    this.paintLayout = device.createBindGroupLayout({ entries: [0, 1].map((binding) => ({ binding, visibility: vis, buffer: { type: "read-only-storage" as const } })) });
    this.#g2 = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: "unfilterable-float" } }] });
    const over: GPUBlendComponent = { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" };
    const vertex: GPUVertexState = {
      module,
      entryPoint: "vs",
      buffers: [{ arrayStride: VERTEX_FLOATS * 4, attributes: [{ shaderLocation: 0, offset: 0, format: "float32x2" }, { shaderLocation: 1, offset: 8, format: "float32x2" }, { shaderLocation: 2, offset: 16, format: "uint32" }, { shaderLocation: 3, offset: 20, format: "uint32" }] }],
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
    };
  }

  /** Bytes of the multisampled targets kept. */
  get targetBytes(): number {
    let n = 0;
    for (const t of this.#targets.values()) n += t.w * t.h * (SAMPLES * 8 + 4);
    return n;
  }

  /** A new frame (every renderer frame): drop targets unused for two seconds of frames. */
  beginFrame(): void {
    this.#frame++;
    for (const [k, t] of this.#targets) {
      if (t.frame >= this.#frame - KEEP_FRAMES) continue;
      for (const x of [t.color, t.depth, t.resolve]) x.destroy();
      this.#targets.delete(k);
    }
  }

  /** Targets for a layer of `w` × `h`: sizes rounded up to `BUCKET`, so a few are kept and reused frame after frame. */
  #targetsFor(...[lw, lh]: [number, number]): Targets {
    const [w, h] = [Math.max(BUCKET, Math.ceil(lw / BUCKET) * BUCKET), Math.max(BUCKET, Math.ceil(lh / BUCKET) * BUCKET)];
    // A kept target at least this size and at most twice its area serves too: a zoom step that changes the layers'
    // sizes reuses what is kept instead of allocating.
    let t: Targets | undefined;
    for (const c of this.#targets.values()) if (c.w >= w && c.h >= h && c.w * c.h <= 2 * w * h && (t === undefined || c.w * c.h < t.w * t.h)) t = c;
    if (t !== undefined) {
      t.frame = this.#frame;
      return t;
    }
    const key = `${String(w)}x${String(h)}`;
    // Past the targets' budget, those not used this frame go first, least recently used first.
    const bytes = (x: { w: number; h: number }): number => x.w * x.h * (SAMPLES * 8 + 4);
    let held = this.targetBytes + bytes({ w, h });
    for (const [k, old] of [...this.#targets].toSorted((p, q) => p[1].frame - q[1].frame)) {
      if (held <= TARGET_BUDGET || old.frame >= this.#frame) break;
      held -= bytes(old);
      for (const x of [old.color, old.depth, old.resolve]) x.destroy();
      this.#targets.delete(k);
    }
    const color = this.#device.createTexture({ size: [w, h], format: "rgba8unorm", sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    const depth = this.#device.createTexture({ size: [w, h], format: "depth24plus-stencil8", sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    const resolve = this.#device.createTexture({ size: [w, h], format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC });
    const made = { w, h, color, depth, resolve, frame: this.#frame };
    this.#targets.set(key, made);
    return made;
  }

  /** Draw `job`'s batch into a layer of its size, left in `job.tex`. */
  encode(...[job, a]: [Job, { f: Frame; cache: MeshCache }]): void {
    const { f } = a;
    f.stats.jobs++;
    const [w, h] = [widthOf(job.rect), heightOf(job.rect)];
    const tex = f.pool.acquire({ w, h, format: "rgba8unorm" });
    const t = this.#targetsFor(w, h);
    const ops = job.mesh?.ops ?? [];
    const data = new ArrayBuffer(Math.max(1, ops.length) * UNIFORM_STRIDE);
    for (const [i, op] of ops.entries()) {
      const m = op.m;
      new Float32Array(data, i * UNIFORM_STRIDE, 8).set([m[0], m[1], m[2], m[3], m[4] - job.rect.x0, m[5] - job.rect.y0, w, h]);
      new Uint32Array(data, i * UNIFORM_STRIDE + 32, 1).set([op.k === "draw" || op.k === "image" ? op.base : 0]);
    }
    const uni = this.#device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.#device.queue.writeBuffer(uni, 0, data);
    f.temp.push(uni);
    const g0 = this.#device.createBindGroup({ layout: this.#g0, entries: [{ binding: 0, resource: { buffer: uni, size: 48 } }] });
    f.stats.passes++;
    const pass = f.enc.beginRenderPass({
      colorAttachments: [{ view: t.color.createView(), resolveTarget: t.resolve.createView(), loadOp: "clear", clearValue: [0, 0, 0, 0], storeOp: "discard" }],
      depthStencilAttachment: { view: t.depth.createView(), depthLoadOp: "clear", depthClearValue: 1, depthStoreOp: "discard", stencilLoadOp: "clear", stencilClearValue: 0, stencilStoreOp: "discard" },
      ...timed(f, "raster"),
    });
    // The layer's own size, whatever target serves it, so a vertex lands on the same sub-pixel position every time.
    pass.setViewport(0, 0, w, h, 0, 1);
    let pipe: Pipe | undefined;
    for (const [i, op] of ops.entries()) {
      const gpu = a.cache.gpu(op.kept, { layout: this.paintLayout, temp: f.temp });
      if (pipe !== op.k) {
        pipe = op.k;
        pass.setPipeline(this.#pipes[op.k]);
      }
      pass.setStencilReference(op.k === "enter" ? op.level - 1 : op.level);
      pass.setBindGroup(0, g0, [i * UNIFORM_STRIDE]);
      pass.setBindGroup(1, gpu.group);
      if (op.k === "image") pass.setBindGroup(2, this.#device.createBindGroup({ layout: this.#g2, entries: [{ binding: 0, resource: f.image(op.image).createView() }] }));
      pass.setVertexBuffer(0, gpu.vb);
      pass.setIndexBuffer(gpu.ib, "uint32");
      pass.drawIndexed(op.count, 1, op.first);
      f.stats.draws++;
    }
    pass.end();
    // The resolved layer moves from the kept bucket-sized texture into the job's own.
    f.enc.copyTextureToTexture({ texture: t.resolve }, { texture: tex }, [w, h]);
    f.stats.copies++;
    job.tex = tex;
  }

  /** Free every target (sleep, device loss, the renderer's end). */
  destroy(): void {
    for (const t of this.#targets.values()) for (const x of [t.color, t.depth, t.resolve]) x.destroy();
    this.#targets.clear();
  }
}
