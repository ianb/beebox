// Canonical layers for turned top-level pictures (scene/turns.ts has the
// transform). A picture placed outside any picture's recording, at a rotation
// or at a scale off the ladder, draws once as one layer at `C = s·I` over a
// fixed region: its conservative ink box (effects, brushes and nested
// placements included) scaled by `s`, rounded outward and padded. Nothing
// about where it is placed or what can be seen changes that region, so the
// layer's pixels (a wash's drying edge, a smear's pickup, hatching's tone
// range) depend only on the version, `s` and the pixel ratio. The layer is
// composited through the residual transform with bilinear sampling. A layer
// past the size limit, or one that would take a frame past its memory budget,
// is not made: that placement draws at its own transform, as before, and the
// cost warning names it.
import type { Mat, PictureVersion, SceneNode } from "../scene/nodes.js";
import { versionReach } from "../scene/bounds.js";
import { apply, invert } from "../scene/mat.js";
import { turnOf } from "../scene/turns.js";
import type { ClipMask, Item, Job, R } from "./jobs.js";
import { heightOf, inter, isEmpty, widthOf } from "./jobs.js";
import { readsSurroundings } from "./picture-reads.js";
import { clipBox } from "./rings.js";
import type { WorkTally } from "./work.js";

/** A turned picture's layer: at most this many device pixels a side, and this many in all. */
export const TURN_SIDE = 4096;
export const TURN_AREA = 8 * 1024 * 1024;
/**
 * Working memory one frame may give optional canonical and fixed layers (their kept textures and working storage:
 * wash and blur intermediates, smear buffers): the lesser of this and `TURN_FRAME_STORES` RGBA canvas backing stores
 * at the frame's device size, so a phone-sized canvas gets less. Measured 2026-11-22 at ratio 2: mochi's washed board
 * takes 76 MB, the diorama's three washed layers 152 MB, thimble-quay's 208 MB; past the budget a layer falls back
 * to drawing the tiles that can be seen. Which layers a cache keeps is the raster cache's own budget (rasters.ts).
 */
export const TURN_FRAME_BYTES = 128 * 1024 * 1024;
export const TURN_FRAME_STORES = 16;
/**
 * New picture tiles and whole layers one frame may draw on the grid path (their raster copies, padded): the lesser of
 * this and `GRID_FRAME_STORES` canvas backing stores, but never less than `GRID_FRAME_FLOOR`, four full 2048 px tiles
 * (what one picture over even a small canvas can need: tiles are whole grid cells). A tile past it is not drawn that
 * frame, and its picture is named.
 */
export const GRID_FRAME_BYTES = 256 * 1024 * 1024;
export const GRID_FRAME_STORES = 64;
export const GRID_FRAME_FLOOR = 64 * 1024 * 1024;

const mb = (bytes: number): number => Math.round(bytes / 1024 / 1024);
/** A new raster's bytes: its rect and one texel round it. */
const rasterBytes = (rect: R): number => (isEmpty(rect) ? 0 : (widthOf(rect) + 2) * (heightOf(rect) + 2) * 4);
/** Device pixels past the scene's conservative box: the renderer's own reach rounding (an effect's ⌈3σ⌉ + 1, a smear's patch and edge, a mark's edge). */
const PAD = 16;

type Warp = NonNullable<Extract<Item, { k: "layer" }>["warp"]>;

/** How a placement draws: its exact transform, nothing (it paints nothing, or lands out of sight), or a canonical layer. */
type Plan = "exact" | "none" | { readonly key: string; readonly window: R; readonly canon: Mat; readonly scale: number };

/** The fixed region (canonical raster space, device px) a layer of `v` at scale `s` is drawn over; undefined when it paints nothing. */
function windowOf(...[v, s]: [PictureVersion, number]): R | undefined {
  return reachWindow(v, [s, 0, 0, s, 0, 0]);
}

/** Everything `v` draws or reads under linear part `lin` (raster space, device px), padded; undefined when it paints nothing. */
function reachWindow(...[v, lin]: [PictureVersion, Mat]): R | undefined {
  const b = versionReach(v, lin);
  if (!(b.x0 <= b.x1 && b.y0 <= b.y1)) return undefined;
  return { x0: Math.floor(b.x0) - PAD, y0: Math.floor(b.y0) - PAD, x1: Math.ceil(b.x1) + PAD, y1: Math.ceil(b.y1) + PAD };
}

const smearCounts = new WeakMap<PictureVersion, number>();

/** Smudge and wet strokes a version draws, nested pictures' included once per placement. */
function smearsIn(v: PictureVersion): number {
  const hit = smearCounts.get(v);
  if (hit !== undefined) return hit;
  const count = (nodes: readonly SceneNode[]): number => nodes.reduce((sum, n) => sum + nodeSmears(n, count), 0);
  const total = count(v.children);
  smearCounts.set(v, total);
  return total;
}

