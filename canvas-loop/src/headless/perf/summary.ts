// Turn one measured run (core/perf-data.ts) into numbers: animation-frame
// intervals, presents, input-to-submit latency, runtime phases, picture
// costs and long animation frames with what ran in them, for the whole run
// and for each script step.
import type { PerfLongFrame, PerfLoop, PerfPresent, PerfRun } from "../../core/perf-data.js";

export interface Dist {
  readonly n: number;
  readonly p50: number;
  readonly p95: number;
  readonly max: number;
}

export interface SpanTotal {
  readonly name: string;
  /** Milliseconds in all, per second of the window, and per frame it ran in. */
  readonly total: number;
  readonly perSecond: number;
  readonly perFrame: Dist;
  readonly calls: number;
}

export interface WindowSummary {
  readonly label: string;
  readonly ms: number;
  /** Animation-frame intervals; frames over 20, 33 and 50 ms. */
  readonly frames: Dist & { readonly over20: number; readonly over33: number; readonly over50: number };
  /** Frames the figure put on screen, and the intervals between their submits. */
  readonly presents: { readonly n: number; readonly perSecond: number; readonly interval: Dist };
  /** From the first and from the last input event a frame folded to its submit. */
  readonly latency: { readonly first: Dist; readonly last: Dist };
  /** The runtime's rAF callback, and GPU finish after submit. */
  readonly loop: Dist;
  readonly gpu: Dist;
  readonly spans: readonly SpanTotal[];
  readonly longFrames: { readonly n: number; readonly total: number; readonly blocking: number };
}

export interface PictureTotal {
  readonly key: string;
  readonly versions: number;
  readonly recordMs: number;
  readonly tiles: number;
  readonly lowerMs: number;
}

export interface LongFrameNote {
  readonly at: number;
  readonly duration: number;
  readonly blocking: number;
  /** The longest scripts the browser attributed, and the runtime spans that ran inside the frame. */
  readonly scripts: readonly string[];
  readonly runtime: readonly { readonly name: string; readonly ms: number }[];
  readonly phase: string;
  /** Milliseconds from the frame's rendering start, and from its style and layout start, to its end. */
  readonly render: number;
  readonly layout: number;
}

export interface RunSummary {
  readonly whole: WindowSummary;
  readonly phases: readonly WindowSummary[];
  readonly pictures: readonly PictureTotal[];
  readonly longFrames: readonly LongFrameNote[];
}

export function dist(values: readonly number[]): Dist {
  const s = values.toSorted((a, b) => a - b);
  // Nearest rank: the smallest value with at least a share q of the values at or below it.
  const at = (q: number): number => s[Math.max(0, Math.ceil(q * s.length) - 1)] ?? 0;
  return { n: s.length, p50: at(0.5), p95: at(0.95), max: s.at(-1) ?? 0 };
}

/** The gaps between consecutive times, each with the time it ends at (a gap belongs to the window it ends in). */
function intervals(times: readonly number[]): { end: number; gap: number }[] {
  return times.slice(1).map((t, i) => ({ end: t, gap: t - (times[i] ?? t) }));
}

function addSpans(into: Map<string, { total: number; frames: number[]; calls: number }>, frame: { spans: Readonly<Record<string, number>>; calls?: Readonly<Record<string, number>> }): void {
  for (const [name, ms] of Object.entries(frame.spans)) {
    const e = into.get(name) ?? { total: 0, frames: [], calls: 0 };
    e.total += ms;
    e.frames.push(ms);
    e.calls += frame.calls?.[name] ?? 1;
    into.set(name, e);
  }
}

/** Runtime spans of the loops and presents in [from, to). */
function spansIn(a: { loops: readonly PerfLoop[]; presents: readonly PerfPresent[]; from: number; to: number }): Map<string, { total: number; frames: number[]; calls: number }> {
  const by = new Map<string, { total: number; frames: number[]; calls: number }>();
  for (const l of a.loops) if (l.at >= a.from && l.at < a.to) addSpans(by, { spans: { ...l.spans, loop: l.ms }, calls: l.calls });
  for (const p of a.presents) if (p.start >= a.from && p.start < a.to) addSpans(by, { spans: p.spans });
  return by;
}

