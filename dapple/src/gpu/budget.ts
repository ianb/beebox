// The cost warning: a tick's work counters (work.ts) against a budget, and a
// message naming the drawings responsible and the change that fixes them.
// Counters stay in native units, so ratio 1 and ratio 2 have budgets of their
// own (a blur's path, its passes and tile crossings change in steps with the
// ratio); any other ratio is judged against ratio 2's. Measured 2026-11-22
// on the seven demo sketches of 2026-11-21 (pinned copies, their events
// files) and every example: ratio 1 with the CLI's sparse captures (every 30
// ticks and each event), ratio 2 with every tick (`--timing`). Largest
// tick; for brush preparations and tile pixels, the largest after the first.
//
// sketch                 r1 reads  r2 reads  passes  r2 brush  r2 tiles  r2 clip  r2 light  warns
// gallery detail         27 M      87 M      125     0         0         0        0         passes
// card stack             51 M      209 M     75      0.9 M     2.4 M     0        0         reads, tiles
// watercolor diorama    88 M      353 M     41      261 M     3.2 M     1,522 M  0         reads, brush, tiles, clip
// spring tiles (before)  12 M      65 M      80      0         0         0        0         —
// depth gallery          5.1 M     28 M      73      0         0         0        0         —
// stars celebration      10 M      34 M      24      0         0         0        0         —
// examples, largest      14 M      95 M      29      3.2 M     0.85 M    0        78 M      —
//
// The card stack's row is from before turned symbols kept one layer per scale step
// (gpu/turns.ts): it now reads 83 M and redraws 0.70 M tile pixels at most, and does not warn.
// Pixel reads decide; passes catch only extreme submission overhead: the pass
// counts of healthy and slow sketches were too close (73 and 80) to separate,
// and the spring tiles before their fix now draw in 5.6 ms (GPU, p50) at ratio
// 2 on the reduced-resolution blurs. Brush preparations afresh: the diorama
// 163-187 a tick, every example 4 or fewer after its first tick. The budget
// was 60 until 2026-11-22: every tick of 61-119 preparations in the diorama,
// mochi and thimble quay pieces (16 at ratio 2, every tick) ran in at most 11
// ms GPU and 17 ms CPU, and the slow diorama's were its fixed copy's (its cost
// was its clip and effects). Strokes changed every tick, timed: 150 of them
// across the canvas take 14 ms CPU a tick (p50), 300 take 28 ms; 120 keeps
// that margin under 16 ms. Clip edge
// tests at ratio 1: the diorama 381 M, nothing else. Lighting at ratio 1:
// night-room 11 M; thirty large bevels under four lights 668 M at ratio 2.
// Pixels composited from layers (2026-11-22, after turned symbols): at most
// 4.5 M at ratio 1 and 18 M at ratio 2 among the demos (the diorama), 1.7 M
// among the examples, 7.7 M at ratio 1 among the larger pieces; budgets
// 15 M and 60 M. Distinct symbol keys: at most 61 in any demo, example or
// piece (pointer forest); the run warns at 400.
// Before moving a budget, re-measure: `run --timing --ratio 2` ends with the
// most work in one tick; at ratio 1, the warnings.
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

/** The budget a tick at `ratio` device pixels per logical pixel is judged against. */
export function budgetFor(ratio: number): Budget {
  return ratio === 1 ? BUDGETS[1] : BUDGETS[2];
}

const millions = (n: number): string => `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)} M`;

