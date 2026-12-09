// Kept picture rasters (draft section 6, 2.6). A placed picture renders in
// raster space: its device transform with the translation snapped to whole
// device pixels and taken out, so every placement of a version under one
// linear transform shares one raster, and a placement that moves (a panning
// camera) reuses it. Raster space is cut into a fixed grid of 2048 px tiles
// aligned to the corner of what the picture draws (a picture that reads its
// surroundings: its origin), so a small picture drawn across its origin is
// one tile and its placements batch; a tile's pixels depend only on the
// version, the linear transform, the pixel ratio and the tile, so a kept tile, a fresh
// one and one drawn after waking agree byte for byte. A picture whose content
// reads its surroundings (smudge, wet, wash, hatching, lighting) is one layer
// over its whole extent instead (picture-reads.ts). Tiles not placed in the
// last two frames stay kept while they and the recordings they hold fit in
// 32 MB, least recently placed destroyed first, so a pose a walk cycle shows again is reused; past the
// budget in all (view-budget.ts: six views' worth, at most 256 MB), the least recently placed go first,
// never one placed in the frame just drawn. No texture is held outside that count.
import type { PictureVersion } from "../scene/nodes.js";
import type { MarkPeak } from "./peaks.js";
import { weightOf } from "../scene/weight.js";
import type { R } from "./jobs.js";
import { heightOf, widthOf } from "./jobs.js";
import { GpuRenderError } from "../scene/errors.js";
import { viewBudget } from "./view-budget.js";

/** Tile side in device pixels (a renderer's `rasterTile` option sets its own). */
export const TILE = 2048;
/** The largest side of a texture: a picture drawn as one layer must fit. */
const TILE_MAX = 8192;

/**
 * The one layer of a picture that reads its surroundings: the grid tiles the
 * placement can be seen in (`grid`, raster space, the visible area grown by
 * enclosing effects' reach), joined. The layer's region, and so its pixels,
 * depends only on which tiles those are, so it is kept under them; a layer
 * past the texture limit is an error.
 */
export function wholeLayer(grid: readonly R[], a: { raster: string; name: string }): { key: string; tile: R } {
  const x0 = Math.min(...grid.map((t) => t.x0));
  const y0 = Math.min(...grid.map((t) => t.y0));
  const x1 = Math.max(...grid.map((t) => t.x1));
  const y1 = Math.max(...grid.map((t) => t.y1));
  if (x1 - x0 > TILE_MAX || y1 - y0 > TILE_MAX) throw new GpuRenderError({ detail: `picture "${a.name}" reads its surroundings (smudge, wet, wash, hatching or lighting), so it draws as one layer, and the ${x1 - x0}×${y1 - y0} device px it can be seen in is larger than ${TILE_MAX}` });
  return { key: `${a.raster}|whole ${x0},${y0},${x1},${y1}`, tile: { x0, y0, x1, y1 } };
}

/** Device pixels the grid starts before a picture's reach when the reach does not fit one tile. */
const PHASE_MARGIN = 16;

/**
 * The tile grid's phase for a picture drawing over `reach` (raster space), modulo `tile` (a renderer's raster tile side); [0, 0] when it draws nothing.
 * A reach that fits one tile is centered in it, so the lowered raster, which reaches past `versionReach` by effects'
 * rounding, a blur's widest axis and glyph overshoot, keeps the most room either side; a larger one starts
 * `PHASE_MARGIN` before its corner.
 */
export function gridPhase(reach: R, tile: number): readonly [number, number] {
  if (!(reach.x0 < reach.x1 && reach.y0 < reach.y1)) return [0, 0];
  const at = (lo: number, hi: number): number => {
    const width = Math.ceil(hi) - Math.floor(lo);
    const start = Math.floor(lo) - (width < tile ? Math.floor((tile - width) / 2) : PHASE_MARGIN);
    return ((start % tile) + tile) % tile;
  };
  return [at(reach.x0, reach.x1), at(reach.y0, reach.y1)];
}