function windowSummary(run: PerfRun, w: { label: string; from: number; to: number }): WindowSummary {
  const inside = (t: number): boolean => t >= w.from && t < w.to;
  const frameGaps = intervals(run.rafs).flatMap((g) => (inside(g.end) ? [g.gap] : []));
  const shown = run.probe.presents.filter((p) => !p.again);
  const presents = shown.filter((p) => inside(p.submitted));
  const presentGaps = intervals(shown.map((p) => p.submitted)).flatMap((g) => (inside(g.end) ? [g.gap] : []));
  const seconds = Math.max(1e-3, (w.to - w.from) / 1000);
  const inputs = run.probe.inputs.filter((i) => inside(i.folded) && i.submitted !== undefined);
  const loops = run.probe.loops.filter((l) => inside(l.at));
  const spans = [...spansIn({ loops: run.probe.loops, presents: run.probe.presents, ...w }).entries()]
    .map(([name, e]) => ({ name, total: e.total, perSecond: e.total / seconds, perFrame: dist(e.frames), calls: e.calls }))
    .toSorted((a, b) => b.total - a.total);
  const longs = run.longFrames.filter((f) => inside(f.startTime));
  return {
    label: w.label,
    ms: w.to - w.from,
    frames: { ...dist(frameGaps), over20: frameGaps.filter((g) => g > 20).length, over33: frameGaps.filter((g) => g > 33.4).length, over50: frameGaps.filter((g) => g > 50).length },
    presents: { n: presents.length, perSecond: presents.length / seconds, interval: dist(presentGaps) },
    latency: { first: dist(inputs.map((i) => (i.submitted ?? 0) - i.first)), last: dist(inputs.map((i) => (i.submitted ?? 0) - i.last)) },
    loop: dist(loops.map((l) => l.ms)),
    gpu: dist(presents.flatMap((p) => (p.gpuDone === undefined ? [] : [p.gpuDone - p.submitted]))),
    spans,
    longFrames: { n: longs.length, total: longs.reduce((n, f) => n + f.duration, 0), blocking: longs.reduce((n, f) => n + f.blockingDuration, 0) },
  };
}

function pictureTotals(run: PerfRun): PictureTotal[] {
  const by = new Map<string, { versions: number; recordMs: number; tiles: number; lowerMs: number }>();
  const entry = (key: string): { versions: number; recordMs: number; tiles: number; lowerMs: number } => {
    const e = by.get(key) ?? { versions: 0, recordMs: 0, tiles: 0, lowerMs: 0 };
    by.set(key, e);
    return e;
  };
  for (const l of run.probe.loops)
    for (const p of l.recorded) {
      const e = entry(p.key);
      e.versions++;
      e.recordMs += p.ms;
    }
  for (const pr of run.probe.presents)
    for (const p of pr.lowered) {
      const e = entry(p.key);
      e.tiles += p.tiles ?? 0;
      e.lowerMs += p.ms;
    }
  return [...by.entries()].map(([key, e]) => ({ key, ...e })).toSorted((a, b) => b.recordMs + b.lowerMs - (a.recordMs + a.lowerMs));
}

function phaseAt(run: PerfRun, t: number): string {
  let label = "warm";
  for (const p of run.phases) if (p.start <= t) label = p.label;
  return label;
}

function longFrameNote(run: PerfRun, f: PerfLongFrame): LongFrameNote {
  const by = spansIn({ loops: run.probe.loops, presents: run.probe.presents, from: f.startTime, to: f.startTime + f.duration });
  const scripts = f.scripts
    .toSorted((a, b) => b.duration - a.duration)
    .slice(0, 3)
    .map((s) => `${s.invoker || s.invokerType}${s.sourceFunctionName === "" ? "" : ` ${s.sourceFunctionName}`} ${s.duration.toFixed(0)} ms${s.forcedStyleAndLayoutDuration > 1 ? ` (layout ${s.forcedStyleAndLayoutDuration.toFixed(0)})` : ""}`);
  const runtime = [...by.entries()]
    .filter(([name]) => name !== "loop")
    .map(([name, e]) => ({ name, ms: e.total }))
    .toSorted((a, b) => b.ms - a.ms)
    .slice(0, 5);
  return { at: f.startTime - run.begin, duration: f.duration, blocking: f.blockingDuration, render: f.renderStart > 0 ? f.startTime + f.duration - f.renderStart : 0, layout: f.styleAndLayoutStart > 0 ? f.startTime + f.duration - f.styleAndLayoutStart : 0, scripts, runtime, phase: phaseAt(run, f.startTime) };
}

export function summarize(run: PerfRun): RunSummary {
  const bounds = [...run.phases.map((p) => p.start), run.end];
  const phases = run.phases.map((p, i) => windowSummary(run, { label: p.label, from: p.start, to: bounds[i + 1] ?? run.end }));
  return {
    whole: windowSummary(run, { label: "whole run", from: run.phases[0]?.start ?? run.begin, to: run.end }),
    phases,
    pictures: pictureTotals(run),
    longFrames: run.longFrames.toSorted((a, b) => b.duration - a.duration).map((f) => longFrameNote(run, f)),
  };
}
