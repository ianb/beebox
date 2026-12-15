// The renderer's mesh path, in one place (plan dapple-zoom-and-tile-cost,
// Track 4): the kept chunks (mesh-cache.ts), the pass that draws batches
// (mesh-pass.ts), and a placer per frame (mesh-place.ts). Off (`meshes:
// false`), every symbol takes the tile path, for tests of that path.
import type { ColorParser } from "../scene/colors.js";
import type { Frame, MeshDestination } from "./frame.js";
import type { Job } from "./jobs.js";
import type { GlyphCache, GlyphCell } from "./glyphs.js";
import { MeshCache } from "./mesh-cache.js";
import { MeshPass } from "./mesh-pass.js";
import type { RasterCache } from "./rasters.js";
import type { ImageCache } from "./images.js";
import { MeshPlacer } from "./mesh-place.js";
import type { PlacerMemo } from "./placement-cache.js";
import { placerMemo } from "./placement-cache.js";

export class Meshes {
  readonly #pass: MeshPass;
  readonly #cache: MeshCache;
  readonly #on: boolean;
  #placer: MeshPlacer | undefined;
  /** What placers keep between frames (mesh-place.ts). */
  #memo: PlacerMemo = placerMemo();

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
  beginFrame(...[colors, glyphs, kept]: [ColorParser, GlyphCache, { rasters: RasterCache; images: ImageCache; view: { w: number; h: number } }]): MeshPlacer | undefined {
    this.#cache.beginFrame(kept.view);
    this.#pass.beginFrame();
    this.#memo.still.beginFrame(kept.rasters);
    this.#placer = this.#on ? new MeshPlacer({ cache: this.#cache, colors, glyphs, memo: this.#memo, ...kept }) : undefined;
    return this.#placer;
  }

  /** Glyph cells this frame's batches draw, to pack with the frame's own. */
  get cells(): readonly GlyphCell[] {
    return [...(this.#placer?.cells ?? [])];
  }

  /** The frame's counts: placements drawn from meshes (`still` of them from kept layers, placement-cache.ts), chunks compiled, bytes uploaded. */
  get stats(): { placements: number; still: number; compiled: number; uploaded: number } {
    return { placements: this.#placer?.stats.placements ?? 0, still: this.#placer?.stats.still ?? 0, compiled: this.#cache.compiled, uploaded: this.#cache.uploaded };
  }

  /** Draw mesh batch `job` over `into.tex`, in its place among that layer's items (draws.ts). */
  inline(...[job, into]: [Job, MeshDestination & { f: Frame }]): void {
    this.#pass.encodeInto(job, { ...into, cache: this.#cache });
  }

  /** The frame ended, validated (`ok`) or not: see `MeshCache.endFrame`. */
  endFrame(ok: boolean): void {
    this.#cache.endFrame(ok);
  }

  /** Free GPU buffers and targets (sleep, loss), and the chunks uploaded; with `keepCpu` chunks never uploaded stay. */
  release(options?: { keepCpu?: boolean }): void {
    // The frame's placer and the kept text layouts hold glyph cells whose bitmaps a release frees.
    this.#placer = undefined;
    this.#memo = placerMemo();
    this.#pass.destroy();
    this.#cache.release(options);
  }
}
