// `pixels` images on the GPU: one texture per version, premultiplied, uploaded
// when first drawn and kept while frames keep drawing it, or while a kept
// still layer drawn from it is reused (mesh-still.ts). A decoded image file
// (an asset version, made once for the run) keeps its texture when not drawn.
// Either goes once unsampled for `IDLE_FRAMES` rendered frames or `IDLE_MS`
// (headless renders only captured frames), a reused still layer not counting
// as a sample, and is uploaded again from the pixels its version holds when
// next drawn (plan:canvas-loop-memory, Track 7).
import type { PixelsVersion } from "../scene/nodes.js";

const IDLE_FRAMES = 120;
const IDLE_MS = 10_000;

export class ImageCache {
  readonly #device: GPUDevice;
  /** Each texture, the frame and time it was last sampled, and the last frame a still layer held it. */
  readonly #tex = new Map<PixelsVersion, { tex: GPUTexture; frame: number; at: number; held: number }>();
  readonly #now: () => number;
  #frame = 0;

  /** `now` (tests): the wall clock in ms, `performance.now` by default. */
  constructor(...[device, options]: [GPUDevice, { now?: () => number }?]) {
    this.#device = device;
    this.#now = options?.now ?? (() => performance.now());
  }

  /** After a frame: free the images it neither drew nor held (assets aside), and those unsampled for long. */
  endFrame(): void {
    const now = this.#now();
    for (const [v, e] of this.#tex) {
      if (e.frame === this.#frame) continue;
      const fresh = this.#frame - e.frame < IDLE_FRAMES && now - e.at < IDLE_MS;
      if (fresh && (v.asset === true || e.held === this.#frame)) continue;
      e.tex.destroy();
      this.#tex.delete(v);
    }
    this.#frame++;
  }

  /** Keep `version`'s texture, if uploaded, through this frame without sampling it (a kept still layer holds it, mesh-still.ts): its idle clock runs on. */
  keep(version: PixelsVersion): void {
    const hit = this.#tex.get(version);
    if (hit !== undefined) hit.held = this.#frame;
  }

  get(version: PixelsVersion): GPUTexture {
    const hit = this.#tex.get(version);
    if (hit !== undefined) {
      hit.frame = this.#frame;
      hit.at = this.#now();
      return hit.tex;
    }
    const { width, height, data } = version;
    const pre = new Uint8Array(data.length);
    for (let i = 0; i + 3 < data.length; i += 4) {
      const a = data[i + 3] ?? 0;
      pre[i + 3] = a;
      for (let k = 0; k < 3; k++) pre[i + k] = Math.round(((data[i + k] ?? 0) * a) / 255);
    }
    const tex = this.#device.createTexture({ size: [width, height], format: "rgba8unorm", usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST });
    this.#device.queue.writeTexture({ texture: tex }, pre, { bytesPerRow: width * 4 }, [width, height]);
    this.#tex.set(version, { tex, frame: this.#frame, at: this.#now(), held: this.#frame });
    return tex;
  }

  get count(): number {
    return this.#tex.size;
  }

  get bytes(): number {
    let total = 0;
    for (const e of this.#tex.values()) total += e.tex.width * e.tex.height * 4;
    return total;
  }

  destroy(): void {
    for (const e of this.#tex.values()) e.tex.destroy();
    this.#tex.clear();
  }
}
