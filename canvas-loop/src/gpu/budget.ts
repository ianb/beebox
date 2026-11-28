// The cost warning: a frame's work counters (work.ts) against a budget, and a
// message naming the drawings responsible and the change that fixes them.
// Counters stay in native units, so ratio 1 and ratio 2 have budgets of their
// own (a blur's path, its passes and tile crossings change in steps with the
// ratio); any other ratio is judged against ratio 2's. Measured 2026-11-22
// on the seven demo sketches of 2026-11-21 (pinned copies, their events
// files) and every example: ratio 1 with the CLI's sparse captures (every 30
// frames and each event), ratio 2 with every frame (`--timing`). Largest
// frame; for brush preparations and tile pixels, the largest after the first.
//
// sketch                 r1 reads  r2 reads  passes  r2 brush  r2 tiles  r2 clip  r2 light  warns
// gallery detail         27 M      87 M      125     0         0         0        0         passes
// card stack             51 M      209 M     75      0.9 M     2.4 M     0        0         reads, tiles
// watercolour diorama    88 M      353 M     41      261 M     3.2 M     1,522 M  0         reads, brush, tiles, clip
// spring tiles (before)  12 M      65 M      80      0         0         0        0         —
// depth gallery          5.1 M     28 M      73      0         0         0        0         —
// stars celebration      10 M      34 M      24      0         0         0        0         —
// examples, largest      14 M      95 M      29      3.2 M     0.85 M    0        78 M      —
//
// The card stack's row is from before turned pictures kept one layer per scale step
// (gpu/turns.ts): it now reads 83 M and redraws 0.70 M tile pixels at most, and does not warn.
// Pixel reads decide; passes catch only extreme submission overhead: the pass
// counts of healthy and slow sketches were too close (73 and 80) to separate,
// and the spring tiles before their fix now draw in 5.6 ms (GPU, p50) at ratio
// 2 on the reduced-resolution blurs. Brush preparations afresh: the diorama
// 163-187 a frame, every example 4 or fewer after its first frame. The budget
// was 60 until 2026-11-22: every frame of 61-119 preparations in the diorama,
// mochi and thimble quay pieces (16 at ratio 2, every frame) ran in at most 11
// ms GPU and 17 ms CPU, and the slow diorama's were its fixed copy's (its cost
// was its clip and effects). Strokes changed every frame, timed: 150 of them
// across the canvas take 14 ms CPU a frame (p50), 300 take 28 ms; 120 keeps
// that margin under 16 ms. Clip edge
// tests at ratio 1: the diorama 381 M, nothing else. Lighting at ratio 1:
// night-room 11 M; thirty large bevels under four lights 668 M at ratio 2.
// Pixels composited from layers (2026-11-22, after turned pictures): at most
// 4.5 M at ratio 1 and 18 M at ratio 2 among the demos (the diorama), 1.7 M
// among the examples, 7.7 M at ratio 1 among the larger pieces; budgets
// 15 M and 60 M. Distinct picture keys: at most 61 in any demo, example or
// piece (pointer forest); the run warns at 400.
// Before moving a budget, re-measure: `run --timing --ratio 2` ends with the
// most work in one frame; at ratio 1, the warnings.
import type { Counter, Share, Work } from "./work.js";
import { COUNTERS } from "./work.js";
import { MAX_DEVICE_REACH, MAX_DEVICE_SIGMA } from "./effects.js";

export type { Counter, Share, Source, Work } from "./work.js";
export { COUNTERS, emptyWork } from "./work.js";

export interface Budget {
  /** The ratio the limits were calibrated at. */
  readonly ratio: 1 | 2;
  readonly limits: Readonly<Record<Counter, number>>;
}

const BUDGETS: Readonly<Record<1 | 2, Budget>> = {
  1: { ratio: 1, limits: { effectReads: 30e6, effectPasses: 100, brushMisses: 120, brushArea: 10e6, tileArea: 0.5e6, clipEdges: 150e6, lightReads: 75e6, composited: 15e6 } },
  2: { ratio: 2, limits: { effectReads: 120e6, effectPasses: 100, brushMisses: 120, brushArea: 40e6, tileArea: 1.5e6, clipEdges: 600e6, lightReads: 300e6, composited: 60e6 } },
};

/** The budget a frame at `ratio` device pixels per logical pixel is judged against. */
export function budgetFor(ratio: number): Budget {
  return ratio === 1 ? BUDGETS[1] : BUDGETS[2];
}

const millions = (n: number): string => `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)} M`;

