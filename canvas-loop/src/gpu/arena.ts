// A frame's small GPU buffers (draw records, gradient stops, edges, uniforms,
// glyph quads) as slices of a few large pages kept between frames, instead of
// one buffer each: a frame made tens of buffers, a pan session about 100,000,
// and each creation and write crosses the browser's GPU process boundary
// (plan:canvas-loop-memory, Track 10). A frame writes its slices from the
// start of the first page; a page is `PAGE` bytes, or a power of two that
// fits one large slice. A slice is copied into its page's CPU copy, and
// `flush`, just before the frame's submit, writes each page's written range
// in one queue write (a write per slice was a crossing each too). Queue
// writes are ordered after the last frame's submit, so reusing a page never
// overwrites what that frame reads. A page no frame has used for
// `KEEP_FRAMES` frames is destroyed.

/** A slice of a page: bind it with its offset and size. */
export interface Slice {
  readonly buffer: GPUBuffer;
  readonly offset: number;
  readonly size: number;
}

const PAGE = 4 * 1024 * 1024;
const KEEP_FRAMES = 120;
// STORAGE | UNIFORM | VERTEX | INDEX | COPY_DST: one page serves every kind of slice.
const USAGE = 0x80 | 0x40 | 0x20 | 0x10 | 0x08;

interface Page {
  readonly buffer: GPUBuffer;
  /** The page's bytes as this frame writes them, flushed from `lo` to `hi`. */
  readonly cpu: Uint8Array<ArrayBuffer>;
  lo: number;
  hi: number;
  frame: number;
}

export class BufferArena {
  readonly #device: GPUDevice;
  /** Every slice starts at a multiple of this: the device's storage and uniform offset alignment. */
  readonly #align: number;
  readonly #pages: Page[] = [];
  #page = 0;
  #offset = 0;
  #frame = 0;
  /** Pages made since the arena was made (tests). */
  created = 0;

  constructor(device: GPUDevice) {
    this.#device = device;
    this.#align = Math.max(device.limits.minStorageBufferOffsetAlignment, device.limits.minUniformBufferOffsetAlignment, 4);
  }

  /** A new frame: slices start again at the first page; pages unused for long go. */
  beginFrame(): void {
    this.#frame++;
    this.#page = 0;
    this.#offset = 0;
    // A frame that failed before its submit wrote nothing.
    for (const p of this.#pages) [p.lo, p.hi] = [Infinity, 0];
    for (let i = this.#pages.length - 1; i >= 0; i--) {
      const p = this.#pages[i];
      if (p === undefined || p.frame >= this.#frame - KEEP_FRAMES) continue;
      p.buffer.destroy();
      this.#pages.splice(i, 1);
    }
  }

  /** `data` in a slice of at least `min` bytes (a whole number of 4-byte words), written before the frame is submitted. */
  write(...[data, min]: [ArrayBufferView<ArrayBuffer> | ArrayBuffer, number?]): Slice {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const size = Math.max(min ?? 16, Math.ceil(bytes.byteLength / 4) * 4);
    const page = this.#room(size);
    const offset = this.#offset;
    this.#offset += size;
    // The whole slice is written, an odd tail and the minimum's padding as zeros.
    page.cpu.fill(0, offset, offset + size);
    page.cpu.set(bytes, offset);
    page.lo = Math.min(page.lo, offset);
    page.hi = Math.max(page.hi, offset + size);
    return { buffer: page.buffer, offset, size };
  }

  /** Write every page's slices to the GPU: once per page, before the frame is submitted. */
  flush(): void {
    for (const p of this.#pages) {
      if (p.hi > p.lo) this.#device.queue.writeBuffer(p.buffer, p.lo, p.cpu, p.lo, p.hi - p.lo);
      [p.lo, p.hi] = [Infinity, 0];
    }
  }

  /** The page the next `size` bytes go on, at `#offset` aligned. */
  #room(size: number): Page {
    for (;;) {
      const p = this.#pages[this.#page];
      if (p === undefined) break;
      const at = Math.ceil(this.#offset / this.#align) * this.#align;
      if (at + size <= p.buffer.size) {
        this.#offset = at;
        p.frame = this.#frame;
        return p;
      }
      this.#page++;
      this.#offset = 0;
    }
    const bytes = Math.max(PAGE, 2 ** Math.ceil(Math.log2(size)));
    const page = { buffer: this.#device.createBuffer({ size: bytes, usage: USAGE }), cpu: new Uint8Array(bytes), lo: Infinity, hi: 0, frame: this.#frame };
    this.created++;
    this.#pages.push(page);
    this.#page = this.#pages.length - 1;
    this.#offset = 0;
    return page;
  }

  /** Bytes of pages held (each on the GPU and in its CPU copy). */
  get bytes(): number {
    return this.#pages.reduce((n, p) => n + p.buffer.size, 0);
  }

  /** Free every page (sleep, the renderer's end). */
  destroy(): void {
    for (const p of this.#pages) p.buffer.destroy();
    this.#pages.length = 0;
    this.#page = 0;
    this.#offset = 0;
  }
}
