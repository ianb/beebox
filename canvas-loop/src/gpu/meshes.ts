// The renderer's mesh path, in one place (plan canvas-loop-zoom-and-tile-cost,
// Track 4): the kept chunks (mesh-cache.ts), the pass that draws batches
// (mesh-pass.ts), and a placer per frame (mesh-place.ts). Off (`meshes:
// false`), every picture takes the tile path, for tests of that path.
import type { ColorParser } from "../scene/colors.js";
import type { Frame } from "./frame.js";
import type { Job, R } from "./jobs.js";
import type { GlyphCache, GlyphCell } from "./glyphs.js";
import { MeshCache } from "./mesh-cache.js";
import { MeshPass } from "./mesh-pass.js";
import { MeshPlacer } from "./mesh-place.js";

export class Meshes {
  readonly #pass: MeshPass;
  readonly #cache: MeshCache;
  readonly #on: boolean;
  #placer: MeshPlacer | undefined;

  constructor(...[device, a]: [GPUDevice, { on: boolean; caches: boolean }]) {
    this.#pass = new MeshPass(device);
    this.#cache = new MeshCache(device, a.caches);
    this.#on = a.on;
  }

  /** GPU and CPU bytes the path keeps. */
  get held(): { meshBuffers: number; meshTargets: number; meshCpu: number; meshChunks: number } {
    return { ...this.#cache.held, meshTargets: this.#pass.targetBytes };
  }

  /** This frame's placer, or undefined when the path is off. */
  beginFrame(...[colors, glyphs]: [ColorParser, GlyphCache]): MeshPlacer | undefined {
    this.#cache.beginFrame();
    this.#pass.beginFrame();
    this.#placer = this.#on ? new MeshPlacer({ cache: this.#cache, colors, glyphs }) : undefined;
    return this.#placer;
  }

  /** Glyph cells this frame's batches draw, to pack with the frame's own. */
  get cells(): readonly GlyphCell[] {
    return [...(this.#placer?.cells ?? [])];
  }

  /** The frame's counts: placements drawn from meshes, chunks compiled, bytes uploaded. */
  get stats(): { placements: number; compiled: number; uploaded: number } {
    return { placements: this.#placer?.stats.placements ?? 0, compiled: this.#cache.compiled, uploaded: this.#cache.uploaded };
  }

  /** Draw mesh batch `job` over `into.tex`, in its place among that layer's items (draws.ts). */
  inline(...[job, into]: [Job, { f: Frame; tex: GPUTexture; rect: R }]): void {
    this.#pass.encodeInto(job, { ...into, cache: this.#cache });
  }

  /** Free GPU buffers and targets (sleep, loss); with `keepCpu` compiled chunks stay. */
  release(options?: { keepCpu?: boolean }): void {
    // The frame's placer holds glyph cells whose bitmaps a release frees.
    this.#placer = undefined;
    this.#pass.destroy();
    this.#cache.release(options);
  }
}
