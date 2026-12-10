// Compiled mesh chunks (mesh-compile.ts), kept by the identity of their node
// sequence and their flattening step, and their GPU buffers, uploaded when
// first drawn. A chunk is a pure function of its nodes and step, so a frame
// drawn from kept chunks, from fresh ones (`caches: false`: compiled and
// uploaded every frame, freed after) or after a release gives the same bytes.
// A kept chunk's CPU arrays are freed once the frame that uploaded it has
// validated; a frame that fails drops every chunk it uploaded, so the next one
// compiles them again. Past the budget (view-budget.ts: six views' worth, at
// most 128 MB) of GPU buffers or of CPU arrays (chunks not yet uploaded, such
// as those compiled only to test eligibility) the least recently drawn chunks
// not drawn in the last frame are dropped.
import type { ColorParser } from "../scene/colors.js";
import type { Geom, SceneNode } from "../scene/nodes.js";
import { GpuRenderError } from "../scene/errors.js";
import type { Slice } from "./arena.js";
import type { Chunk } from "./mesh-builder.js";
import { clipChunk, compileChunk } from "./mesh-compile.js";
import { viewBudget } from "./view-budget.js";

const CEILING = 128 * 1024 * 1024;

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

interface Slot {
  readonly nodes: readonly SceneNode[];
  readonly steps: Map<number, Kept>;
}

export class MeshCache {
  readonly #device: GPUDevice;
  readonly #enabled: boolean;
  #byFirst = new WeakMap<SceneNode, Slot[]>();
  /** Every kept chunk, least recently drawn first. */
  readonly #lru = new Map<Kept, { slot: Slot; step: number }>();
  #frame = 0;
  /** Kept chunks uploaded this frame: their arrays are freed when it validates (`endFrame`). */
  #uploadedNow: Kept[] = [];
  /** This frame: chunks compiled and bytes uploaded. */
  compiled = 0;
  uploaded = 0;

  constructor(device: GPUDevice, enabled: boolean) {
    this.#device = device;
    this.#enabled = enabled;
  }

