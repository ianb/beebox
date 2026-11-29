// A frame's small GPU buffers (draw records, gradient stops, edges, uniforms,
// glyph quads) as slices of a few large pages kept between frames, instead of
// one buffer each: a frame made tens of buffers, a pan session about 100,000,
// and each creation and write crosses the browser's GPU process boundary
// (plan:canvas-loop-memory, Track 10). A frame writes its slices from the
// start of the first page; a page is `PAGE` bytes. A slice larger than that
// goes on a page of a power of two that fits it, from a separate shelf, so
// small slices never keep a large page in use and it ages out once no frame
// needs it. A slice is copied into its page's CPU copy, and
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

/** Pages of one kind (`PAGE`-sized, or larger), and where this frame's next slice on them goes. */
interface Shelf {
  readonly pages: Page[];
  page: number;
  offset: number;
}

const shelf = (): Shelf => ({ pages: [], page: 0, offset: 0 });

export class BufferArena {
  readonly #device: GPUDevice;
  /** Every slice starts at a multiple of this: the device's storage and uniform offset alignment. */
  readonly #align: number;
  /** `PAGE`-sized pages, for slices that fit one; larger pages, each for slices larger than `PAGE`. */
  readonly #small = shelf();
  readonly #large = shelf();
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
    for (const s of [this.#small, this.#large]) {
      [s.page, s.offset] = [0, 0];
      for (let i = s.pages.length - 1; i >= 0; i--) {
        const p = s.pages[i];
        if (p === undefined) continue;
        // A frame that failed before its submit wrote nothing.
        [p.lo, p.hi] = [Infinity, 0];
        if (p.frame >= this.#frame - KEEP_FRAMES) continue;
        p.buffer.destroy();
        s.pages.splice(i, 1);
      }
    }
  }

  /** `data` in a slice of at least `min` bytes (a whole number of 4-byte words), written before the frame is submitted. */
  write(...[data, min]: [ArrayBufferView<ArrayBuffer> | ArrayBuffer, number?]): Slice {
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const size = Math.max(min ?? 16, Math.ceil(bytes.byteLength / 4) * 4);
    const s = size > PAGE ? this.#large : this.#small;
    const page = this.#room(s, size);
    const offset = s.offset;
    s.offset += size;
    // The whole slice is written, an odd tail and the minimum's padding as zeros.
    page.cpu.fill(0, offset, offset + size);
    page.cpu.set(bytes, offset);
    page.lo = Math.min(page.lo, offset);
    page.hi = Math.max(page.hi, offset + size);
    return { buffer: page.buffer, offset, size };
  }

  /** Write every page's slices to the GPU: once per page, before the frame is submitted. */
  flush(): void {
    for (const p of this.#pages()) {
      if (p.hi > p.lo) this.#device.queue.writeBuffer(p.buffer, p.lo, p.cpu, p.lo, p.hi - p.lo);
      [p.lo, p.hi] = [Infinity, 0];
    }
  }

  /** The page on `s` the next `size` bytes go on, at `s.offset` aligned. */
  #room(s: Shelf, size: number): Page {
    for (;;) {
      const p = s.pages[s.page];
      if (p === undefined) break;
      const at = Math.ceil(s.offset / this.#align) * this.#align;
      if (at + size <= p.buffer.size) {
        s.offset = at;
        p.frame = this.#frame;
        return p;
      }
      s.page++;
      s.offset = 0;
    }
    const bytes = Math.max(PAGE, 2 ** Math.ceil(Math.log2(size)));
    const page = { buffer: this.#device.createBuffer({ size: bytes, usage: USAGE }), cpu: new Uint8Array(bytes), lo: Infinity, hi: 0, frame: this.#frame };
    this.created++;
    s.pages.push(page);
    s.page = s.pages.length - 1;
    s.offset = 0;
    return page;
  }

  #pages(): Page[] {
    return [...this.#small.pages, ...this.#large.pages];
  }

  /** Bytes of pages held on the GPU, and of their CPU copies. */
  get bytes(): { gpu: number; cpu: number } {
    const pages = this.#pages();
    return { gpu: pages.reduce((n, p) => n + p.buffer.size, 0), cpu: pages.reduce((n, p) => n + p.cpu.byteLength, 0) };
  }

  /** Free every page (sleep, the renderer's end, a frame the device refused: a page that failed to allocate is not used again). */
  destroy(): void {
    for (const p of this.#pages()) p.buffer.destroy();
    for (const s of [this.#small, this.#large]) [s.pages.length, s.page, s.offset] = [0, 0, 0];
  }
}
