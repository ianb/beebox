// `run --timing`'s end-of-run summary over every rendered frame: frame-level
// GPU and CPU percentiles, the worst frame, the first frame apart (it fills
// caches), how many frames had GPU timestamps, and the drawings that did the
// most work by the renderer's counters. GPU and CPU times are wall-clock and
// vary run to run; the work counters do not. Per-drawing GPU time is not
// measured: clip and brush passes batch several drawings.
import type { FrameStats, GpuTimes } from "../../gpu/renderer.js";
import type { Counter, Source } from "../../gpu/renderer.js";
import { COUNTERS } from "../../gpu/renderer.js";

interface Sample {
  readonly frame: number;
  readonly gpu: number | undefined;
  readonly lower: number;
  readonly brush: number;
  readonly encode: number;
  readonly untimed: number;
}

const NAMES: Readonly<Record<Counter, string>> = {
  effectReads: "effect texel reads",
  effectPasses: "effect passes",
  brushMisses: "brushed strokes prepared afresh",
  brushArea: "brush dab pixels",
  tileArea: "picture tile pixels redrawn",
  clipEdges: "clip edge tests",
  lightReads: "texel reads by lighting",
  composited: "pixels composited from layers",
};

const ms = (n: number): string => n.toFixed(2);
const amount = (n: number): string => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} M` : `${Math.round(n)}`);

function spread(values: readonly { frame: number; v: number }[]): string {
  const sorted = values.map((x) => x.v).toSorted((a, b) => a - b);
  const at = (q: number): number => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] ?? 0;
  const worst = values.reduce((w, x) => (x.v > w.v ? x : w));
  return `p50 ${ms(at(0.5))}, p95 ${ms(at(0.95))}, max ${ms(worst.v)} ms (frame ${worst.frame})`;
}

export class GpuSummary {
  readonly #samples: Sample[] = [];
  readonly #work = new Map<string, { source: Source; counts: Map<Counter, number> }>();
  /** Per counter, the largest frame total and its frame (what the budgets in gpu/budget.ts are set from). */
  readonly #peak = new Map<Counter, { n: number; frame: number }>();

  /** One rendered frame's counts and (when timed) GPU times. */
  add(...[frame, stats, times]: [number, FrameStats, GpuTimes | undefined]): void {
    this.#samples.push({ frame, gpu: times?.spanMs, lower: stats.cpu.lower, brush: stats.cpu.brush, encode: stats.cpu.encode, untimed: times?.untimed ?? 0 });
    for (const c of COUNTERS) {
      const n = stats.work.totals[c];
      if (n > (this.#peak.get(c)?.n ?? 0)) this.#peak.set(c, { n, frame });
      for (const s of stats.work.by[c]) {
        const e = this.#work.get(s.source.key) ?? { source: s.source, counts: new Map<Counter, number>() };
        e.counts.set(c, (e.counts.get(c) ?? 0) + s.amount);
        this.#work.set(s.source.key, e);
      }
    }
  }

  /** The summary's transcript lines. */
  lines(): string[] {
    const [first, ...rest] = this.#samples;
    if (first === undefined) return ["gpu summary: no frames rendered"];
    const lines: string[] = [];
    const timed = rest.flatMap((s) => (s.gpu === undefined ? [] : [{ frame: s.frame, v: s.gpu }]));
    const head = `gpu summary over ${this.#samples.length} rendered frames (wall-clock, varies run to run; frame ${first.frame} apart: it fills caches)`;
    lines.push(timed.length === 0 ? `${head}: no GPU timestamps` : `${head}: gpu ${spread(timed)}`);
    if (rest.length > 0) {
      const cpu = (pick: (s: Sample) => number): string => spread(rest.map((s) => ({ frame: s.frame, v: pick(s) })));
      lines.push(`cpu lower ${cpu((s) => s.lower)}; brush ${cpu((s) => s.brush)}; encode ${cpu((s) => s.encode)}`);
    }
    lines.push(`first frame ${first.frame}: gpu ${first.gpu === undefined ? "untimed" : `${ms(first.gpu)} ms`}, cpu lower ${ms(first.lower)} ms, encode ${ms(first.encode)} ms`);
    const untimed = this.#samples.filter((s) => s.untimed > 0);
    const missing = this.#samples.filter((s) => s.gpu === undefined).length;
    lines.push(`timestamps: ${this.#samples.length - missing} of ${this.#samples.length} frames timed${untimed.length > 0 ? `; ${untimed.length} frames passed the 2,048 timed passes a frame (${untimed.reduce((n, s) => n + s.untimed, 0)} passes untimed)` : ""}`);
    const tops = COUNTERS.flatMap((c) => {
      const ranked = [...this.#work.values()].flatMap((e) => { const n = e.counts.get(c) ?? 0; return n > 0 ? [{ label: e.source.label, n }] : []; }).toSorted((a, b) => b.n - a.n).slice(0, 3);
      return ranked.length === 0 ? [] : [`${NAMES[c]}: ${ranked.map((r) => `${r.label} ${amount(r.n)}`).join(", ")}`];
    });
    const peaks = COUNTERS.flatMap((c) => { const p = this.#peak.get(c); return p === undefined ? [] : [`${NAMES[c]} ${amount(p.n)} (frame ${p.frame})`]; });
    if (peaks.length > 0) lines.push(`most work in one frame: ${peaks.join(", ")}`);
    if (tops.length > 0) lines.push(`most work over the run, by drawing: ${tops.join("; ")}`);
    return lines;
  }
}

/** One frame's work totals, for `--timing`'s per-frame lines. */
export function workLine(stats: FrameStats): string {
  const t = stats.work.totals;
  const down = stats.downBlurs.f2 + stats.downBlurs.f4 > 0 ? `; reduced-resolution blurs ${stats.downBlurs.f2} at ½, ${stats.downBlurs.f4} at ¼` : "";
  const u = stats.turns;
  const turned = u.drawn + u.reused + u.refused > 0 ? `; turned pictures: layers drawn ${u.drawn}, reused ${u.reused}, ${amount(u.pixels)} px composited, refused ${u.refused}` : "";
  return `work: ${COUNTERS.map((c) => `${NAMES[c]} ${amount(t[c])}`).join(", ")}, clip pages ${stats.work.clipPages}${down}${turned}`;
}
