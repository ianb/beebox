// Compiled mesh chunks (mesh-compile.ts), kept by the identity of their run
// array and their flattening step, and their GPU buffers, uploaded when
// first drawn. A chunk is a pure function of its nodes and step, so a frame
// drawn from kept chunks, from fresh ones (`caches: false`: compiled and
// uploaded every frame, freed after) or after a release gives the same bytes.
// A kept chunk's CPU arrays are freed once the frame that uploaded it has
// validated. A failed frame drops its uploads and new command-only chunks
// so the next one compiles them again. GPU buffers and CPU arrays (including
// chunks compiled only to test eligibility) each get six views' worth, at most
// 128 MB (view-budget.ts). Past either budget, drop the least recently drawn
// chunks that were not drawn in the last frame.
import type { ColorParser } from "../scene/colors.js";
import type { Geom, SceneNode } from "../scene/nodes.js";
import { GpuRenderError } from "../scene/errors.js";
import type { Slice } from "./arena.js";
import type { Chunk } from "./mesh-builder.js";
import type { ClipMemo } from "./mesh-geometry.js";
import { clipChunk, compileChunk } from "./mesh-compile.js";
import { viewBudget } from "./view-budget.js";

const CEILING = 128 * 1024 * 1024;
// Command-only chunks hold nodes but never count against either byte budget.
// Allow a short trip away and back, as for mesh targets (mesh-pass.ts).
const KEEP_COMMANDS = 120;

export interface MeshGpu {
  /** Each a whole buffer of its own, as a slice (arena.ts) so a chunk and a frame's glyphs bind alike. */
  readonly vb: Slice;
  readonly ib: Slice;
  readonly format: GPUIndexFormat;
  readonly group: GPUBindGroup;
  readonly bytes: number;
  /** Every buffer, the paint table's and stops' included. */
  readonly buffers: readonly GPUBuffer[];
}

/** A chunk at one step, its GPU buffers once uploaded, and when it was last drawn. */
export interface Kept {
  readonly chunk: Chunk;
  gpu: MeshGpu | undefined;
  frame: number;
}

// Runs and scope clips each own a table of compiled flattening steps.
// The LRU needs the table for eviction, but need not keep its key alive.
type Steps = Map<number, Kept>;
interface Location {
  readonly steps: Steps;
  readonly step: number;
}

export class MeshCache {
  readonly #device: GPUDevice;
  readonly #enabled: boolean;
  readonly clips: ClipMemo | undefined;
  readonly #byRun = new WeakMap<readonly SceneNode[], Steps>();
  readonly #clips = new WeakMap<readonly Geom[], Steps>();
  /** Every kept chunk, least recently drawn first. */
  readonly #lru = new Map<Kept, Location>();
  #frame = 0;
  /** Chunks awaiting frame validation: new uploads and new command-only chunks, which have no upload. */
  #pending: Kept[] = [];
  /** This frame: chunks compiled and bytes uploaded. */
  compiled = 0;
  uploaded = 0;

  constructor(device: GPUDevice, enabled: boolean) {
    this.#device = device;
    this.#enabled = enabled;
    this.clips = enabled ? { last: undefined } : undefined;
  }

