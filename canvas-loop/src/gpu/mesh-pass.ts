// Spike (GPU-resident geometry): draw a mesh job (mesh-place.ts) into its
// layer. Each run's vertex and index buffers are uploaded once and kept while
// used; a frame writes one uniform block per draw (the placement's transform
// into the layer, the run's first depth id, its clip box) and draws them into
// a 4× multisampled colour and depth target that resolves into the layer.
// Depth falls with each shape's id across the whole pass, compared `less`: a
// shape's overlapping pieces blend once, and paint order holds.
import type { Frame } from "./frame.js";
import { timed } from "./frame.js";
import type { Job } from "./jobs.js";
import { heightOf, widthOf } from "./jobs.js";
import type { Mat } from "../scene/nodes.js";
import type { MeshRun } from "./mesh-compile.js";
import { VERTEX_BYTES } from "./mesh-compile.js";

/** What a mesh job draws: runs in paint order, each under its placement's device transform. */
export interface MeshDraws {
  readonly draws: { readonly run: MeshRun; readonly m: Mat }[];
}

const SAMPLES = 4;
const UNIFORM_STRIDE = 256;
/** Distinct depth values in one pass (depth32float holds 1 − k/2^24 exactly). */
const IDS = 2 ** 24;

const WGSL = /* wgsl */ `
struct U { lin: vec4f, tr: vec2f, size: vec2f, clip: vec4f, base: u32, hasClip: u32 }
@group(0) @binding(0) var<uniform> u: U;
struct O { @builtin(position) pos: vec4f, @location(0) color: vec4f }
@vertex fn vs(@location(0) p: vec2f, @location(1) c: u32, @location(2) id: u32) -> O {
  let d = vec2f(u.lin.x * p.x + u.lin.z * p.y + u.tr.x, u.lin.y * p.x + u.lin.w * p.y + u.tr.y);
  var o: O;
  let depth = 1.0 - f32(u.base + id + 1u) / ${IDS.toFixed(1)};
  o.pos = vec4f(d.x / u.size.x * 2.0 - 1.0, 1.0 - d.y / u.size.y * 2.0, depth, 1.0);
  o.color = unpack4x8unorm(c);
  return o;
}
@fragment fn fs(i: O) -> @location(0) vec4f {
  if (u.hasClip == 0u) { return i.color; }
  let x = max(0.0, min(i.pos.x + 0.5, u.clip.z) - max(i.pos.x - 0.5, u.clip.x));
  let y = max(0.0, min(i.pos.y + 0.5, u.clip.w) - max(i.pos.y - 0.5, u.clip.y));
  return i.color * min(x, 1.0) * min(y, 1.0);
}
`;

interface Uploaded {
  readonly vb: GPUBuffer;
  readonly ib: GPUBuffer;
  readonly count: number;
  frame: number;
}

export class MeshPass {
  readonly #device: GPUDevice;
  readonly #pipe: GPURenderPipeline;
  readonly #layout: GPUBindGroupLayout;
  readonly #runs = new Map<MeshRun, Uploaded>();
  /** Multisampled colour and depth targets by size, kept while a frame uses them. */
  readonly #targets = new Map<string, { w: number; h: number; color: GPUTexture; depth: GPUTexture; frame: number }>();
  #frame = 0;
  #enc: GPUCommandEncoder | undefined;