  get held(): { meshBuffers: number; meshCpu: number; meshChunks: number } {
    let gpu = 0;
    let cpu = 0;
    for (const k of this.#lru.keys()) {
      gpu += k.gpu?.bytes ?? 0;
      cpu += k.chunk.cpu === undefined ? 0 : k.chunk.bytes;
    }
    return { meshBuffers: gpu, meshCpu: cpu, meshChunks: this.#lru.size };
  }

  /** A new frame on a view of `view` device px: drop what is past the budgets, least recently drawn first, never what the last frame drew. */
  beginFrame(view: { readonly w: number; readonly h: number }): void {
    const budget = viewBudget(view, CEILING);
    this.#frame++;
    this.compiled = 0;
    this.uploaded = 0;
    let { meshBuffers: gpu, meshCpu: cpu } = this.held;
    for (const [k, where] of this.#lru) {
      if (gpu <= budget && cpu <= budget) break;
      if (k.frame >= this.#frame - 1) continue;
      gpu -= k.gpu?.bytes ?? 0;
      cpu -= k.chunk.cpu === undefined ? 0 : k.chunk.bytes;
      this.#drop(k, where);
    }
  }

  /** The frame ended: when it validated (`ok`), chunks it uploaded free their arrays; else they are dropped, to be compiled again. */
  endFrame(ok: boolean): void {
    for (const k of this.#uploadedNow) {
      const where = this.#lru.get(k);
      if (where === undefined) continue;
      if (ok) k.chunk.cpu = undefined;
      else this.#drop(k, where);
    }
    this.#uploadedNow = [];
  }

  #drop(...[k, where]: [Kept, { slot: Slot; step: number }]): void {
    for (const b of k.gpu?.buffers ?? []) b.destroy();
    k.gpu = undefined;
    where.slot.steps.delete(where.step);
    this.#lru.delete(k);
    // An empty slot holds its node sequence for nothing: drop it from its first node's list.
    const first = where.slot.nodes[0];
    if (where.slot.steps.size === 0 && first !== undefined) {
      const slots = (this.#byFirst.get(first) ?? []).filter((s) => s !== where.slot);
      if (slots.length > 0) this.#byFirst.set(first, slots);
      else this.#byFirst.delete(first);
    }
  }

  /** The chunk of `nodes` at `step`, compiled if not kept. */
  chunk(...[nodes, a]: [readonly SceneNode[], { step: number; colors: ColorParser }]): Kept {
    if (!this.#enabled) {
      this.compiled++;
      return { chunk: compileChunk(nodes, a), gpu: undefined, frame: this.#frame };
    }
    const first = nodes[0];
    if (first === undefined) return { chunk: compileChunk(nodes, a), gpu: undefined, frame: this.#frame };
    const slots = this.#byFirst.get(first) ?? [];
    this.#byFirst.set(first, slots);
    let slot = slots.find((s) => s.nodes.length === nodes.length && s.nodes.every((n, i) => n === nodes[i]));
    if (slot === undefined) {
      slot = { nodes, steps: new Map() };
      slots.push(slot);
    }
    const hit = slot.steps.get(a.step);
    if (hit !== undefined) {
      hit.frame = this.#frame;
      this.#lru.delete(hit);
      this.#lru.set(hit, { slot, step: a.step });
      return hit;
    }
    this.compiled++;
    const kept: Kept = { chunk: compileChunk(nodes, a), gpu: undefined, frame: this.#frame };
    slot.steps.set(a.step, kept);
    this.#lru.set(kept, { slot, step: a.step });
    return kept;
  }

  /** Mark `k` drawn this frame, as a hit does (a kept still layer drawn from it, mesh-still.ts). */
  touch(k: Kept): void {
    const where = this.#lru.get(k);
    k.frame = this.#frame;
    if (where === undefined) return;
    this.#lru.delete(k);
    this.#lru.set(k, where);
  }

  readonly #clips = new WeakMap<readonly Geom[], Slot>();

  /** A scope clip's stencil triangles at `step`, kept like a chunk; undefined unless every member is one simple ring. */
  clip(...[shapes, a]: [readonly Geom[], { step: number; colors: ColorParser }]): Kept | undefined {
    if (!this.#enabled) {
      const chunk = clipChunk(shapes, a);
      return chunk === undefined ? undefined : { chunk, gpu: undefined, frame: this.#frame };
    }
    const slot = this.#clips.get(shapes) ?? { nodes: [], steps: new Map<number, Kept>() };
    this.#clips.set(shapes, slot);
    const hit = slot.steps.get(a.step);
    if (hit !== undefined) {
      hit.frame = this.#frame;
      return hit;
    }
    const chunk = clipChunk(shapes, a);
    if (chunk === undefined) return undefined;
    const kept: Kept = { chunk, gpu: undefined, frame: this.#frame };
    slot.steps.set(a.step, kept);
    this.#lru.set(kept, { slot, step: a.step });
    return kept;
  }

  /** `k`'s GPU buffers, uploaded if not yet; a chunk not kept (caches off) is freed with the frame (`temp`). */
  gpu(...[k, a]: [Kept, { layout: GPUBindGroupLayout; temp: GPUBuffer[] }]): MeshGpu {
    if (k.gpu !== undefined) return k.gpu;
    const c = k.chunk.cpu;
    // A chunk frees its arrays only with buffers in place; a release that drops the buffers drops the chunk too.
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
    else this.#uploadedNow.push(k);
    k.gpu = gpu;
    return gpu;
  }

  /**
   * Free every GPU buffer (sleep, device loss), and the chunks that held them: their arrays are gone, and a chunk is
   * compiled again from its nodes. With `keepCpu` the chunks never uploaded (still holding arrays) stay.
   */
  release(options?: { keepCpu?: boolean }): void {
    this.#uploadedNow = [];
    for (const [k, where] of [...this.#lru]) if (options?.keepCpu !== true || k.gpu !== undefined || k.chunk.cpu === undefined) this.#drop(k, where);
    if (options?.keepCpu !== true) this.#byFirst = new WeakMap();
  }
}

