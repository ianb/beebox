// The renderer's mesh path, in one place (plan canvas-loop-zoom-and-tile-cost,
// Track 4): the kept chunks (mesh-cache.ts), the pass that draws batches
// (mesh-pass.ts), and a placer per frame (mesh-place.ts). Off (`meshes:
// false`), every picture takes the tile path, for tests of that path.
import type { ColorParser } from "../scene/colors.js";
import type { Frame } from "./frame.js";
import type { Job } from "./jobs.js";
import { MeshCache } from "./mesh-cache.js";
import { MeshPass } from "./mesh-pass.js";
import { MeshPlacer } from "./mesh-place.js";

export class Meshes {
  readonly #pass: MeshPass;
  readonly #cache: MeshCache;
  readonly #on: boolean;
  #placer: MeshPlacer | undefined;
  #drew = false;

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
  beginFrame(colors: ColorParser): MeshPlacer | undefined {
    this.#cache.beginFrame();
    this.#drew = false;
    this.#placer = this.#on ? new MeshPlacer({ cache: this.#cache, colors }) : undefined;
    return this.#placer;
  }

  /** The frame's counts: placements drawn from meshes, chunks compiled, bytes uploaded. */
  get stats(): { placements: number; compiled: number; uploaded: number } {
    return { placements: this.#placer?.stats.placements ?? 0, compiled: this.#cache.compiled, uploaded: this.#cache.uploaded };
  }

  /** Encode `job` when it is a mesh batch; false for any other job. */
  encode(...[job, f]: [Job, Frame]): boolean {
    if (job.mesh === undefined) return false;
    this.#drew = true;
    this.#pass.encode(job, { f, cache: this.#cache });
    return true;
  }

  /** After the frame's jobs: a frame with no batch keeps no multisampled targets. */
  endFrame(): void {
    if (!this.#drew) this.#pass.destroy();
  }

  /** Free GPU buffers and targets (sleep, loss); with `keepCpu` compiled chunks stay. */
  release(options?: { keepCpu?: boolean }): void {
    this.#pass.destroy();
    this.#cache.release(options);
  }
}