function nodeSmears(...[n, count]: [SceneNode, (nodes: readonly SceneNode[]) => number]): number {
  switch (n.kind) {
    case "shape":
      return n.style.brush?.brush.kind === "smear" ? 1 : 0;
    case "group":
    case "at":
    case "clip":
      return count(n.children);
    case "mask":
      return count(n.body) + count(n.mask);
    case "place":
      return n.picture.kind === "picture" ? smearsIn(n.picture) : 0;
    case "background":
    case "text":
    case "debug":
    case "light":
      return 0;
  }
}

/**
 * A picture that reads its surroundings (wash, smudge, hatching), placed at its exact transform: its whole extent
 * under raster transform `rm` (linear part only), drawn as one layer with that extent as its fixed read domain, so
 * its pixels depend on the version, `rm` and the ratio alone, not on what can be seen. "none" when it paints nothing;
 * undefined when the extent is past the turned layers' size limits (the caller draws what can be seen, as before).
 */
export function fixedWindow(...[v, rm]: [PictureVersion, Mat]): R | "none" | undefined {
  const window = reachWindow(v, rm);
  if (window === undefined) return "none";
  const [w, h] = [widthOf(window), heightOf(window)];
  return w > TURN_SIDE || h > TURN_SIDE || w * h > TURN_AREA ? undefined : window;
}

/**
 * Raster space → target: the placement's device transform `m` (its translation snapped) after `C⁻¹`. The target box
 * the layer over `rect` (raster space) can touch, grown by the bilinear filter's one texel, and its warp.
 */
function compositeOf(...[rect, at]: [R, { m: Mat; scale: number }]): { box: R; warp: Warp } | undefined {
  const { m, scale } = at;
  const toTarget: Mat = [m[0] / scale, m[1] / scale, m[2] / scale, m[3] / scale, m[4], m[5]];
  const inv = invert(toTarget);
  if (inv === undefined) return undefined;
  const corners = [apply(toTarget, [rect.x0, rect.y0]), apply(toTarget, [rect.x1, rect.y0]), apply(toTarget, [rect.x0, rect.y1]), apply(toTarget, [rect.x1, rect.y1])];
  const xs = corners.map((c) => c[0]);
  const ys = corners.map((c) => c[1]);
  const box = { x0: Math.floor(Math.min(...xs)) - 1, y0: Math.floor(Math.min(...ys)) - 1, x1: Math.ceil(Math.max(...xs)) + 1, y1: Math.ceil(Math.max(...ys)) + 1 };
  return { box, warp: { inverse: [inv[0], inv[1], inv[2], inv[3]], at: [m[4], m[5]] } };
}

/**
 * One frame's turned placements. Each new canonical layer is admitted while its side and area are within the limits
 * and the frame's storage fits `TURN_FRAME_BYTES`: every layer's kept texture; its drawing texture and a wash's or
 * hatching's four intermediates, from the texture pool, which reuses a texture of one size across layers (so the
 * largest per size counts); and each smudge or wet stroke's buffers (36 bytes a pixel of the layer at most), held
 * until the frame ends. Every layer placed counts as if drawn, kept or not, in the order lowering meets them, so what
 * is refused depends on the frame alone, never on a cache.
 */
export class TurnedLayers {
  readonly #ratio: number;
  readonly #work: WorkTally;
  /** This frame's working-memory budgets: optional layers (admission), and new grid tiles. */
  readonly #budget: number;
  readonly #gridBudget: number;
  #gridBytes = 0;
  readonly #used = new Map<PictureVersion, Set<string>>();
  /** Kept textures and smear buffers, summed; pooled working storage, the largest per pool size. */
  #summed = 0;
  readonly #pooled = new Map<string, number>();
  /** Canonical layers drawn afresh and reused, target pixels composited through them, placements refused one, and fixed whole layers drawn afresh (`fixedWindow`). */
  readonly stats = { drawn: 0, reused: 0, pixels: 0, refused: 0, fixed: 0, tilesRefused: 0 };
  /** Whether a tile past the budget waits for a later present (a browser frame) or is drawn anyway. */
  readonly #defer: boolean;

  constructor(a: { ratio: number; work: WorkTally; canvas: R; defer: boolean }) {
    this.#defer = a.defer;
    this.#ratio = a.ratio;
    this.#work = a.work;
    const store = widthOf(a.canvas) * heightOf(a.canvas) * 4;
    this.#budget = Math.min(TURN_FRAME_BYTES, TURN_FRAME_STORES * store);
    this.#gridBudget = Math.max(GRID_FRAME_FLOOR, Math.min(GRID_FRAME_BYTES, GRID_FRAME_STORES * store));
  }