/** The tiles of the grid at `phase` along one axis that [lo, hi) touches: a bounded count, so coordinates too large to step by a tile (2^64) end; a tile that rounds to nothing is dropped. */
function spans(...[lo, hi, phase, tile]: [number, number, number, number]): [number, number][] {
  const first = Math.floor((lo - phase) / tile);
  const count = Math.ceil((hi - lo) / tile) + 1;
  const out: [number, number][] = [];
  for (let k = 0; k < count; k++) {
    const [a, b] = [phase + (first + k) * tile, phase + (first + k + 1) * tile];
    if (!(a < hi)) break;
    if (a < b && (out.length === 0 || a > (out.at(-1)?.[0] ?? -Infinity))) out.push([a, b]);
  }
  return out;
}

/** The tiles of the grid at `phase` (raster space), `tile` device px across, that `r` touches. */
export function tilesOver(r: R, grid: { readonly phase: readonly [number, number]; readonly tile: number }): R[] {
  const xs = spans(r.x0, r.x1, grid.phase[0], grid.tile);
  return spans(r.y0, r.y1, grid.phase[1], grid.tile).flatMap(([y0, y1]) => xs.map(([x0, x1]) => ({ x0, y0, x1, y1 })));
}
/** The most bytes of kept raster textures before the least recently placed are destroyed (view-budget.ts). */
const CEILING = 256 * 1024 * 1024;
/** Bytes of kept tiles not placed in the last two frames (a walk cycle's other poses) before the least recently placed of them are destroyed. */
const IDLE_BUDGET = 32 * 1024 * 1024;
const USES = 0x10 | 0x04 | 0x01 | 0x02; // RENDER_ATTACHMENT | TEXTURE_BINDING | COPY_SRC | COPY_DST

export interface KeptTile {
  /** The tile's drawn region in raster space (empty when the tile holds nothing). */
  readonly rect: R;
  readonly tex: GPUTexture | undefined;
  frame: number;
  /** Testing mode: its marks' strengths relative to the tile, from the frame it was drawn (peaks.ts). */
  peaks?: readonly MarkPeak[];
}

export class RasterCache {
  readonly #device: GPUDevice;
  readonly #enabled: boolean;
  readonly #tiles = new Map<PictureVersion, Map<string, KeptTile>>();
  #frame = 0;
  #budget = CEILING;
  hits = 0;
  drawn = 0;
  /** The grid's tile side in device px. */
  readonly tile: number;
  /** Whether a top-level placement under a scale off the 2^(1/4) ladder may draw through a canonical layer (turns.ts); false: always at its exact transform. */
  readonly turns: boolean;

  /** `tile`: the grid's tile side, TILE when absent; a whole number of device px, at least 64. `turns`: true when absent. */
  constructor(device: GPUDevice, a: { enabled: boolean; tile: number | undefined; turns: boolean | undefined }) {
    const tile = a.tile ?? TILE;
    if (!Number.isInteger(tile) || tile < 64) throw new GpuRenderError({ detail: `rasterTile is a whole number of device px, at least 64; got ${String(tile)}` });
    this.#device = device;
    this.#enabled = a.enabled;
    this.tile = tile;
    this.turns = a.turns ?? true;
  }

  /** A new frame on a view of `view` device px. */
  beginFrame(view: { readonly w: number; readonly h: number }): void {
    this.#frame++;
    this.#budget = viewBudget(view, CEILING);
    this.hits = 0;
    this.drawn = 0;
  }

