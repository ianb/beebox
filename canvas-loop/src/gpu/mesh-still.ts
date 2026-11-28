// A still placement's layer, kept (plan canvas-loop-zoom-and-tile-cost,
// Track 4). A meshed placement of a large picture (`isLarge`: `LARGE` or more
// recorded nodes, its nested pictures' included) always draws into a layer of its
// own, never into a shared batch, so its pixels do not depend on whether a
// kept layer is used. Drawn under the same exact device transform over the
// same visible region two frames running, the second frame keeps that layer
// with the picture rasters (rasters.ts); while the transform and region stay
// the same, later frames composite the kept layer and draw no triangles. A
// version's drawing under one transform is fixed, and left-over nodes lower as
// nested placements, never refused (budget.ts), so the kept layer is the
// placement's whole drawing. The chunks and images it drew from are marked
// drawn each frame the layer is reused, so the mesh and image caches keep them
// for when the view moves again. A layer not placed in the last frame is
// dropped: it serves one exact view, which a moving camera rarely meets again.
import type { Mat, PictureVersion, PixelsVersion, SceneNode } from "../scene/nodes.js";
import type { ImageCache } from "./images.js";
import type { RasterCache } from "./rasters.js";
import type { GlyphQuad, R } from "./jobs.js";
import type { Cmd } from "./mesh-builder.js";
import type { Kept, MeshCache } from "./mesh-cache.js";
import type { Program } from "./mesh-compile.js";

/** Recorded nodes, nested pictures' included, from which a picture is large. */
const LARGE = 1024;

const counts = new WeakMap<PictureVersion, number>();

/** `version`'s recorded nodes, the nodes of the pictures it places included (once per placement), kept per version. */
function nodesOf(version: PictureVersion): number {
  const known = counts.get(version);
  if (known !== undefined) return known;
  const count = (nodes: readonly SceneNode[]): number => {
    let n = nodes.length;
    for (const node of nodes) {
      if (node.kind === "mask") n += count(node.mask) + count(node.body);
      else if (node.kind === "place" && node.picture.kind === "picture") n += nodesOf(node.picture);
      else if ("children" in node) n += count(node.children);
    }
    return n;
  };
  const n = count(version.children);
  counts.set(version, n);
  return n;
}

/** Whether `version`'s placements draw into a layer of their own that a still frame keeps. */
export const isLarge = (version: PictureVersion): boolean => nodesOf(version) >= LARGE;

/** The kept layer's key: the exact device transform and visible region. */
export const stillKey = (...[m, visible]: [Mat, R]): string => `mesh ${m.join(",")} over ${visible.x0},${visible.y0},${visible.x1},${visible.y1}`;

interface Seen {
  frame: number;
  /** The chunks and clips the placement drew from, and its images. */
  used: readonly Kept[];
  images: readonly PixelsVersion[];
}

export class StillLayers {
  #frame = 0;
  /** Per large version, its placements' keys in the last two frames. */
  readonly #seen = new Map<PictureVersion, Map<string, Seen>>();
  /** The layers kept in the rasters, by version and key. */
  readonly #layers = new Map<PictureVersion, Set<string>>();

  /** A new frame: kept layers not placed in the last one are dropped from `rasters`; placements older than that are forgotten. */
  beginFrame(rasters: RasterCache): void {
    this.#frame++;
    for (const [version, keys] of this.#layers) {
      for (const key of keys) {
        if ((this.#seen.get(version)?.get(key)?.frame ?? -1) >= this.#frame - 1) continue;
        rasters.forget(version, key);
        keys.delete(key);
      }
      if (keys.size === 0) this.#layers.delete(version);
    }
    for (const [version, map] of this.#seen) {
      for (const [key, s] of map) if (s.frame < this.#frame - 1) map.delete(key);
      if (map.size === 0) this.#seen.delete(version);
    }
  }

  /** A layer `version` keeps under `key` this frame (held in the rasters). */
  kept(...[version, key]: [PictureVersion, string]): void {
    const keys = this.#layers.get(version) ?? new Set<string>();
    keys.add(key);
    this.#layers.set(version, keys);
  }

  /** Whether `version` was placed under `key` in the last frame (or earlier in this one): this placement keeps its layer. */
  again(...[version, key]: [PictureVersion, string]): boolean {
    return (this.#seen.get(version)?.get(key)?.frame ?? -1) >= this.#frame - 1;
  }

  /** Note a placement of `version` under `key` drawn from `used` and `images`. */
  drawn(...[version, key, a]: [PictureVersion, string, { used: readonly Kept[]; images: readonly PixelsVersion[] }]): void {
    const map = this.#seen.get(version) ?? new Map<string, Seen>();
    map.set(key, { frame: this.#frame, used: a.used, images: a.images });
    this.#seen.set(version, map);
  }

  /** A kept layer reused: its chunks and images count as drawn this frame. */
  reused(...[version, key, a]: [PictureVersion, string, { cache: MeshCache; images: ImageCache }]): void {
    const s = this.#seen.get(version)?.get(key);
    if (s === undefined) return;
    s.frame = this.#frame;
    for (const k of s.used) a.cache.touch(k);
    for (const v of s.images) a.images.keep(v);
  }
}

/**
 * What placers keep from frame to frame: per program and linear transform, whether its clips fit and whether it holds
 * left-over nodes (both follow from the program and the steps; at most `MEMO_KEYS` transforms a program, so a picture
 * turning every frame does not grow them); per text command, its glyph quads per line (halo, then fill) under the
 * last device transform and visible region it drew with, so a still frame lays out no text. A quad holds its glyph's
 * cell, which outlives the glyph cache dropping it.
 */
export interface PlacerMemo {
  readonly fitting: WeakMap<Program, Map<string, boolean>>;
  readonly leaving: WeakMap<Program, Map<string, boolean>>;
  readonly quads: WeakMap<Extract<Cmd, { k: "text" }>, { key: string; lines: GlyphQuad[][] }>;
  readonly still: StillLayers;
}

const MEMO_KEYS = 64;

export const placerMemo = (): PlacerMemo => ({ fitting: new WeakMap(), leaving: new WeakMap(), quads: new WeakMap(), still: new StillLayers() });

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