/** How each counter reads in a message, and what to do about it. */
const WORDS: Readonly<Record<Counter, { readonly amount: (n: number) => string; readonly fix: string }>> = {
  effectReads: {
    amount: (n) => `${millions(n)} texel reads by effects`,
    fix: "Each glow, shadow, blur, wash or lighting reads its whole layer once per kernel tap, every tick it is drawn. Put shapes that share an effect in one group with the effect, draw a soft glow as a radial gradient, or keep the drawing in a symbol so it is drawn once",
  },
  effectPasses: {
    amount: (n) => `${n} effect passes`,
    fix: "Each shape or group with `effects` is a layer of its own with two to six passes. Put shapes that share an effect in one group with the effect, or keep them in a symbol so they are drawn once",
  },
  brushMisses: {
    amount: (n) => `${n} brushed strokes prepared afresh`,
    fix: "A brushed stroke is prepared again when its points, brush or scale change. Keep finished strokes unchanged (or in a symbol) and change only the stroke being painted",
  },
  brushArea: {
    amount: (n) => `${millions(n)} device pixels of brush dabs`,
    fix: "Brushed strokes are laid dab by dab every tick they are drawn. Keep finished strokes in a symbol (drawn once, then reused) and draw only the strokes still changing",
  },
  lightReads: {
    amount: (n) => `${millions(n)} texel reads by lighting`,
    fix: "A lit group shades every pixel of its layer once per light, and each bevelled shape blurs its own layer for the rim. Use fewer lights or smaller lit groups, bevel fewer shapes, or keep still lit parts in a symbol placed outside the lit group",
  },
  composited: {
    amount: (n) => `${millions(n)} pixels composited from layers`,
    fix: "Each group, symbol use and turned symbol is laid onto what is below it pixel by pixel, every tick, kept raster or not; many large ones over each other add up. Place fewer large symbols over one another, keep a stack that does not change in one symbol, or draw small parts instead of whole-canvas layers",
  },
  clipEdges: {
    amount: (n) => `${millions(n)} clip edge tests`,
    fix: "A clip that is not one simple shape (a wobbly or self-crossing outline, or several shapes) tests every edge of its outline at every pixel of its box, every tick. Clip to a rectangle or ellipse, use fewer points, or keep the outline in a symbol and use it as a `mask`",
  },
  tileArea: {
    amount: (n) => `${millions(n)} device pixels of symbol tiles redrawn`,
    fix: "A symbol is drawn again for each new version. Moving or turning it reuses its raster, and so does scaling it within one step of about 19%; scaling past a step draws it again at the new step. Keep a version steady while it moves, and avoid scaling it back and forth across a step",
  },
};

const TOP = 3;
/** Distinct symbol keys a run may paint before it warns: a key made new each tick defeats the raster cache. */
export const MAX_SYMBOL_KEYS = 400;
/** Warnings per counter in one watch: a scene whose top drawing keeps changing is reported twice, not every tick. */
const PER_COUNTER = 2;

function drawings(by: readonly Share[], counter: Counter): string {
  const named = by.slice(0, TOP).map((s) => `${s.source.label} (${WORDS[counter].amount(s.amount)})`);
  const rest = by.length - TOP;
  return rest > 0 ? `${named.join(", ")} and ${rest} more` : named.join(", ");
}

/**
 * Watches rendered ticks for work over budget: the first tick over a
 * counter's budget warns (brush preparations and symbol tiles from the
 * second tick watched on, since the first fills those caches), naming its top drawings; the same counter warns
 * again only when a different drawing tops it, and at most twice. `inspected` says which ticks
 * are watched, for the message.
 */
export class CostWatch {
  readonly #inspected: string;
  readonly #warned = new Set<string>();
  readonly #count = new Map<Counter, number>();
  readonly #clamped = new Set<string>();
  readonly #refused = new Set<string>();
  /** Symbols drawn in an earlier tick watched: a symbol's first paint is a one-off, like the first tick. Kept to `MAX_SYMBOL_KEYS`. */
  readonly #painted = new Set<string>();
  #tooMany = false;
  #first = true;

  constructor(inspected: string) {
    this.#inspected = inspected;
  }