/** How each counter reads in a message, and what to do about it. */
const WORDS: Readonly<Record<Counter, { readonly amount: (n: number) => string; readonly fix: string }>> = {
  effectReads: {
    amount: (n) => `${millions(n)} texel reads by effects`,
    fix: "Each glow, shadow, blur, wash or lighting reads its whole layer once per kernel tap, every frame it is drawn. Put shapes that share an effect in one group with the effect, draw a soft glow as a radial gradient, or keep the drawing in a picture so it is drawn once",
  },
  effectPasses: {
    amount: (n) => `${n} effect passes`,
    fix: "Each shape or group with `effects` is a layer of its own with two to six passes. Put shapes that share an effect in one group with the effect, or keep them in a picture so they are drawn once",
  },
  brushMisses: {
    amount: (n) => `${n} brushed strokes prepared afresh`,
    fix: "A brushed stroke is prepared again when its points, brush or scale change. Keep finished strokes unchanged (or in a picture) and change only the stroke being painted",
  },
  brushArea: {
    amount: (n) => `${millions(n)} device pixels of brush dabs`,
    fix: "Brushed strokes are laid dab by dab every frame they are drawn. Keep finished strokes in a picture (drawn once, then reused) and draw only the strokes still changing",
  },
  lightReads: {
    amount: (n) => `${millions(n)} texel reads by lighting`,
    fix: "A lit group shades every pixel of its layer once per light, and each bevelled shape blurs its own layer for the rim. Use fewer lights or smaller lit groups, bevel fewer shapes, or keep still lit parts in a picture placed outside the lit group",
  },
  composited: {
    amount: (n) => `${millions(n)} pixels composited from layers`,
    fix: "Each group, picture placement and turned picture is laid onto what is below it pixel by pixel, every frame, kept raster or not; many large ones over each other add up. Place fewer large pictures over one another, keep a stack that does not change in one picture, or draw small parts instead of whole-canvas layers",
  },
  clipEdges: {
    amount: (n) => `${millions(n)} clip edge tests`,
    fix: "A clip that is not one simple shape (a wobbly or self-crossing outline, or several shapes) tests every edge of its outline at every pixel of its box, every frame. Clip to a rectangle or ellipse, use fewer points, or keep the outline in a picture and use it as a `mask`",
  },
  tileArea: {
    amount: (n) => `${millions(n)} device pixels of picture tiles redrawn`,
    fix: "A picture is drawn again for each new version. Moving or turning it reuses its raster, and so does scaling it within one step of about 19%; scaling past a step draws it again at the new step. Keep a version steady while it moves, and avoid scaling it back and forth across a step",
  },
};

const TOP = 3;
/** Distinct picture keys a run may paint before it warns: a key made new each frame defeats the raster cache. */
export const MAX_PICTURE_KEYS = 400;
/** Warnings per counter in one watch: a scene whose top drawing keeps changing is reported twice, not every frame. */
const PER_COUNTER = 2;

function drawings(by: readonly Share[], counter: Counter): string {
  const named = by.slice(0, TOP).map((s) => `${s.source.label} (${WORDS[counter].amount(s.amount)})`);
  const rest = by.length - TOP;
  return rest > 0 ? `${named.join(", ")} and ${rest} more` : named.join(", ");
}

/**
 * Watches rendered frames for work over budget: the first frame over a
 * counter's budget warns (brush preparations and picture tiles from the
 * second frame watched on, since the first fills those caches), naming its top drawings; the same counter warns
 * again only when a different drawing tops it, and at most twice. `inspected` says which frames
 * are watched, for the message.
 */
export class CostWatch {
  readonly #inspected: string;
  readonly #warned = new Set<string>();
  readonly #count = new Map<Counter, number>();
  readonly #clamped = new Set<string>();
  readonly #refused = new Set<string>();
  /** Pictures drawn in an earlier frame watched: a picture's first paint is a one-off, like the first frame. Kept to `MAX_PICTURE_KEYS`. */
  readonly #painted = new Set<string>();
  #tooMany = false;
  #first = true;

  constructor(inspected: string) {
    this.#inspected = inspected;
  }