  get held(): { meshBuffers: number; meshCpu: number; meshChunks: number } {
    let gpu = 0;
    const clip = this.clips?.last;
    let cpu = clip === undefined ? 0 : (clip.pts.length + clip.idx.length) * 8;
    for (const k of this.#lru.keys()) {
      gpu += k.gpu?.bytes ?? 0;
      cpu += k.chunk.cpu === undefined ? 0 : k.chunk.bytes;
    }
    return { meshBuffers: gpu, meshCpu: cpu, meshChunks: this.#lru.size };
  }

  /** Drop stale commands and trim to the budgets in LRU order, keeping what the last frame drew. */
  beginFrame(view: { readonly w: number; readonly h: number }): void {
    const budget = viewBudget(view, CEILING);
    this.#frame++;
    this.compiled = 0;
    this.uploaded = 0;
    let { meshBuffers: gpu, meshCpu: cpu } = this.held;
    for (const [k, where] of this.#lru) {
      if (k.frame >= this.#frame - 1) break;
      if (gpu <= budget && cpu <= budget) {
        if (k.frame >= this.#frame - KEEP_COMMANDS) break;
        if (k.chunk.indexCount > 0) continue;
      }
      gpu -= k.gpu?.bytes ?? 0;
      cpu -= k.chunk.cpu === undefined ? 0 : k.chunk.bytes;
      this.#drop(k, where);
    }
  }

  /** Free upload arrays on success. On failure discard all pending chunks so the next frame recompiles them. */
  endFrame(ok: boolean): void {
    for (const k of this.#pending) {
      const where = this.#lru.get(k);
      if (where === undefined) continue;
      if (ok) k.chunk.cpu = undefined;
      else this.#drop(k, where);
    }
    this.#pending = [];
  }

  #drop(...[k, where]: [Kept, Location]): void {
    for (const b of k.gpu?.buffers ?? []) b.destroy();
    k.gpu = undefined;
    where.steps.delete(where.step);
    this.#lru.delete(k);
  }

  /** The chunk of `nodes` at `step`, compiled if not kept. */
  chunk(...[nodes, a]: [readonly SceneNode[], { step: number; colors: ColorParser }]): Kept {
    if (!this.#enabled) {
      this.compiled++;
      return { chunk: compileChunk(nodes, a), gpu: undefined, frame: this.#frame };
    }
    let steps = this.#byRun.get(nodes);
    if (steps === undefined) {
      steps = new Map();
      this.#byRun.set(nodes, steps);
    }
    const hit = steps.get(a.step);
    if (hit !== undefined) {
      this.touch(hit);
      return hit;
    }
    this.compiled++;
    return this.#keep(compileChunk(nodes, { ...a, clips: this.clips }), { steps, step: a.step });
  }

  #keep(...[chunk, where]: [Chunk, Location]): Kept {
    const kept: Kept = { chunk, gpu: undefined, frame: this.#frame };
    where.steps.set(where.step, kept);
    this.#lru.set(kept, where);
    if (chunk.indexCount === 0) this.#pending.push(kept);
    return kept;
  }

  /** Mark `k` drawn this frame, as a hit does (a kept still layer drawn from it, placement-cache.ts). */
  touch(k: Kept): void {
    const where = this.#lru.get(k);
    k.frame = this.#frame;
    if (where === undefined) return;
    this.#lru.delete(k);
    this.#lru.set(k, where);
  }

  /** A scope clip's stencil triangles at `step`, kept like a chunk; undefined if a member cannot be triangulated. */
  clip(...[shapes, a]: [readonly Geom[], { step: number; colors: ColorParser }]): Kept | undefined {
    if (!this.#enabled) {
      const chunk = clipChunk(shapes, a);
      return chunk === undefined ? undefined : { chunk, gpu: undefined, frame: this.#frame };
    }
    let steps = this.#clips.get(shapes);
    if (steps === undefined) {
      steps = new Map();
      this.#clips.set(shapes, steps);
    }
    const hit = steps.get(a.step);
    if (hit !== undefined) {
      this.touch(hit);
      return hit;
    }
    const chunk = clipChunk(shapes, { ...a, clips: this.clips });
    return chunk === undefined ? undefined : this.#keep(chunk, { steps, step: a.step });
  }

  /** `k`'s GPU buffers, uploaded if not yet; a chunk not kept (caches off) is freed with the frame (`temp`). */
  gpu(...[k, a]: [Kept, { layout: GPUBindGroupLayout; temp: GPUBuffer[] }]): MeshGpu {
    if (k.gpu !== undefined) return k.gpu;
    const c = k.chunk.cpu;
    // Only indexed chunks reach here. A release that drops their buffers drops the chunk too.
    if (c === undefined) throw new GpuRenderError({ detail: "a kept mesh chunk without buffers has no arrays left to upload" });
    const make = (data: ArrayBufferView<ArrayBuffer> | ArrayBuffer, usage: number): GPUBuffer => {
      const size = Math.max(16, Math.ceil(data.byteLength / 4) * 4);
      const buf = this.#device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST });
      // A write is whole 4-byte words: an odd count of 16-bit indices is padded.
      const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
      const padded = bytes.byteLength % 4 === 0 ? bytes : (() => {
        const p = new Uint8Array(Math.ceil(bytes.byteLength / 4) * 4);
        p.set(bytes);
        return p;
      })();
      if (padded.byteLength > 0) this.#device.queue.writeBuffer(buf, 0, padded);
      return buf;
    };
    const vb = make(c.vertices, GPUBufferUsage.VERTEX);
    const ib = make(c.indices, GPUBufferUsage.INDEX);
    const paints = make(c.paints, GPUBufferUsage.STORAGE);
    const stops = make(c.stops, GPUBufferUsage.STORAGE);
    const group = this.#device.createBindGroup({ layout: a.layout, entries: [{ binding: 0, resource: { buffer: paints } }, { binding: 1, resource: { buffer: stops } }] });
    const bytes = vb.size + ib.size + paints.size + stops.size;
    this.uploaded += bytes;
    const gpu = { vb: { buffer: vb, offset: 0, size: vb.size }, ib: { buffer: ib, offset: 0, size: ib.size }, format: c.indices instanceof Uint16Array ? "uint16" as const : "uint32" as const, group, bytes, buffers: [vb, ib, paints, stops] };
    // A chunk not kept (caches off, a background) is uploaded once for its frame and freed once the frame is submitted.
    if (!this.#enabled || !this.#lru.has(k)) a.temp.push(...gpu.buffers);
    else this.#pending.push(k);
    k.gpu = gpu;
    return gpu;
  }

  /**
   * Free every GPU buffer (sleep, device loss), and the chunks that held them: their arrays are gone, and a chunk is
   * compiled again from its nodes. With `keepCpu` only chunks still holding upload arrays stay.
   */
  release(options?: { keepCpu?: boolean }): void {
    this.#pending = [];
    for (const [k, where] of [...this.#lru]) if (options?.keepCpu !== true || k.gpu !== undefined || k.chunk.cpu === undefined) this.#drop(k, where);
    if (options?.keepCpu !== true && this.clips !== undefined) this.clips.last = undefined;
  }
}

