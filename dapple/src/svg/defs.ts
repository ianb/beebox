// The <defs> the lowering refers to: ids, and every definition made once and
// found again by its key (its content, or a symbol version): gradients,
// recoloring filters, clip paths, masks and symbols. A static SVG takes them
// all at the end; a live one keeps a Defs across frames, takes each frame's
// new ones, and drops what no frame has used for a while (browser/scene/live-svg.ts).
import { keyOf } from "../scene/hash.js";
import type { ColorStop, Paint } from "../core/paint.js";
import type { Rgba } from "../scene/colors.js";
import type { Attrs, El } from "./el.js";
import { el, fine, num } from "./el.js";

/** A filter or mask region in user space, as attributes. */
export interface FilterRegion {
  readonly x: string;
  readonly y: string;
  readonly width: string;
  readonly height: string;
}

/** The region of a box, grown by a pixel all round for antialiased edges. */
export function regionOf(b: { readonly x0: number; readonly y0: number; readonly x1: number; readonly y1: number }): FilterRegion {
  return { x: num(Math.floor(b.x0) - 1), y: num(Math.floor(b.y0) - 1), width: num(Math.ceil(b.x1) - Math.floor(b.x0) + 2), height: num(Math.ceil(b.y1) - Math.floor(b.y0) + 2) };
}

export class Defs {
  /** Encoded paper shared across filters with different extents. */
  readonly paperTiles = new Map<string, string>();
  readonly #prefix: string;
  readonly #colors: (css: string) => Rgba;
  #ids = 0;
  /** Each definition's id by its key, and back. */
  readonly #byKey = new Map<unknown, string>();
  readonly #keyOf = new Map<string, unknown>();
  /** Made since the last `take`. */
  #fresh: El[] = [];

  constructor(a: { prefix: string; colors: (css: string) => Rgba }) {
    this.#prefix = a.prefix;
    this.#colors = a.colors;
  }

  /** Forget the definitions together with their encoded paper. */
  clear(): void {
    this.#byKey.clear();
    this.#keyOf.clear();
    this.#fresh = [];
    this.paperTiles.clear();
  }

  /** A new id: the prefix, a kind letter and a count. */
  #id(kind: string): string {
    return `${this.#prefix}-${kind}${this.#ids++}`;
  }

  /**
   * The id of the definition with `key` (a string of its content, or a symbol version), made by `make` the first
   * time; `kind` is a letter for the id. `make` may make other definitions first (a symbol's gradients and clips).
   */
  keyed(...[key, kind, make]: [key: unknown, kind: string, make: (id: string) => El]): string {
    const had = this.#byKey.get(key);
    if (had !== undefined) return had;
    const id = this.#id(kind);
    const e = make(id);
    this.#byKey.set(key, id);
    this.#keyOf.set(id, key);
    this.#fresh.push(e);
    return id;
  }

  /** The definitions made since the last call, in the order made (one a definition refers to comes first). */
  take(): El[] {
    const out = this.#fresh;
    this.#fresh = [];
    return out;
  }

  /** Whether a definition with `key` is kept. */
  has(key: unknown): boolean {
    return this.#byKey.has(key);
  }

  /** Forget a definition: its key makes a new one next time. */
  drop(id: string): void {
    const key = this.#keyOf.get(id);
    if (key === undefined) return;
    this.#keyOf.delete(id);
    this.#byKey.delete(key);
  }

  /** A CSS color as a hex sRGB color and its alpha. */
  color(css: string): { color: string; opacity: number } {
    const [r, g, b, a] = this.#colors(css);
    const hex = [r, g, b].map((c) => Math.round(Math.min(1, Math.max(0, c)) * 255).toString(16).padStart(2, "0")).join("");
    return { color: `#${hex}`, opacity: Math.min(1, Math.max(0, a)) };
  }

  #stops(stops: readonly ColorStop[]): El[] {
    return stops.map(([offset, css]) => {
      const c = this.color(css);
      return el("stop", { offset: fine(offset), "stop-color": c.color, ...(c.opacity < 1 ? { "stop-opacity": num(c.opacity) } : {}) });
    });
  }

  /** `fill` or `stroke`, and its opacity, for a paint; a gradient is made once, in the user space of what it paints. */
  paint(p: Paint, which: "fill" | "stroke"): Attrs {
    if (typeof p === "string") {
      const c = this.color(p);
      return { [which]: c.color, ...(c.opacity < 1 ? { [`${which}-opacity`]: num(c.opacity) } : {}) };
    }
    const id = this.keyed(`g|${keyOf(p)}`, "g", (gid) => {
      if (p.kind === "linear-gradient") return el("linearGradient", { id: gid, gradientUnits: "userSpaceOnUse", x1: num(p.x1), y1: num(p.y1), x2: num(p.x2), y2: num(p.y2) }, this.#stops(p.stops));
      // An elliptical gradient is a circle squashed about its center (gpu/shader-draw.ts divides y by scaleY).
      const squash: Attrs = p.scaleY === undefined || p.scaleY === 1 ? {} : { gradientTransform: `translate(0 ${num(p.y2)}) scale(1 ${fine(p.scaleY)}) translate(0 ${num(-p.y2)})` };
      return el("radialGradient", { id: gid, gradientUnits: "userSpaceOnUse", cx: num(p.x2), cy: num(p.y2), r: num(p.r2), fx: num(p.x1), fy: num(p.y1), fr: num(p.r1), ...squash }, this.#stops(p.stops));
    });
    return { [which]: `url(#${id})` };
  }

  /**
   * A placement's `multiply` then `tint` (gpu/shader-draw.ts) as one color matrix on straight sRGB:
   * rgb' = rgb × mix(1, m.rgb, m.a) × (1 − t.a) + t.rgb × t.a; alpha kept. Its id, or undefined for neither.
   * `region`: where the symbol draws, in the placement's coordinates (a filter draws nothing outside its region).
   */
  recolor(...[multiply, tint, region]: [multiply: string | undefined, tint: string | undefined, region: FilterRegion]): string | undefined {
    if (multiply === undefined && tint === undefined) return undefined;
    const m: Rgba = multiply === undefined ? [1, 1, 1, 0] : this.#colors(multiply);
    const t: Rgba = tint === undefined ? [0, 0, 0, 0] : this.#colors(tint);
    const k = (c: number): number => (1 + (c - 1) * m[3]) * (1 - t[3]);
    const rows = [
      [k(m[0]), 0, 0, 0, t[0] * t[3]],
      [0, k(m[1]), 0, 0, t[1] * t[3]],
      [0, 0, k(m[2]), 0, t[2] * t[3]],
      [0, 0, 0, 1, 0],
    ];
    const values = rows.map((r) => r.map(fine).join(" ")).join("  ");
    // SVG filters work in linear RGB unless told otherwise; the GPU recolors sRGB values.
    return this.keyed(`f|${values}|${region.x},${region.y},${region.width},${region.height}`, "f", (id) => el("filter", { id, "color-interpolation-filters": "sRGB", filterUnits: "userSpaceOnUse", ...region }, [el("feColorMatrix", { type: "matrix", values })]));
  }
}
