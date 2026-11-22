// Work counters: what one rendered frame asked of the GPU, counted while it is
// lowered and encoded, in native units (device pixels, passes, tiles), by the
// drawing that caused it. Deterministic for a render configuration (ratio,
// canvas size) and frame sequence; wall-clock time is `--timing`'s. The
// budgets the cost warning judges them against are in budget.ts.

/**
 * A counter: texel reads by effect passes (output pixels × taps), effect passes, brushed strokes prepared afresh,
 * device pixels of brush dabs drawn, device pixels of picture tiles redrawn, edge tests by clips that are not one
 * simple shape (each pixel of the clip's box tests every edge of its outline), and a lit group's passes (its bevels
 * and shading, the price of lighting: counted, never over budget).
 */
export type Counter = "effectReads" | "effectPasses" | "brushMisses" | "brushArea" | "tileArea" | "clipEdges" | "lightPasses";

export const COUNTERS: readonly Counter[] = ["effectReads", "effectPasses", "brushMisses", "brushArea", "tileArea", "clipEdges", "lightPasses"];

/** The drawing work came from: a key stable across frames (its name, else its call and index path), and a label for messages. */
export interface Source {
  readonly key: string;
  readonly label: string;
}

/** One drawing's share of a counter. */
export interface Share {
  readonly source: Source;
  readonly amount: number;
}

/** A frame's work: totals per counter, each counter's drawings largest first, and clip pages drawn. */
export interface Work {
  readonly totals: Readonly<Record<Counter, number>>;
  readonly by: Readonly<Record<Counter, readonly Share[]>>;
  readonly clipPages: number;
}

const zeros = (): Record<Counter, number> => ({ effectReads: 0, effectPasses: 0, brushMisses: 0, brushArea: 0, tileArea: 0, clipEdges: 0, lightPasses: 0 });

export function emptyWork(): Work {
  return { totals: zeros(), by: { effectReads: [], effectPasses: [], brushMisses: [], brushArea: [], tileArea: [], clipEdges: [], lightPasses: [] }, clipPages: 0 };
}

const UNNAMED: Source = { key: "", label: "unattributed work" };

/** A frame's tally: work is charged to a source, or to `current` (the job being encoded). */
export class WorkTally {
  readonly #totals = zeros();
  readonly #by = new Map<string, { source: Source; counts: Record<Counter, number> }>();
  /** The drawing whose layer is being encoded: effect passes are charged to it. */
  current: Source | undefined;
  /** While a lit group's bevels and shading are encoded: their passes count as `lightPasses`. */
  lighting = false;
  clipPages = 0;

  charge(...[counter, amount, source]: [Counter, number, Source?]): void {
    if (amount <= 0) return;
    const s = source ?? this.current ?? UNNAMED;
    this.#totals[counter] += amount;
    let e = this.#by.get(s.key);
    if (e === undefined) {
      e = { source: s, counts: zeros() };
      this.#by.set(s.key, e);
    }
    e.counts[counter] += amount;
  }

  /** An effect pass of `w`×`h` output pixels, each reading `taps` texels. */
  pass(a: { w: number; h: number; taps: number }): void {
    if (this.lighting) return this.charge("lightPasses", 1);
    this.charge("effectPasses", 1);
    this.charge("effectReads", a.w * a.h * a.taps);
  }

  get work(): Work {
    const entries = [...this.#by.values()];
    const rank = (c: Counter): Share[] => entries.filter((e) => e.counts[c] > 0).map((e) => ({ source: e.source, amount: e.counts[c] })).toSorted((a, b) => b.amount - a.amount);
    return { totals: { ...this.#totals }, by: { effectReads: rank("effectReads"), effectPasses: rank("effectPasses"), brushMisses: rank("brushMisses"), brushArea: rank("brushArea"), tileArea: rank("tileArea"), clipEdges: rank("clipEdges"), lightPasses: rank("lightPasses") }, clipPages: this.clipPages };
  }
}
