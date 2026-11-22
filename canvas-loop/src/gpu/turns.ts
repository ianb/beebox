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
import type { Mat, PictureVersion } from "../scene/nodes.js";
import { versionInk } from "../scene/bounds.js";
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
/** Bytes of canonical layers one frame may use, with the largest one's working storage (wash and blur intermediates, smear buffers). */
export const TURN_FRAME_BYTES = 64 * 1024 * 1024;
/** Device pixels past the scene's conservative box: the renderer's own reach rounding (an effect's ⌈3σ⌉ + 1, a smear's patch and edge, a mark's edge). */
const PAD = 16;

type Warp = NonNullable<Extract<Item, { k: "layer" }>["warp"]>;

/** How a placement draws: its exact transform, nothing (it paints nothing, or lands out of sight), or a canonical layer. */
type Plan = "exact" | "none" | { readonly key: string; readonly window: R; readonly canon: Mat; readonly scale: number };

/** The fixed region (canonical raster space, device px) a layer of `v` at scale `s` is drawn over; undefined when it paints nothing. */
function windowOf(...[v, s]: [PictureVersion, number]): R | undefined {
  const b = versionInk(v);
  if (!(b.x0 <= b.x1 && b.y0 <= b.y1)) return undefined;
  return { x0: Math.floor(b.x0 * s) - PAD, y0: Math.floor(b.y0 * s) - PAD, x1: Math.ceil(b.x1 * s) + PAD, y1: Math.ceil(b.y1 * s) + PAD };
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
 * and the frame's layers plus the largest one's working storage fit `TURN_FRAME_BYTES`. Every layer placed counts,
 * kept or drawn, in the order lowering meets them, so what is refused depends on the frame alone, never on a cache.
 */
export class TurnedLayers {
  readonly #ratio: number;
  readonly #work: WorkTally;
  readonly #used = new Map<PictureVersion, Set<string>>();
  #bytes = 0;
  #working = 0;
  /** Canonical layers drawn afresh and reused, target pixels composited through them, and placements refused one. */
  readonly stats = { drawn: 0, reused: 0, pixels: 0, refused: 0 };

  constructor(a: { ratio: number; work: WorkTally }) {
    this.#ratio = a.ratio;
    this.#work = a.work;
  }

  /** How placement `m` (device transform, translation snapped) of `v` draws, judged before anything is drawn. */
  plan(...[v, a]: [PictureVersion, { m: Mat; visible: R }]): Plan {
    const turn = turnOf(a.m, this.#ratio);
    if (turn.kind !== "canonical") return "exact";
    const s = turn.scale;
    const window = windowOf(v, s);
    if (window === undefined) return "none";
    const reach = compositeOf(window, { m: a.m, scale: s });
    if (reach === undefined || isEmpty(inter(reach.box, a.visible))) return "none";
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

  /** Undefined when layer `key` of `v` over `window` may be used this frame; else why not, for the warning. */
  #admit(...[v, a]: [PictureVersion, { key: string; window: R }]): string | undefined {
    const used = this.#used.get(v) ?? new Set<string>();
    if (used.has(a.key)) return undefined;
    const [w, h] = [widthOf(a.window), heightOf(a.window)];
    if (w > TURN_SIDE || h > TURN_SIDE || w * h > TURN_AREA) return `its turned layer would be ${w}×${h} device px, over the limit of ${TURN_SIDE} px a side and ${TURN_AREA / 1024 / 1024} M px`;
    const bytes = w * h * 4;
    // A picture that reads its surroundings (a wash: its blur and two wide passes) needs about four layers' more while it draws.
    const working = Math.max(this.#working, bytes * (readsSurroundings(v) ? 4 : 1));
    const total = this.#bytes + bytes + working;
    if (total > TURN_FRAME_BYTES) return `this frame's turned layers would take ${Math.ceil(total / 1024 / 1024)} MB, over the ${TURN_FRAME_BYTES / 1024 / 1024} MB a frame may use`;
    this.#bytes += bytes;
    this.#working = working;
    used.add(a.key);
    this.#used.set(v, used);
    return undefined;
  }
}