  /** Said once each: effects cut to the device-space ceiling, and turned symbols refused one layer. */
  #notices(work: Work, position: string): string[] {
    const out: string[] = [];
    for (const s of work.clamped) {
      if (this.#clamped.has(s.key)) continue;
      this.#clamped.add(s.key);
      out.push(`${position}: the effects of ${s.label} reach past what the renderer draws (a blur's σ up to ${MAX_DEVICE_SIGMA} device pixels, a shadow's offset and blur together up to ${MAX_DEVICE_REACH}); they are drawn cut to it. A scale-up widens a blur in device pixels: blur less inside it. (docs/perf.md#cost-warnings)`);
    }
    for (const r of work.refusedTurns) {
      if (this.#refused.has(r.symbol)) continue;
      this.#refused.add(r.symbol);
      out.push(`${position}: symbol ${JSON.stringify(r.symbol)} is turned or scaled, but ${r.detail}, so it is drawn again at each new rotation and scale. Place it smaller, split it into smaller symbols, or turn fewer large symbols at once. (docs/perf.md#cost-warnings)`);
    }
    return out;
  }

  /**
   * Warnings for tick `tick`'s `work` at `ratio`; empty when within budget or already said. `cold`: the host
   * emptied the caches (a wake after sleep, a released renderer), so this tick refills them: its brush preparations
   * and symbol tiles are not judged, and use none of the counters' warnings.
   */
  check(...[work, at]: [Work, { tick: number; ratio: number; cold?: boolean; budgeted?: boolean; untimed?: boolean }]): string[] {
    const budget = budgetFor(at.ratio);
    const position = `${at.untimed ? "input" : "tick"} ${at.tick}`;
    const out = this.#notices(work, position);
    // The first tick prepares every stroke and draws every symbol tile: those counters are judged from the next tick on.
    const cold = this.#first || at.cold === true;
    this.#first = false;
    // A symbol's first paint (the tick that first draws one of its tiles) is a one-off: that tick's work in it is
    // not judged. A symbol drawn again (a new version, turn or scale), or replayed inline in a lit group, is.
    // Only keys the watch can still remember are exempt: past MAX_SYMBOL_KEYS a new key is judged like any other.
    const first = new Set<string>();
    let unkept: string | undefined;
    for (const s of work.by.tileArea) {
      const p = s.source.symbol;
      if (p === undefined || this.#painted.has(p) || first.has(p)) continue;
      if (this.#painted.size + first.size < MAX_SYMBOL_KEYS) first.add(p);
      else unkept ??= p;
    }
    // Work inside a newly painted symbol at any depth (a lamp in a town drawn for the first time) is that paint's,
    // unless a symbol nearer the work was painted before: a painted child drawn again inside a fresh wrapper is judged.
    const fresh = (s: Share): boolean => {
      const chain = s.source.symbols ?? (s.source.symbol === undefined ? [] : [s.source.symbol]);
      for (let i = chain.length - 1; i >= 0; i--) {
        const p = chain[i] ?? "";
        if (first.has(p)) return true;
        if (this.#painted.has(p)) return false;
      }
      return false;
    };
    const judged = (c: Counter): Share[] => work.by[c].filter((s) => !fresh(s));
    // Even at rest, remember which tiles have been painted and report
    // device limits that affect the image. Only frame budgets need cadence.
    for (const counter of at.budgeted === false ? [] : COUNTERS) {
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
      const last = said + 1 === PER_COUNTER ? " Later ticks over this budget are not reported." : "";
      out.push(`slow tick ${at.tick}: ${words.amount(total)}, over the budget of ${words.amount(limit)} for ratio ${budget.ratio}${at.ratio === budget.ratio ? "" : ` (judging ratio ${at.ratio})`}. Most from ${drawings(by, counter)}. ${words.fix}. (docs/perf.md#cost-warnings) Inspected: ${this.#inspected}.${last}`);
    }
    for (const p of first) this.#painted.add(p);
    if (unkept !== undefined && !this.#tooMany) {
      this.#tooMany = true;
      out.push(`${position}: this run has drawn more than ${MAX_SYMBOL_KEYS} different symbol keys (the latest ${JSON.stringify(unkept)}). A symbol is kept by its key; a key made new each tick (a tick number or position in it) draws the symbol afresh every time. Use a fixed key and put what changes in \`deps\`. (docs/perf.md#cost-warnings)`);
    }
    return out;
  }
}
