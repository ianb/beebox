// The cost warning: a frame's work counters (work.ts) against a budget, and a
// message naming the drawings responsible and the change that fixes them.
// Counters stay in native units, so ratio 1 and ratio 2 have budgets of their
// own (a blur's path, its passes and tile crossings change in steps with the
// ratio); any other ratio is judged against ratio 2's. Measured 2026-11-22
// on the seven demo sketches of 2026-11-21 (pinned copies, their events
// files) and every example: ratio 1 with the CLI's sparse captures (every 30
// frames and each event), ratio 2 with every frame (`--timing`). Largest
// frame; for brush preparations and tile pixels, the largest after the first
// frame. "warns" names the counters over budget.
//
// sketch                 r1 reads  r2 reads  passes  r2 brush  r2 tiles  warns
// spring tiles (before)  12 M      66 M      80      0         0         passes
// gallery detail         27 M      88 M      125     0         0         passes
// card stack             49 M      211 M     75      0.9 M     2.4 M     reads, tiles
// watercolour diorama    88 M      349 M     41      261 M     3.2 M     reads, brush, tiles
// depth gallery          4.9 M     26 M      73      0         0         —
// stars celebration      10 M      33 M      24      0         0         —
// easing, spring (fixed) 0         0         0       0         0         —
// examples, largest      14 M      94 M      29      3.2 M     0.85 M    — (looks, effects, paint)
//
// Brush preparations afresh: the diorama 163–187 a frame, card stack 28, every
// example 4 or fewer after its first frame. A lit group's passes (night-room:
// 129) are not judged. Before moving a budget, re-measure: `run --timing
// --ratio 2` ends with the most work in one frame; at ratio 1, the warnings.
import type { Counter, Share, Work } from "./work.js";
import { COUNTERS } from "./work.js";

export type { Counter, Share, Source, Work } from "./work.js";
export { COUNTERS, emptyWork } from "./work.js";

export interface Budget {
  /** The ratio the limits were calibrated at. */
  readonly ratio: 1 | 2;
  readonly limits: Readonly<Record<Counter, number>>;
}

const BUDGETS: Readonly<Record<1 | 2, Budget>> = {
  1: { ratio: 1, limits: { effectReads: 30e6, effectPasses: 76, brushMisses: 60, brushArea: 10e6, tileArea: 0.5e6, lightPasses: Infinity } },
  2: { ratio: 2, limits: { effectReads: 120e6, effectPasses: 76, brushMisses: 60, brushArea: 40e6, tileArea: 1.5e6, lightPasses: Infinity } },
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
  lightPasses: { amount: (n) => `${n} lighting passes`, fix: "" },
  tileArea: {
    amount: (n) => `${millions(n)} device pixels of picture tiles redrawn`,
    fix: "A picture is drawn again for each new version and each new rotation or scale; only moving it keeps it. While it turns or scales, draw it as a group instead, or keep its rotation and scale steady",
  },
};

const TOP = 3;

function drawings(by: readonly Share[], counter: Counter): string {
  const named = by.slice(0, TOP).map((s) => `${s.source.label} (${WORDS[counter].amount(s.amount)})`);
  const rest = by.length - TOP;
  return rest > 0 ? `${named.join(", ")} and ${rest} more` : named.join(", ");
}

/**
 * Watches rendered frames for work over budget: the first frame over a
 * counter's budget warns (brush preparations and picture tiles from the
 * second frame watched on, since the first fills those caches), naming its top drawings; the same counter warns
 * again only when a different drawing tops it. `inspected` says which frames
 * are watched, for the message.
 */
export class CostWatch {
  readonly #inspected: string;
  readonly #warned = new Set<string>();
  #first = true;

  constructor(inspected: string) {
    this.#inspected = inspected;
  }

  /** Warnings for frame `frame`'s `work` at `ratio`; empty when within budget or already said. */
  check(...[work, at]: [Work, { frame: number; ratio: number }]): string[] {
    const budget = budgetFor(at.ratio);
    const out: string[] = [];
    // The first frame prepares every stroke and draws every picture tile: those counters are judged from the next frame on.
    const cold = this.#first;
    this.#first = false;
    for (const counter of COUNTERS) {
      if (cold && (counter === "brushMisses" || counter === "tileArea")) continue;
      const total = work.totals[counter];
      const limit = budget.limits[counter];
      if (total <= limit) continue;
      const by = work.by[counter];
      const key = `${counter}|${by[0]?.source.key ?? ""}`;
      if (this.#warned.has(key)) continue;
      this.#warned.add(key);
      const words = WORDS[counter];
      out.push(`slow frame ${at.frame}: ${words.amount(total)}, over the budget of ${words.amount(limit)} for ratio ${budget.ratio}${at.ratio === budget.ratio ? "" : ` (judging ratio ${at.ratio})`}. Most from ${drawings(by, counter)}. ${words.fix}. Inspected: ${this.#inspected}.`);
    }
    return out;
  }
}
