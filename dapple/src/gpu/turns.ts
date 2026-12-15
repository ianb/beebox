// Canonical layers for turned top-level symbols (scene/turns.ts has the
// transform). A symbol placed outside any symbol's recording, at a rotation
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
import { childLists } from "../scene/nodes.js";
import type { Mat, SymbolVersion, SceneNode } from "../scene/nodes.js";
import { transformed, versionReach } from "../scene/bounds.js";
import { invert } from "../scene/mat.js";
import { turnOf } from "../scene/turns.js";
import type { ClipMask, Item, Job, R } from "./jobs.js";
import { heightOf, inter, isEmpty, widthOf } from "./jobs.js";
import { readsSurroundings } from "./symbol-reads.js";
import { clipBox } from "./rings.js";
import type { WorkTally } from "./work.js";

/** A turned symbol's layer: at most this many device pixels a side, and this many in all. */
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

const mb = (bytes: number): number => Math.round(bytes / 1024 / 1024);
/** Device pixels past the scene's conservative box: the renderer's own reach rounding (an effect's ⌈3σ⌉ + 1, a smear's patch and edge, a mark's edge). */
const PAD = 16;

type Warp = NonNullable<Extract<Item, { k: "layer" }>["warp"]>;

/** How a placement draws: its exact transform, nothing (it paints nothing, or lands out of sight), or a canonical layer. */
type Plan = "exact" | "none" | { readonly key: string; readonly window: R; readonly canon: Mat; readonly scale: number };

/** The fixed region (canonical raster space, device px) a layer of `v` at scale `s` is drawn over; undefined when it paints nothing. */
function windowOf(...[v, s]: [SymbolVersion, number]): R | undefined {
  return reachWindow(v, [s, 0, 0, s, 0, 0]);
}

/** Everything `v` draws or reads under linear part `lin` (raster space, device px), padded; undefined when it paints nothing. */
function reachWindow(...[v, lin]: [SymbolVersion, Mat]): R | undefined {
  const b = versionReach(v, lin);
  if (!(b.x0 <= b.x1 && b.y0 <= b.y1)) return undefined;
  return { x0: Math.floor(b.x0) - PAD, y0: Math.floor(b.y0) - PAD, x1: Math.ceil(b.x1) + PAD, y1: Math.ceil(b.y1) + PAD };
}

const smearCounts = new WeakMap<SymbolVersion, number>();

/** Smudge and wet strokes a version draws, nested symbols' included once per placement. */
function smearsIn(v: SymbolVersion): number {
  const hit = smearCounts.get(v);
  if (hit !== undefined) return hit;
  const count = (nodes: readonly SceneNode[]): number => {
    let total = 0;
    for (const n of nodes) {
      if (n.kind === "shape" && n.style.brush?.brush.kind === "smear") total++;
      if (n.kind === "use" && n.symbol.kind === "symbol") total += smearsIn(n.symbol);
      for (const list of childLists(n, { mask: "both", symbols: false })) total += count(list);
    }
    return total;
  };
  const total = count(v.children);
  smearCounts.set(v, total);
  return total;
}

/**
 * A symbol that reads its surroundings (wash, smudge, hatching), placed at its exact transform: its whole extent
 * under raster transform `rm` (linear part only), drawn as one layer with that extent as its fixed read domain, so
 * its pixels depend on the version, `rm` and the ratio alone, not on what can be seen. "none" when it paints nothing;
 * undefined when the extent is past the turned layers' size limits (the caller draws what can be seen, as before).
 */
export function fixedWindow(...[v, rm]: [SymbolVersion, Mat]): R | "none" | undefined {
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
  const b = transformed(toTarget, rect);
  const box = { x0: Math.floor(b.x0) - 1, y0: Math.floor(b.y0) - 1, x1: Math.ceil(b.x1) + 1, y1: Math.ceil(b.y1) + 1 };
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
  /** This frame's working-memory budget for optional turned and fixed layers. */
  readonly #budget: number;
  readonly #used = new Map<SymbolVersion, Set<string>>();
  /** Kept textures and smear buffers, summed; pooled working storage, the largest per pool size. */
  #summed = 0;
  readonly #pooled = new Map<string, number>();
  /** Canonical layers drawn afresh and reused, target pixels composited through them, placements refused one, and fixed whole layers drawn afresh (`fixedWindow`). */
  readonly stats = { drawn: 0, reused: 0, pixels: 0, refused: 0, fixed: 0 };

  constructor(a: { ratio: number; work: WorkTally; canvas: R }) {
    this.#ratio = a.ratio;
    this.#work = a.work;
    const store = widthOf(a.canvas) * heightOf(a.canvas) * 4;
    this.#budget = Math.min(TURN_FRAME_BYTES, TURN_FRAME_STORES * store);
  }

  /** How placement `m` (device transform, translation snapped) of `v` draws, judged before anything is drawn. */
  plan(...[v, a]: [SymbolVersion, { m: Mat; visible: R; clip: ClipMask | null }]): Plan {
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
    if (!this.#work.refusedTurns.some((r) => r.symbol === v.key && r.detail === refused)) this.#work.refusedTurns.push({ symbol: v.key, detail: refused });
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
  admitFixed(...[v, a]: [SymbolVersion, { key: string; window: R }]): boolean {
    return this.#admit(v, a) === undefined;
  }

  /** Undefined when layer `key` of `v` over `window` may be used this frame; else why not, for the warning. */
  #admit(...[v, a]: [SymbolVersion, { key: string; window: R }]): string | undefined {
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