  /** The kept tile, marked as placed this frame. */
  kept(version: PictureVersion, key: string): KeptTile | undefined {
    if (!this.#enabled) return undefined;
    const t = this.#tiles.get(version)?.get(key);
    if (t === undefined) return undefined;
    t.frame = this.#frame;
    this.hits++;
    return t;
  }

  /** A new texture for a tile of `rect`'s size. */
  texture(rect: R): GPUTexture {
    return this.#device.createTexture({ size: [widthOf(rect), heightOf(rect)], format: "rgba8unorm", usage: USES });
  }

  /** Keep a drawn tile (its texture now belongs to the cache, replacing any tile under its key); disabled, the texture is destroyed once the frame's work is done. */
  store(version: PictureVersion, a: { key: string; rect: R; tex: GPUTexture | undefined }): void {
    this.drawn++;
    if (!this.#enabled) {
      a.tex?.destroy();
      return;
    }
    const map = this.#tiles.get(version) ?? new Map<string, KeptTile>();
    const replaced = map.get(a.key)?.tex;
    if (replaced !== undefined && replaced !== a.tex) replaced.destroy();
    map.set(a.key, { rect: a.rect, tex: a.tex, frame: this.#frame });
    this.#tiles.set(version, map);
  }

  /** Keep the marks' strengths measured in a tile drawn this frame beside it, for frames that reuse it. */
  notePeaks(version: PictureVersion, a: { key: string; peaks: readonly MarkPeak[] }): void {
    const t = this.#tiles.get(version)?.get(a.key);
    if (t !== undefined) t.peaks = a.peaks;
  }

  /** Drop a kept tile now (a still mesh layer whose placement moved, mesh-still.ts). */
  forget(version: PictureVersion, key: string): void {
    this.#drop(version, key);
  }

  /** A texture made by `texture` that will not be kept (a failed frame). */
  discard(tex: GPUTexture): void {
    tex.destroy();
  }

  /** After a frame: destroy the least recently placed tiles while those not placed in the last two frames pass `IDLE_BUDGET`, or all of them pass the budget; never one placed this frame. */
  endFrame(): void {
    const all: { version: PictureVersion; key: string; tile: KeptTile }[] = [];
    for (const [version, map] of this.#tiles) for (const [key, tile] of map) all.push({ version, key, tile });
    const idle = (t: KeptTile): boolean => t.frame < this.#frame - 1;
    let bytes = all.reduce((n, e) => n + tileBytes(e.tile), 0);
    // A kept tile keeps its version's recording alive (the recorder may have dropped it): it counts with the tile.
    const idleCost = (e: { version: PictureVersion; tile: KeptTile }): number => (idle(e.tile) ? tileBytes(e.tile) + weightOf(e.version) : 0);
    let idleBytes = all.reduce((n, e) => n + idleCost(e), 0);
    const budget = this.#budget;
    if (bytes <= budget && idleBytes <= IDLE_BUDGET) return;
    for (const e of all.toSorted((a, b) => a.tile.frame - b.tile.frame)) {
      if ((bytes <= budget && idleBytes <= IDLE_BUDGET) || e.tile.frame === this.#frame) break;
      bytes -= tileBytes(e.tile);
      idleBytes -= idleCost(e);
      this.#drop(e.version, e.key);
    }
  }

  #drop(version: PictureVersion, key: string): void {
    const map = this.#tiles.get(version);
    const t = map?.get(key);
    if (map === undefined || t === undefined) return;
    map.delete(key);
    if (map.size === 0) this.#tiles.delete(version);
    t.tex?.destroy();
  }

  /** Kept tiles holding a texture (empty tiles hold none), and their bytes: every raster texture the cache owns. */
  get held(): { tiles: number; bytes: number } {
    let tiles = 0;
    let bytes = 0;
    for (const map of this.#tiles.values()) {
      for (const t of map.values()) {
        if (t.tex === undefined) continue;
        tiles++;
        bytes += tileBytes(t);
      }
    }
    return { tiles, bytes };
  }

  destroy(): void {
    for (const map of this.#tiles.values()) for (const t of map.values()) t.tex?.destroy();
    this.#tiles.clear();
  }
}

function tileBytes(t: KeptTile): number {
  return t.tex === undefined ? 0 : t.tex.width * t.tex.height * 4;
}
