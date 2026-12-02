// R7 for a picture placed outside a lit group: through kept tiles (draft
// 2.6), or, for a placement outside any picture's recording at a turn or at a
// scale off the ladder, through its canonical layer (turns.ts). The
// placement's device translation snaps to whole device pixels and is taken
// out; the picture draws in that raster space, cut into the fixed tile grid
// (or as one layer over the tiles it can be seen in when it reads its
// surroundings), and each tile seen is a layer moved back by the snapped
// translation. Tiles are disjoint, so compositing each with the placement's
// opacity and blend is compositing the one layer. A tile or layer drawn this
// frame is shared by every placement that needs it. Lowering a picture's
// body is the caller's (`lower`).
import type { BlendMode } from "../core/paint.js";
import { BLEND_MODES } from "../core/compose.js";
import type { ColorParser } from "../scene/colors.js";
import { versionReach, versionRect } from "../scene/bounds.js";
import { linearKey } from "../scene/hash.js";
import type { Mat, PictureVersion, PixelsVersion, PlaceNode } from "../scene/nodes.js";
import type { ClipMask, Item, Job, R } from "./jobs.js";
import { EMPTY, inter, isEmpty, pad } from "./jobs.js";
import { readsSurroundings } from "./picture-reads.js";
import type { RasterCache } from "./rasters.js";
import { TILE, gridPhase, tilesOver, wholeLayer } from "./rasters.js";
import { clipBox, fillRings } from "./rings.js";
import { TurnedLayers, fixedWindow } from "./turns.js";
import type { WorkTally } from "./work.js";

/** A box rounded out to whole pixels: an estimate of a tile's raster before it is lowered (bounds.ts boxes are conservative for most kinds). */
const reachRect = (b: { x0: number; y0: number; x1: number; y1: number }): R => ({ x0: Math.floor(b.x0) - 1, y0: Math.floor(b.y0) - 1, x1: Math.ceil(b.x1) + 1, y1: Math.ceil(b.y1) + 1 });

export const modeOf = (b: BlendMode): number => BLEND_MODES.indexOf(b);

/** A version's box as a rect geometry (a self-sizing picture's from its drawing), where its `background` fills. */
export const rectOf = (v: PictureVersion | PixelsVersion): { kind: "rect"; x: number; y: number; w: number; h: number } => {
  const r = versionRect(v);
  return { kind: "rect", x: r.x0, y: r.y0, w: r.x1 - r.x0, h: r.y1 - r.y0 };
};

/** Where a placement lands: the job it draws into, its clip, what can be seen, and whether it is outside every picture's recording. */
export interface PlaceTarget {
  readonly job: Job;
  readonly clip: ClipMask | null;
  readonly visible: R;
  readonly top: boolean;
}

/** How the caller lowers `v`'s body in raster space: under `rm`, seen in `region`, its background filling `ground`. */
export type LowerBody<H> = (...a: [PictureVersion, { key: string; here: H; rm: Mat; region: { visible: R; seen: R | undefined }; ground: readonly (readonly number[])[] }]) => Job;

export class PicturePlacer<H extends PlaceTarget> {
  readonly #rasters: RasterCache;
  readonly #ratio: number;
  readonly #colors: ColorParser;
  readonly #lower: LowerBody<H>;
  readonly #turned: TurnedLayers;
  /** Picture tiles and layers lowered this frame, shared by every placement that needs them. */
  readonly #drawing = new Map<PictureVersion, Map<string, Job>>();
  /** Per picture key: tiles lowered this frame and their CPU milliseconds (`FrameStats.pictures`). */
  readonly #cost = new Map<string, { key: string; tiles: number; ms: number }>();

  constructor(a: { rasters: RasterCache; ratio: number; colors: ColorParser; work: WorkTally; lower: LowerBody<H>; canvas: R; defer: boolean }) {
    this.#rasters = a.rasters;
    this.#ratio = a.ratio;
    this.#colors = a.colors;
    this.#lower = a.lower;
    this.#turned = new TurnedLayers({ ratio: a.ratio, work: a.work, canvas: a.canvas, defer: a.defer });
  }

