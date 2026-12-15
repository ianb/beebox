// A still placement's layer, kept (plan dapple-zoom-and-tile-cost,
// Track 4). A meshed placement of a large symbol (`isLarge`: `LARGE` or more
// recorded nodes, its nested symbols' included) always draws into a layer of its
// own, never into a shared batch. Smaller symbols can also keep a compact
// layer when placement options or a clip already require isolation. Reuse
// never changes batching. Drawn under the same exact device transform over the
// same visible region two frames running, we can keep that layer
// with the symbol rasters (rasters.ts); while the transform and region stay
// the same, later frames composite the kept layer and draw no triangles. A
// version's drawing under one transform is fixed, and left-over nodes lower as
// nested placements, never refused (budget.ts), so the kept layer is the
// placement's whole drawing. The chunks and images it drew from are marked
// drawn each frame the layer is reused, so the mesh and image caches keep them
// for when the view moves again. A layer not placed in the last frame is
// dropped: it serves one exact view, which a moving camera rarely meets again.
import { childLists } from "../scene/nodes.js";
import type { Mat, SymbolVersion, PixelsVersion, SceneNode } from "../scene/nodes.js";
import type { ImageCache } from "./images.js";
import type { RasterCache } from "./rasters.js";
import type { GlyphQuad, R } from "./jobs.js";
import type { Cmd } from "./mesh-builder.js";
import type { Kept, MeshCache } from "./mesh-cache.js";
import type { Program } from "./mesh-compile.js";

/** Recorded nodes, nested symbols' included, from which a symbol is large. */
const LARGE = 1024;
// Many small, detailed placements (e.g. a zoomed-out map). Keep at most
// 256 compact layers, each at most 64 KiB of RGBA. Leave sprites
// with only a few nodes alone, even if their placement happens to repeat.
const COMPACT = 32;
const MAX_AREA = 128 * 128;
const MAX_COMPACT = 256;
// Spread texture creation and copies over several frames at a new view.
const SAVES_PER_FRAME = 48;

const counts = new WeakMap<SymbolVersion, number>();

/** `version`'s recorded nodes, the nodes of the symbols it places included (once per placement), kept per version. */
function nodesOf(version: SymbolVersion): number {
  const known = counts.get(version);
  if (known !== undefined) return known;
  const count = (nodes: readonly SceneNode[]): number => {
    let n = nodes.length;
    for (const node of nodes) {
      if (node.kind === "use" && node.symbol.kind === "symbol") n += nodesOf(node.symbol);
      for (const list of childLists(node, { mask: "both", symbols: false })) n += count(list);
    }
    return n;
  };
  const n = count(version.children);
  counts.set(version, n);
  return n;
}

/** Whether `version`'s placements draw into a layer of their own that a still frame keeps. */
export const isLarge = (version: SymbolVersion): boolean => nodesOf(version) >= LARGE;
export const canKeep = (version: SymbolVersion): boolean => nodesOf(version) >= COMPACT;

/** The kept layer's key: the exact device transform and visible region. */
export const stillKey = (...[m, visible]: [Mat, R]): string => `mesh ${m.join(",")} over ${visible.x0},${visible.y0},${visible.x1},${visible.y1}`;

interface Seen {
  frame: number;
  /** The chunks and clips the placement drew from, and its images. */
  used: readonly Kept[];
  images: readonly PixelsVersion[];
}

export class PlacementCache {
  #frame = 0;
  #compact = 0;
  #saves = 0;
  /** Per version, its placements' keys in the last two frames. */
  readonly #seen = new Map<SymbolVersion, Map<string, Seen>>();
  /** The layers kept in the rasters, by version and key. */
  readonly #layers = new Map<SymbolVersion, Set<string>>();

