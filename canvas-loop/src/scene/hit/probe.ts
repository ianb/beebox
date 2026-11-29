// The points a hit walk answers (walk.ts): one click, or every integer point of
// a frame. The walk is the same for both; a probe says which of its points are
// still open near a box and takes each point's first hit. The grid's only code
// of its own is "the open points in this canvas box", which may return extra
// points: every candidate still passes the per-point test a click does.
import type { Vec2 } from "../../core/paint.js";
import type { Box } from "../bounds.js";

/** What is under a point: the innermost name and the named path, innermost first (`target === targets[0]`). */
export interface Hit {
  readonly target: string | undefined;
  readonly targets: readonly string[];
}

/** A part of a hit area with a canvas box. */
export interface Area {
  box(): Box;
}

/** Points a walk answers, in canvas coordinates. */
export interface Probe {
  /** Open points whose canvas position may lie in `area.box()` (a superset is allowed); the box is built only when needed. */
  near(area: Area): Iterable<number>;
  at(i: number): Vec2;
  /** Narrow to the points `inside` holds (a clip), memoized per point. */
  within(inside: (canvas: Vec2) => boolean): Probe;
  /** The first claim of a point wins and closes it everywhere. */
  claim(i: number, hit: Hit): void;
  /** No point is open: the walk can stop. */
  readonly empty: boolean;
}

const NONE: Probe = {
  near: () => [],
  at: () => [NaN, NaN],
  within: () => NONE,
  claim: () => {
    // Nothing is open to claim.
  },
  empty: true,
};

const ONLY: readonly number[] = [0];
const EMPTY: readonly number[] = [];

/** One click: its point is a candidate everywhere until claimed; a clip is tested at once. */
export class PointProbe implements Probe {
  readonly #point: Vec2;
  hit: Hit | undefined;

  constructor(point: Vec2) {
    this.#point = point;
  }

  get empty(): boolean {
    return this.hit !== undefined;
  }

  near(): Iterable<number> {
    return this.hit === undefined ? ONLY : EMPTY;
  }

  at(): Vec2 {
    return this.#point;
  }

  within(inside: (canvas: Vec2) => boolean): Probe {
    return this.hit === undefined && inside(this.#point) ? this : NONE;
  }

  claim(_i: number, hit: Hit): void {
    this.hit ??= hit;
  }
}

/** Every integer point (x, y), 0 ≤ x < width, 0 ≤ y < height, row-major; `pass` marks the claims of the walk running. */
export class GridProbe implements Probe {
  readonly width: number;
  readonly height: number;
  readonly hits: (Hit | undefined)[];
  readonly padded: Uint8Array;
  pass = 0;
  #open: number;

  constructor(size: { width: number; height: number }) {
    this.width = Math.max(0, Math.ceil(size.width));
    this.height = Math.max(0, Math.ceil(size.height));
    this.#open = this.width * this.height;
    this.hits = Array.from<Hit | undefined>({ length: this.#open });
    this.padded = new Uint8Array(this.#open);
  }

  get empty(): boolean {
    return this.#open === 0;
  }

  *near(area: Area): Iterable<number> {
    const b = area.box();
    if (!(b.x0 <= b.x1 && b.y0 <= b.y1)) return;
    // One more point each side: a box edge at 1.0000000000000002 after a transform still yields point 1.
    const x0 = Math.max(0, Math.floor(b.x0) - 1);
    const x1 = Math.min(this.width - 1, Math.ceil(b.x1) + 1);
    const y0 = Math.max(0, Math.floor(b.y0) - 1);
    const y1 = Math.min(this.height - 1, Math.ceil(b.y1) + 1);
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = y * this.width + x;
        if (this.hits[i] === undefined) yield i;
      }
    }
  }

  at(i: number): Vec2 {
    return [i % this.width, Math.floor(i / this.width)];
  }

  within(inside: (canvas: Vec2) => boolean): Probe {
    return new Within(this, inside);
  }

  claim(i: number, hit: Hit): void {
    if (this.hits[i] !== undefined) return;
    this.hits[i] = hit;
    this.padded[i] = this.pass;
    this.#open--;
  }
}

/** A grid probe narrowed by a clip: its open points that `inside` holds. */
class Within implements Probe {
  readonly #parent: Probe;
  readonly #inside: (canvas: Vec2) => boolean;
  readonly #memo = new Map<number, boolean>();

  constructor(parent: Probe, inside: (canvas: Vec2) => boolean) {
    this.#parent = parent;
    this.#inside = inside;
  }

  get empty(): boolean {
    return this.#parent.empty;
  }

  *near(area: Area): Iterable<number> {
    for (const i of this.#parent.near(area)) {
      let ok = this.#memo.get(i);
      if (ok === undefined) {
        ok = this.#inside(this.#parent.at(i));
        this.#memo.set(i, ok);
      }
      if (ok) yield i;
    }
  }

  at(i: number): Vec2 {
    return this.#parent.at(i);
  }

  within(inside: (canvas: Vec2) => boolean): Probe {
    return new Within(this, inside);
  }

  claim(i: number, hit: Hit): void {
    this.#parent.claim(i, hit);
  }
}