  /** Canonical layers drawn afresh and reused, target pixels composited through them, and placements refused one (`FrameStats.turns`). */
  get turns(): TurnedLayers["stats"] {
    return this.#turned.stats;
  }

  /** Per picture key, the tiles drawn afresh and the CPU milliseconds they took (nested pictures count in each). */
  get costs(): { key: string; tiles: number; ms: number }[] {
    return [...this.#cost.values()];
  }

  /** Place `n` (picture `version`) under `m`, its device transform with the translation snapped. */
  place(...[n, a]: [PlaceNode, { version: PictureVersion; m: Mat; here: H }]): void {
    if (!(a.here.top && this.#rasters.turns && this.#placeTurned(n, a))) this.#placeTiles(n, a);
  }

  #item(...[n, a]: [PlaceNode, { job: Job; box: R; here: H; shift?: readonly [number, number]; warp?: Extract<Item, { k: "layer" }>["warp"] }]): void {
    const box = clipBox(a.here.clip, a.box);
    if (isEmpty(box)) return;
    const moved = { ...(a.shift === undefined ? {} : { shift: a.shift }), ...(a.warp === undefined ? {} : { warp: a.warp }) };
    a.here.job.items.push({ k: "layer", job: a.job, mask: undefined, opacity: n.opacity, mode: modeOf(n.blend), erase: n.erase, ...moved, box, clip: a.here.clip, tint: n.tint === undefined ? undefined : this.#colors(n.tint), multiply: n.multiply === undefined ? undefined : this.#colors(n.multiply) });
  }

  #placeTiles(...[n, a]: [PlaceNode, { version: PictureVersion; m: Mat; here: H }]): void {
    const { version: v, m, here } = a;
    const [ix, iy] = [Math.round(m[4]), Math.round(m[5])];
    const rm: Mat = [m[0], m[1], m[2], m[3], 0, 0];
    const vis = { x0: here.visible.x0 - ix, y0: here.visible.y0 - iy, x1: here.visible.x1 - ix, y1: here.visible.y1 - iy };
    if (isEmpty(vis)) return;
    const raster = `${linearKey(rm)}|${this.#ratio}`;
    const ground = fillRings(rectOf(v), rm);
    // A picture that reads its surroundings draws its whole extent once, keyed by its transform alone: a move or a
    // change in what can be seen reuses it (one over the size limits draws what can be seen, below).
    const fixed = readsSurroundings(v) && here.top ? fixedWindow(v, rm) : undefined;
    if (fixed === "none") return;
    if (fixed !== undefined) {
      // Out of sight: nothing looked up or drawn. Over the frame's budget for such layers: the tiles that can be seen.
      if (isEmpty(inter(clipBox(here.clip, { x0: fixed.x0 + ix, y0: fixed.y0 + iy, x1: fixed.x1 + ix, y1: fixed.y1 + iy }), here.visible))) return;
      const key = `${raster}|fixed`;
      if (this.#turned.admitFixed(v, { key, window: fixed })) {
        // As a turned layer: transparent past its drawn extent (no `hold`), one transparent texel round it.
        const job = this.#tileJob(v, { key, region: { visible: fixed, seen: undefined }, rm, ground, here, fixed: true });
        if (!isEmpty(job.rect)) this.#item(n, { job, here, shift: [ix, iy], box: { x0: job.rect.x0 + ix, y0: job.rect.y0 + iy, x1: job.rect.x1 + ix, y1: job.rect.y1 + iy } });
        return;
      }
    }
    // The grid starts at the corner of what the picture draws, so a small picture drawn across its origin is one tile
    // and its placements batch. One that reads its surroundings keeps the origin grid: its one layer must fit TILE_MAX.
    const reads = readsSurroundings(v);
    const side = reads ? TILE : this.#rasters.tile;
    const grid = tilesOver(vis, { phase: reads ? [0, 0] : gridPhase(versionReach(v, rm), side), tile: side });
    const tiles = reads ? [wholeLayer(grid, { raster, name: v.key })] : grid.map((t) => ({ key: `${raster}|${t.x0},${t.y0}`, tile: t }));
    for (const { key, tile } of tiles) {
      const job = this.#tileJob(v, { key, region: { visible: tile, seen: tile }, rm, ground, here });
      if (isEmpty(job.rect)) continue;
      this.#item(n, { job, here, shift: [ix, iy], box: { x0: job.rect.x0 + ix, y0: job.rect.y0 + iy, x1: job.rect.x1 + ix, y1: job.rect.y1 + iy } });
    }
  }

  /** R7 through a turned picture's canonical layer (turns.ts); false when the placement keeps its exact transform. */
  #placeTurned(...[n, a]: [PlaceNode, { version: PictureVersion; m: Mat; here: H }]): boolean {
    const { version: v, m, here } = a;
    const plan = this.#turned.plan(v, { m, visible: here.visible, clip: here.clip });
    if (plan === "exact" || plan === "none") return plan === "none";
    const job = this.#tileJob(v, { key: plan.key, region: { visible: plan.window, seen: undefined }, rm: plan.canon, ground: fillRings(rectOf(v), plan.canon), here });
    const placed = this.#turned.composite(job, { m, scale: plan.scale, clip: here.clip, visible: here.visible });
    if (placed !== undefined) this.#item(n, { job, here, ...placed });
    return true;
  }

  /**
   * One tile of `v` in raster space: kept, drawn earlier this frame, or lowered now (and kept once drawn). A canonical
   * layer (`region.seen` undefined) keeps its whole drawn extent and one more transparent texel round it for the filter.
   */
  #tileJob(...[v, a]: [PictureVersion, { key: string; region: { visible: R; seen: R | undefined }; rm: Mat; ground: readonly (readonly number[])[]; here: H; fixed?: boolean }]): Job {
    const { key } = a;
    // A fixed whole layer is drawn as a canonical layer is (transparent round it), but is not a turned one's statistic.
    const canonical = a.region.seen === undefined;
    const turned = canonical && a.fixed !== true;
    const kept = this.#rasters.kept(v, key);
    if (kept !== undefined) {
      if (turned) this.#turned.stats.reused++;
      return { name: `kept tile ${key} of "${v.key}"`, rect: kept.rect, items: [], clips: [], fx: undefined, tex: kept.tex, keptPeaks: kept.peaks, picture: v.key };
    }
    const drawing = this.#drawing.get(v)?.get(key);
    if (drawing !== undefined) return drawing;
    // A top-level grid tile whose whole cell is past the frame's budget for new rasters is refused before it is
    // lowered (named): its placements skip it this frame, nothing is kept, and it is not shared with a nested
    // placement of the same tile, which draws its own. A nested tile is always drawn, so no kept tile misses a part.
    if (!canonical && a.here.top && !this.#turned.fits(v, inter(a.region.visible, reachRect(versionReach(v, a.rm))))) return { name: `refused tile ${key} of "${v.key}"`, rect: EMPTY, items: [], clips: [], fx: undefined };
    const t0 = performance.now();
    const lowered = this.#lower(v, a);
    if (!canonical && !isEmpty(lowered.rect)) this.#turned.charge(lowered.rect);
    const job = lowered;
    if (canonical && !isEmpty(job.rect)) {
      job.rect = pad(job.rect, 1);
      if (turned) this.#turned.stats.drawn++;
      else this.#turned.stats.fixed++;
    }
    const cost = this.#cost.get(v.key) ?? { key: v.key, tiles: 0, ms: 0 };
    this.#cost.set(v.key, { key: v.key, tiles: cost.tiles + 1, ms: cost.ms + performance.now() - t0 });
    if (isEmpty(job.rect)) this.#rasters.store(v, { key, rect: EMPTY, tex: undefined });
    else job.keep = { version: v, key };
    const map = this.#drawing.get(v) ?? new Map<string, Job>();
    map.set(key, job);
    this.#drawing.set(v, map);
    return job;
  }
}