  /** Said once each: effects cut to the device-space ceiling, and turned pictures refused one layer. */
  #notices(...[work, frame]: [Work, number]): string[] {
    const out: string[] = [];
    for (const s of work.clamped) {
      if (this.#clamped.has(s.key)) continue;
      this.#clamped.add(s.key);
      out.push(`frame ${frame}: the effects of ${s.label} reach past what the renderer draws (a blur's σ up to ${MAX_DEVICE_SIGMA} device pixels, a shadow's offset and blur together up to ${MAX_DEVICE_REACH}); they are drawn cut to it. A scale-up widens a blur in device pixels: blur less inside it.`);
    }
    for (const r of work.refusedTurns) {
      if (this.#refused.has(r.picture)) continue;
      this.#refused.add(r.picture);
      out.push(r.kind === "raster" || r.kind === "late"
        ? `frame ${frame}: picture ${JSON.stringify(r.picture)} ${r.kind === "raster" ? "was not drawn" : "would wait for a later frame in a browser"}: ${r.detail}. Draw fewer large new pictures at once, or smaller ones.`
        : `frame ${frame}: picture ${JSON.stringify(r.picture)} is turned or scaled, but ${r.detail}, so it is drawn again at each new rotation and scale. Place it smaller, split it into smaller pictures, or turn fewer large pictures at once.`);
    }
    return out;
  }

  /**
   * Warnings for frame `frame`'s `work` at `ratio`; empty when within budget or already said. `cold`: the host
   * emptied the caches (a wake after sleep, a released renderer), so this frame refills them: its brush preparations
   * and picture tiles are not judged, and use none of the counters' warnings.
   */
  check(...[work, at]: [Work, { frame: number; ratio: number; cold?: boolean }]): string[] {
    const budget = budgetFor(at.ratio);
    const out = this.#notices(work, at.frame);
    // The first frame prepares every stroke and draws every picture tile: those counters are judged from the next frame on.
    const cold = this.#first || at.cold === true;
    this.#first = false;
    // A picture's first paint (the frame that first draws one of its tiles) is a one-off: that frame's work in it is
    // not judged. A picture drawn again (a new version, turn or scale), or replayed inline in a lit group, is.
    // Only keys the watch can still remember are exempt: past MAX_PICTURE_KEYS a new key is judged like any other.
    const first = new Set<string>();
    let unkept: string | undefined;
    for (const s of work.by.tileArea) {
      const p = s.source.picture;
      if (p === undefined || this.#painted.has(p) || first.has(p)) continue;
      if (this.#painted.size + first.size < MAX_PICTURE_KEYS) first.add(p);
      else unkept ??= p;
    }
    // Work inside a newly painted picture at any depth (a lamp in a town drawn for the first time) is that paint's,
    // unless a picture nearer the work was painted before: a painted child drawn again inside a fresh wrapper is judged.
    const fresh = (s: Share): boolean => {
      const chain = s.source.pictures ?? (s.source.picture === undefined ? [] : [s.source.picture]);
      for (let i = chain.length - 1; i >= 0; i--) {
        const p = chain[i] ?? "";
        if (first.has(p)) return true;
        if (this.#painted.has(p)) return false;
      }
      return false;
    };
    const judged = (c: Counter): Share[] => work.by[c].filter((s) => !fresh(s));
    for (const counter of COUNTERS) {
      if (cold && (counter === "brushMisses" || counter === "tileArea")) continue;
      const by = judged(counter);
      const unjudged = work.by[counter].reduce((n, s) => n + (fresh(s) ? s.amount : 0), 0);
      const total = work.totals[counter] - unjudged;
      const limit = budget.limits[counter];
      if (total <= limit) continue;
      const key = `${counter}|${by[0]?.source.key ?? ""}`;
      const said = this.#count.get(counter) ?? 0;
      if (this.#warned.has(key) || said >= PER_COUNTER) continue;
      this.#warned.add(key);
      this.#count.set(counter, said + 1);
      const words = WORDS[counter];
      const last = said + 1 === PER_COUNTER ? " Later frames over this budget are not reported." : "";
      out.push(`slow frame ${at.frame}: ${words.amount(total)}, over the budget of ${words.amount(limit)} for ratio ${budget.ratio}${at.ratio === budget.ratio ? "" : ` (judging ratio ${at.ratio})`}. Most from ${drawings(by, counter)}. ${words.fix}. Inspected: ${this.#inspected}.${last}`);
    }
    for (const p of first) this.#painted.add(p);
    if (unkept !== undefined && !this.#tooMany) {
      this.#tooMany = true;
      out.push(`frame ${at.frame}: this run has drawn more than ${MAX_PICTURE_KEYS} different picture keys (the latest ${JSON.stringify(unkept)}). A picture is kept by its key; a key made new each frame (a frame number or position in it) draws the picture afresh every time. Use a fixed key and put what changes in \`deps\`.`);
    }
    return out;
  }
}

// The refused-tile retry (the browser surface): when a present refused new
// picture tiles for its frame's budget (turns.ts), the surface presents the
// same scene again: each present keeps what it drew, so a still scene fills
// in. After RETRIES refusing presents in a row (of any scene: an animation
// that keeps refusing counts too), the next present draws everything still
// missing, whatever the budget, so no gap persists. A present with nothing
// refused, or a complete one, starts the count again.
/** Presents of one scene again while it refuses picture tiles, before one that draws everything. */
export const RETRIES = 30;

export class TileRetries<S> {
  #count = 0;
  /** Whether the next present must draw everything. */
  #complete = false;

  /** Whether the present about to run draws everything; asking clears it. */
  takeComplete(): boolean {
    const c = this.#complete;
    this.#complete = false;
    return c;
  }

  /**
   * After a present: whether to present again. Refusing presents count in a row whatever the scene, so an animation
   * that keeps refusing the same tile reaches its complete present too; `scene` is the caller's to present again.
   */
  after(p: { scene: S; refused: boolean; complete: boolean }): boolean {
    if (p.complete || !p.refused) {
      this.#count = 0;
      return false;
    }
    this.#count++;
    this.#complete = this.#count >= RETRIES;
    return true;
  }
}