  /** A new frame: kept layers not placed in the last one are dropped from `rasters`; placements older than that are forgotten. */
  beginFrame(rasters: RasterCache): void {
    this.#frame++;
    this.#saves = 0;
    for (const [version, keys] of this.#layers) {
      for (const key of keys) {
        if ((this.#seen.get(version)?.get(key)?.frame ?? -1) >= this.#frame - 1) continue;
        rasters.forget(version, key);
        keys.delete(key);
        if (!isLarge(version)) this.#compact--;
      }
      if (keys.size === 0) this.#layers.delete(version);
    }
    for (const [version, map] of this.#seen) {
      for (const [key, s] of map) if (s.frame < this.#frame - 1) map.delete(key);
      if (map.size === 0) this.#seen.delete(version);
    }
  }

  /** Reserve a slot for a new save. Measure the actual layer after culling. */
  reserve(...[version, key, rect]: [SymbolVersion, string, R]): boolean {
    const keys = this.#layers.get(version) ?? new Set<string>();
    if (!isLarge(version)) {
      const area = (rect.x1 - rect.x0) * (rect.y1 - rect.y0);
      if (area <= 0 || area > MAX_AREA || this.#saves >= SAVES_PER_FRAME) return false;
      // An evicted texture or a failed upload may already have a slot.
      if (!keys.has(key)) {
        if (this.#compact >= MAX_COMPACT) return false;
        this.#compact++;
      }
      this.#saves++;
    }
    keys.add(key);
    this.#layers.set(version, keys);
    return true;
  }

  /** Whether `version` was placed under `key` in the last frame (or earlier in this one): this placement keeps its layer. */
  again(...[version, key]: [SymbolVersion, string]): boolean {
    return (this.#seen.get(version)?.get(key)?.frame ?? -1) >= this.#frame - 1;
  }

  /** Note a placement of `version` under `key` drawn from `used` and `images`. */
  drawn(...[version, key, a]: [SymbolVersion, string, { used: readonly Kept[]; images: readonly PixelsVersion[] }]): void {
    const map = this.#seen.get(version) ?? new Map<string, Seen>();
    map.set(key, { frame: this.#frame, used: a.used, images: a.images });
    this.#seen.set(version, map);
  }

  /** A kept layer reused: its chunks and images count as drawn this frame. */
  reused(...[version, key, a]: [SymbolVersion, string, { cache: MeshCache; images: ImageCache }]): void {
    const s = this.#seen.get(version)?.get(key);
    if (s === undefined) return;
    s.frame = this.#frame;
    for (const k of s.used) a.cache.touch(k);
    for (const v of s.images) a.images.keep(v);
  }
}

/**
 * What placers keep from frame to frame: per program and linear transform, whether its clips fit and whether it holds
 * left-over nodes (both follow from the program and the steps; at most `MEMO_KEYS` transforms a program, so a symbol
 * turning every frame does not grow them); per text command, its glyph quads per line (halo, then fill) under the
 * last device transform and visible region it drew with, so a still frame lays out no text. A quad holds its glyph's
 * cell, which outlives the glyph cache dropping it.
 */
export interface PlacerMemo {
  readonly fitting: WeakMap<Program, Map<string, boolean>>;
  readonly leaving: WeakMap<Program, Map<string, boolean>>;
  readonly quads: WeakMap<Extract<Cmd, { k: "text" }>, { key: string; lines: GlyphQuad[][] }>;
  readonly still: PlacementCache;
}

const MEMO_KEYS = 64;

export const placerMemo = (): PlacerMemo => ({ fitting: new WeakMap(), leaving: new WeakMap(), quads: new WeakMap(), still: new PlacementCache() });

/** `answer()` for program `p` under `key`, kept in `memo`. */
export function remember(...[memo, a, answer]: [WeakMap<Program, Map<string, boolean>>, { p: Program; key: string }, () => boolean]): boolean {
  const map = memo.get(a.p) ?? new Map<string, boolean>();
  memo.set(a.p, map);
  const hit = map.get(a.key);
  if (hit !== undefined) return hit;
  const v = answer();
  if (map.size >= MEMO_KEYS) map.clear();
  map.set(a.key, v);
  return v;
}