  /**
   * Whether a new raster of `v` over `rect` (a top-level tile's whole grid cell, asked before it is lowered) fits
   * this frame's new-raster budget; false names the picture and counts the refusal. Nothing is charged.
   */
  fits(...[v, rect]: [PictureVersion, R]): boolean {
    // The frame's first new raster is admitted whatever its size, so every present makes progress.
    if (this.#gridBytes === 0 || this.#gridBytes + rasterBytes(rect) <= this.#gridBudget) return true;
    const detail = `its new raster (${widthOf(rect)}×${heightOf(rect)} device px) would take this frame's new picture rasters past ${mb(this.#gridBudget)} MB`;
    const kind = this.#defer ? "raster" : "late";
    if (!this.#work.refusedTurns.some((r) => r.picture === v.key)) this.#work.refusedTurns.push({ picture: v.key, detail, kind });
    // A frame that must be complete (a capture, a browser's last retry) draws it anyway, named.
    if (!this.#defer) return true;
    this.stats.tilesRefused++;
    return false;
  }

  /** Count a new raster over `rect` against the budget, never refusing (a nested tile, or a cell already admitted). */
  charge(rect: R): void {
    this.#gridBytes += rasterBytes(rect);
  }

  /** How placement `m` (device transform, translation snapped) of `v` draws, judged before anything is drawn. */
  plan(...[v, a]: [PictureVersion, { m: Mat; visible: R; clip: ClipMask | null }]): Plan {
    const turn = turnOf(a.m, this.#ratio);
    if (turn.kind !== "canonical") return "exact";
    const s = turn.scale;
    const window = windowOf(v, s);
    if (window === undefined) return "none";
    const reach = compositeOf(window, { m: a.m, scale: s });
    if (reach === undefined || isEmpty(inter(clipBox(a.clip, reach.box), a.visible))) return "none";
    const key = `canon|${turn.step}|${this.#ratio}`;
    const refused = this.#admit(v, { key, window });
    if (refused === undefined) return { key, window, canon: [s, 0, 0, s, 0, 0], scale: s };
    this.stats.refused++;
    if (!this.#work.refusedTurns.some((r) => r.picture === v.key && r.detail === refused)) this.#work.refusedTurns.push({ picture: v.key, detail: refused });
    return "exact";
  }

  /** The layer item's box (in the placement's clip) and warp for canonical layer `job`; undefined when nothing shows. */
  composite(...[job, a]: [Job, { m: Mat; scale: number; clip: ClipMask | null; visible: R }]): { box: R; warp: Warp } | undefined {
    if (isEmpty(job.rect)) return undefined;
    const placed = compositeOf(job.rect, a);
    if (placed === undefined) return undefined;
    const box = clipBox(a.clip, placed.box);
    if (isEmpty(box)) return undefined;
    const seen = inter(box, a.visible);
    if (!isEmpty(seen)) this.stats.pixels += widthOf(seen) * heightOf(seen);
    return { box, warp: placed.warp };
  }

  /**
   * Whether `v`'s fixed whole layer (`fixedWindow`) over `window` may be made this frame: the same cache-independent
   * check as a turned layer's, working storage counted. False: the caller draws the tiles that can be seen instead.
   */
  admitFixed(...[v, a]: [PictureVersion, { key: string; window: R }]): boolean {
    return this.#admit(v, a) === undefined;
  }

  /** Undefined when layer `key` of `v` over `window` may be used this frame; else why not, for the warning. */
  #admit(...[v, a]: [PictureVersion, { key: string; window: R }]): string | undefined {
    const used = this.#used.get(v) ?? new Set<string>();
    if (used.has(a.key)) return undefined;
    const [w, h] = [widthOf(a.window), heightOf(a.window)];
    if (w > TURN_SIDE || h > TURN_SIDE || w * h > TURN_AREA) return `its turned layer would be ${w}×${h} device px, over the limit of ${TURN_SIDE} px a side and ${TURN_AREA / 1024 / 1024} M px`;
    const bytes = w * h * 4;
    const size = `${Math.ceil(w / 64)}x${Math.ceil(h / 64)}`;
    const pooled = Math.max(this.#pooled.get(size) ?? 0, bytes * (readsSurroundings(v) ? 5 : 1));
    const summed = this.#summed + bytes + smearsIn(v) * w * h * 36;
    let total = summed + pooled;
    for (const [k, b] of this.#pooled) if (k !== size) total += b;
    if (total > this.#budget) return `this frame's turned layers would take ${Math.ceil(total / 1024 / 1024)} MB, over the ${mb(this.#budget)} MB a frame may use`;
    this.#summed = summed;
    this.#pooled.set(size, pooled);
    used.add(a.key);
    this.#used.set(v, used);
    return undefined;
  }
}
