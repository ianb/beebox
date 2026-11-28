// A still placement's layer, kept (plan canvas-loop-zoom-and-tile-cost,
// Track 4): a meshed placement drawn under the same device transform over the
// same visible region two frames running draws the second time into a layer
// of its own, kept with the frame's picture rasters (rasters.ts) under that
// transform and region; while they stay the same, later frames composite the
// kept layer and draw no triangles. So a still view costs one composite per
// placement, and a moving one draws from meshes as before. Only a placement
// that drew at least `STILL_INDICES` triangle indices keeps one: a small
// sprite's own layer would cost a pass and a texture for little. A version's
// drawing under one transform is fixed, and left-over nodes lower as nested
// placements, never refused (budget.ts), so the kept layer is the placement's
// whole drawing. The chunks and images it drew from are marked drawn each frame
// the layer is reused, so the mesh and image caches keep them for when the view
// moves again. A layer not placed in the last frame is dropped: it serves one
// exact view, which a moving camera rarely meets again.
import type { Mat, PictureVersion, PixelsVersion } from "../scene/nodes.js";
import type { ImageCache } from "./images.js";
import type { RasterCache } from "./rasters.js";
import type { GlyphQuad, R } from "./jobs.js";
import type { Cmd } from "./mesh-builder.js";
import type { Kept, MeshCache } from "./mesh-cache.js";
import type { Program } from "./mesh-compile.js";

/** The kept layer's key: the exact device transform and visible region. */
export const stillKey = (...[m, visible]: [Mat, R]): string => `mesh ${m.join(",")} over ${visible.x0},${visible.y0},${visible.x1},${visible.y1}`;

/** Triangle indices a placement draws before a still frame keeps its layer. */
const STILL_INDICES = 3 * 16384;

interface Seen {
  frame: number;
  /** The chunks and clips the placement drew from, and its images. */
  used: readonly Kept[];
  images: readonly PixelsVersion[];
  /** Triangle indices it drew. */
  indices: number;
}

export class StillLayers {
  #frame = 0;
  /** Per version, its placements' keys in the last two frames. */
  readonly #seen = new WeakMap<PictureVersion, Map<string, Seen>>();
  /** The layers kept in the rasters. */
  #layers: { version: PictureVersion; key: string }[] = [];

  /** A new frame: the kept layers not placed in the last one are dropped from `rasters`. */
  beginFrame(rasters: RasterCache): void {
    this.#frame++;
    this.#layers = this.#layers.filter((l) => {
      const placed = (this.#seen.get(l.version)?.get(l.key)?.frame ?? -1) >= this.#frame - 1;
      if (!placed) rasters.forget(l.version, l.key);
      return placed;
    });
  }

  /** A layer `version` keeps under `key` this frame (held in the rasters). */
  kept(...[version, key]: [PictureVersion, string]): void {
    this.#layers.push({ version, key });
  }

  /** Whether `version` was placed under `key` in the last frame (or earlier in this one), drawing enough to keep its layer. */
  again(...[version, key]: [PictureVersion, string]): boolean {
    const s = this.#seen.get(version)?.get(key);
    return s !== undefined && s.frame >= this.#frame - 1 && s.indices >= STILL_INDICES;
  }

  /** Note a placement of `version` under `key` drawn from `used` (`indices` triangle indices); keys not placed in the last frame are forgotten. */
  drawn(...[version, key, a]: [PictureVersion, string, { used: readonly Kept[]; images: readonly PixelsVersion[]; indices: number }]): void {
    const map = this.#seen.get(version) ?? new Map<string, Seen>();
    for (const [k, s] of map) if (s.frame < this.#frame - 1) map.delete(k);
    map.set(key, { frame: this.#frame, used: a.used, images: a.images, indices: a.indices });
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
 * left-over nodes (both follow from the program and the steps); per text command, its glyph quads per line (halo,
 * then fill) under the last device transform and visible region it drew with, so a still frame lays out no text. A
 * quad holds its glyph's cell, which outlives the glyph cache dropping it.
 */
export interface PlacerMemo {
  readonly fitting: WeakMap<Program, Map<string, boolean>>;
  readonly leaving: WeakMap<Program, Map<string, boolean>>;
  readonly quads: WeakMap<Extract<Cmd, { k: "text" }>, { key: string; lines: GlyphQuad[][] }>;
  readonly still: StillLayers;
}

export const placerMemo = (): PlacerMemo => ({ fitting: new WeakMap(), leaving: new WeakMap(), quads: new WeakMap(), still: new StillLayers() });

/** `answer()` for program `p` under `key`, kept in `memo`. */
export function remember(...[memo, a, answer]: [WeakMap<Program, Map<string, boolean>>, { p: Program; key: string }, () => boolean]): boolean {
  const map = memo.get(a.p) ?? new Map<string, boolean>();
  memo.set(a.p, map);
  const hit = map.get(a.key);
  if (hit !== undefined) return hit;
  const v = answer();
  map.set(a.key, v);
  return v;
}
