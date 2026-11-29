// GPU textures reused across a frame and between frames, keyed by format and
// size. A layer's side is rounded up to 64 px to 256, then to a step of
// 2^(1/2) (384, 512, 768, 1024, 1472, 2048, 2944, …, at most the device's
// largest texture), so a moving camera, which changes layer sizes a little
// every frame, reuses one texture (plan:canvas-loop-memory, Track 6). A side
// no larger than the frame's canvas is never bucketed past the canvas's (64 px
// rounded), so every full-canvas layer shares one size. An atlas
// page (`exact`) keeps the 64 px rounding: it is sized by what the frame
// packs, not by the camera, and the largest pages would grow the most. After
// the first frames of a steady scene no texture is created. `trim` drops a
// texture unused for `KEEP_FRAMES` frames, and the largest first while those
// unused in the last frame pass `IDLE_BYTES`: a frame that needs one
// layer fewer than the last (a still frame between moving ones) does not
// free a texture the next frame makes again. `destroy` frees every texture the
// pool holds.

/** The texture formats the renderer uses: layers, clip masks, the coverage atlas. */
export type PoolFormat = "rgba8unorm" | "r8unorm" | "r32float" | "r16float";

const ALL_USES = 0x10 | 0x04 | 0x01 | 0x02; // RENDER_ATTACHMENT | TEXTURE_BINDING | COPY_SRC | COPY_DST

/** Frames a free texture is kept unused. */
const KEEP_FRAMES = 30;
/** Bytes of textures unused in the last frame the pool keeps (a 1512×945 canvas's layer at pixel ratio 2 is 23 MB). */
const IDLE_BYTES = 32 * 1024 * 1024;

const texBytes = (...[t, key]: [GPUTexture, string]): number => t.width * t.height * (key.startsWith("rgba8") || key.startsWith("r32") ? 4 : key.startsWith("r16") ? 2 : 1);

const up64 = (n: number): number => Math.max(64, Math.ceil(n / 64) * 64);

/** A layer side's bucket: 64 px steps to 256, then steps of 2^(1/2) rounded up to 64 px, never past `most` (unless `n` is). */
export function bucketSide(...[n, most]: [number, number]): number {
  const c = up64(n);
  if (c <= 256) return c;
  let b = 256;
  for (let k = 1; b < c; k++) b = up64(256 * 2 ** (k / 2));
  return Math.max(c, Math.min(b, most));
}

export class TexturePool {
  #device: GPUDevice;
  #free = new Map<string, GPUTexture[]>();
  #keys = new Map<GPUTexture, string>();
  // Textures handed out since the last `trim`.
  #used = new Set<GPUTexture>();
  /** Frames each texture has gone unused, for those unused in the last frame. */
  readonly #idle = new Map<GPUTexture, number>();
  created = 0;
  /** The frame's canvas in device px: a layer side within it is bucketed no larger than its side. */
  view = { w: Infinity, h: Infinity };

  constructor(device: GPUDevice) {
    this.#device = device;
  }

  /** A texture at least `w` × `h`; its real size is `texture.width` × `texture.height`. `exact`: an atlas page, rounded to 64 px only. */
  acquire(size: { w: number; h: number; format: PoolFormat; exact?: boolean }): GPUTexture {
    const most = this.#device.limits.maxTextureDimension2D;
    const side = (n: number, view: number): number => (size.exact === true ? up64(n) : n <= view ? Math.min(bucketSide(n, most), up64(view)) : bucketSide(n, most));
    const cw = side(size.w, this.view.w);
    const ch = side(size.h, this.view.h);
    const key = `${size.format}:${cw}x${ch}`;
    const hit = this.#free.get(key)?.pop();
    if (hit !== undefined) {
      this.#used.add(hit);
      return hit;
    }
    this.created++;
    const texture = this.#device.createTexture({ size: [cw, ch], format: size.format, usage: ALL_USES });
    this.#keys.set(texture, key);
    this.#used.add(texture);
    return texture;
  }

  release(texture: GPUTexture): void {
    const key = this.#keys.get(texture);
    if (key === undefined) return;
    const list = this.#free.get(key) ?? [];
    list.push(texture);
    this.#free.set(key, list);
  }

  get count(): number {
    return this.#keys.size;
  }

  /** Bytes held, for the transcript. */
  get bytes(): number {
    let total = 0;
    for (const [t, key] of this.#keys) total += texBytes(t, key);
    return total;
  }

  /** Textures handed out and not yet released. */
  get inUse(): number {
    let free = 0;
    for (const list of this.#free.values()) free += list.length;
    return this.#keys.size - free;
  }

  /** After a frame, finished or failed: every texture is free again. */
  releaseAll(): void {
    this.#free.clear();
    for (const [t, key] of this.#keys) {
      const list = this.#free.get(key) ?? [];
      list.push(t);
      this.#free.set(key, list);
    }
  }

  /** After a frame (every texture released): destroy those unused too long or past the idle bytes, so a scene that shrinks gives memory back. */
  trim(): void {
    const idle: GPUTexture[] = [];
    let bytes = 0;
    for (const [t, key] of this.#keys) {
      if (this.#used.has(t)) {
        this.#idle.delete(t);
        continue;
      }
      this.#idle.set(t, (this.#idle.get(t) ?? 0) + 1);
      idle.push(t);
      bytes += texBytes(t, key);
    }
    this.#used.clear();
    const gone = new Set<GPUTexture>();
    const drop = (t: GPUTexture): void => {
      bytes -= texBytes(t, this.#keys.get(t) ?? "");
      t.destroy();
      this.#keys.delete(t);
      this.#idle.delete(t);
      gone.add(t);
    };
    for (const t of idle) if ((this.#idle.get(t) ?? 0) > KEEP_FRAMES) drop(t);
    // Past the idle bytes, the largest go first: small layers are cheap to keep and the most often made again.
    for (const t of idle.filter((x) => !gone.has(x)).toSorted((a, b) => b.width * b.height - a.width * a.height)) {
      if (bytes <= IDLE_BYTES) break;
      drop(t);
    }
    if (gone.size > 0) for (const [key, list] of this.#free) this.#free.set(key, list.filter((t) => !gone.has(t)));
  }

  destroy(): void {
    for (const t of this.#keys.keys()) t.destroy();
    this.#keys.clear();
    this.#idle.clear();
    this.#free.clear();
  }
}