  constructor(device: GPUDevice) {
    this.#device = device;
    const module = device.createShaderModule({ code: WGSL });
    this.#layout = device.createBindGroupLayout({ entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: "uniform", hasDynamicOffset: true } }] });
    const over: GPUBlendComponent = { srcFactor: "one", dstFactor: "one-minus-src-alpha", operation: "add" };
    this.#pipe = device.createRenderPipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: [this.#layout] }),
      vertex: { module, entryPoint: "vs", buffers: [{ arrayStride: VERTEX_BYTES, attributes: [{ shaderLocation: 0, offset: 0, format: "float32x2" }, { shaderLocation: 1, offset: 8, format: "uint32" }, { shaderLocation: 2, offset: 12, format: "uint32" }] }] },
      fragment: { module, entryPoint: "fs", targets: [{ format: "rgba8unorm", blend: { color: over, alpha: over } }] },
      primitive: { topology: "triangle-list" },
      depthStencil: { format: "depth32float", depthWriteEnabled: true, depthCompare: "less" },
      multisample: { count: SAMPLES },
    });
  }

  /** GPU bytes held: kept run buffers and the multisampled targets. */
  get held(): { meshBuffers: number; meshTargets: number; meshRuns: number } {
    let buffers = 0;
    for (const u of this.#runs.values()) buffers += u.vb.size + u.ib.size;
    let targets = 0;
    for (const t of this.#targets.values()) targets += t.w * t.h * SAMPLES * 8;
    return { meshBuffers: buffers, meshTargets: targets, meshRuns: this.#runs.size };
  }

  /** A new frame (its first mesh job): drop what earlier frames stopped using. */
  #beginFrame(): void {
    this.#frame++;
    // A run not drawn for two seconds of frames is dropped; it uploads again if drawn.
    for (const [run, u] of this.#runs) {
      if (u.frame >= this.#frame - 120) continue;
      u.vb.destroy();
      u.ib.destroy();
      this.#runs.delete(run);
    }
    for (const [k, t] of this.#targets) {
      if (t.frame >= this.#frame - 1) continue;
      t.color.destroy();
      t.depth.destroy();
      this.#targets.delete(k);
    }
  }

  #upload(run: MeshRun): Uploaded {
    const hit = this.#runs.get(run);
    if (hit !== undefined) {
      hit.frame = this.#frame;
      return hit;
    }
    const vb = this.#device.createBuffer({ size: Math.max(16, run.vertices.byteLength), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    this.#device.queue.writeBuffer(vb, 0, run.vertices);
    const ib = this.#device.createBuffer({ size: Math.max(16, run.indices.byteLength), usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST });
    this.#device.queue.writeBuffer(ib, 0, run.indices);
    const u = { vb, ib, count: run.indices.length, frame: this.#frame };
    this.#runs.set(run, u);
    return u;
  }

  #targetsFor(w: number, h: number): { color: GPUTexture; depth: GPUTexture } {
    const key = `${String(w)}x${String(h)}`;
    const t = this.#targets.get(key);
    if (t !== undefined) {
      t.frame = this.#frame;
      return t;
    }
    const color = this.#device.createTexture({ size: [w, h], format: "rgba8unorm", sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    const depth = this.#device.createTexture({ size: [w, h], format: "depth32float", sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT });
    const made = { w, h, color, depth, frame: this.#frame };
    this.#targets.set(key, made);
    return made;
  }

  /** Draw `job`'s meshes into a layer of its size, left in `job.tex`. */
  encode(job: Job, f: Frame): void {
    if (this.#enc !== f.enc) {
      this.#enc = f.enc;
      this.#beginFrame();
    }
    f.stats.jobs++;
    const w = widthOf(job.rect);
    const h = heightOf(job.rect);
    const tex = f.pool.acquire({ w, h, format: "rgba8unorm" });
    const draws = job.mesh?.draws ?? [];
    const data = new ArrayBuffer(Math.max(1, draws.length) * UNIFORM_STRIDE);
    let base = 0;
    for (const [i, d] of draws.entries()) {
      const fv = new Float32Array(data, i * UNIFORM_STRIDE, 12);
      const uv = new Uint32Array(data, i * UNIFORM_STRIDE + 48, 2);
      const [ox, oy] = [job.rect.x0, job.rect.y0];
      fv.set([d.m[0], d.m[1], d.m[2], d.m[3], d.m[4] - ox, d.m[5] - oy, tex.width, tex.height]);
      const c = d.run.clip;
      if (c !== undefined) {
        // Axis-aligned placements only (mesh-place.ts): the clip's corners under the transform.
        const [x0, x1] = [d.m[0] * c.x0 + d.m[4] - ox, d.m[0] * c.x1 + d.m[4] - ox];
        const [y0, y1] = [d.m[3] * c.y0 + d.m[5] - oy, d.m[3] * c.y1 + d.m[5] - oy];
        fv.set([Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)], 8);
      }
      uv.set([base, c === undefined ? 0 : 1]);
      base += d.run.shapes;
    }
    const uni = this.#device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    this.#device.queue.writeBuffer(uni, 0, data);
    f.temp.push(uni);
    const group = this.#device.createBindGroup({ layout: this.#layout, entries: [{ binding: 0, resource: { buffer: uni, size: 64 } }] });
    const t = this.#targetsFor(tex.width, tex.height);
    f.stats.passes++;
    const pass = f.enc.beginRenderPass({
      colorAttachments: [{ view: t.color.createView(), resolveTarget: tex.createView(), loadOp: "clear", clearValue: [0, 0, 0, 0], storeOp: "discard" }],
      depthStencilAttachment: { view: t.depth.createView(), depthLoadOp: "clear", depthClearValue: 1, depthStoreOp: "discard" },
      ...timed(f, "raster"),
    });
    pass.setPipeline(this.#pipe);
    for (const [i, d] of draws.entries()) {
      const u = this.#upload(d.run);
      pass.setBindGroup(0, group, [i * UNIFORM_STRIDE]);
      pass.setVertexBuffer(0, u.vb);
      pass.setIndexBuffer(u.ib, "uint32");
      pass.drawIndexed(u.count);
      f.stats.draws++;
    }
    pass.end();
    job.tex = tex;
  }

  /** Free every buffer and target (sleep, or the renderer's end). */
  destroy(): void {
    for (const u of this.#runs.values()) {
      u.vb.destroy();
      u.ib.destroy();
    }
    this.#runs.clear();
    for (const t of this.#targets.values()) {
      t.color.destroy();
      t.depth.destroy();
    }
    this.#targets.clear();
  }
}
