// `cli perf`'s text summary: one line per script step and the whole run
// (each number the median over the runs), then for the median run the
// runtime phases by time, the costliest symbol keys and the longest
// animation frames with what ran in them.
import type { PerfResult } from "./run.js";
import type { Dist, RunSummary, WindowSummary } from "./summary.js";
import type { CpuProfile } from "./cpu-profile.js";

const f0 = (n: number): string => n.toFixed(0);
const f1 = (n: number): string => n.toFixed(1);
const d3 = (d: Dist): string => (d.n === 0 ? "-" : `${f1(d.p50)}/${f1(d.p95)}/${f1(d.max)}`);

/** The median; of an even count, the mean of the middle two. */
export function median(values: readonly number[]): number {
  const s = values.toSorted((a, b) => a - b);
  const lo = s[Math.floor((s.length - 1) / 2)] ?? 0;
  return ((s[Math.ceil((s.length - 1) / 2)] ?? lo) + lo) / 2;
}

/** Each field's median over the runs that have samples (a run with none says nothing about the times). */
function medianDist(all: readonly Dist[]): Dist {
  const ds = all.filter((d) => d.n > 0);
  return { n: median(ds.map((d) => d.n)), p50: median(ds.map((d) => d.p50)), p95: median(ds.map((d) => d.p95)), max: median(ds.map((d) => d.max)) };
}

function row(label: string, ws: readonly WindowSummary[]): string {
  const m = (pick: (w: WindowSummary) => number): number => median(ws.map(pick));
  const cells = [
    label.padEnd(18).slice(0, 18),
    d3(medianDist(ws.map((w) => w.frames))).padStart(17),
    `${f0(m((w) => w.frames.over20))}/${f0(m((w) => w.frames.over33))}`.padStart(7),
    f1(m((w) => w.presents.perSecond)).padStart(6),
    d3(medianDist(ws.map((w) => w.latency.first))).padStart(17),
    d3(medianDist(ws.map((w) => w.presents.interval))).padStart(17),
    `${f0(m((w) => w.longFrames.n))} (${f0(m((w) => w.longFrames.total))} ms)`.padStart(12),
  ];
  return cells.join(" ");
}

/** The run whose whole-run frame p95 is the median one. */
function medianRun(runs: readonly RunSummary[]): RunSummary | undefined {
  return runs.toSorted((a, b) => a.whole.frames.p95 - b.whole.frames.p95)[Math.floor((runs.length - 1) / 2)];
}

function details(run: RunSummary): string[] {
  const lines = ["", "Runtime phases, median run (ms per second of the run; per frame p50/p95/max; calls):"];
  for (const s of run.whole.spans.slice(0, 16)) lines.push(`  ${s.name.padEnd(20)} ${f1(s.perSecond).padStart(7)} ms/s  ${d3(s.perFrame).padStart(16)}  ×${String(s.calls)}`);
  const symbols = run.symbols.slice(0, 10);
  if (symbols.length > 0) {
    lines.push("", "Symbols recorded and lowered afresh, median run (versions, record ms; tiles, lower ms):");
    for (const p of symbols) lines.push(`  ${p.key.padEnd(28).slice(0, 28)} ${String(p.versions).padStart(4)} ${f1(p.recordMs).padStart(8)}  ${String(p.tiles).padStart(5)} ${f1(p.lowerMs).padStart(8)}`);
  }
  const longs = run.longFrames.slice(0, 6);
  if (longs.length > 0) {
    lines.push("", `Longest animation frames, median run (${String(run.longFrames.length)} in all):`);
    for (const l of longs) {
      lines.push(`  ${f0(l.duration)} ms at ${f1(l.at / 1000)} s [${l.phase}], blocking ${f0(l.blocking)}, rendering ${f0(l.render)} (style and layout ${f0(l.layout)}): ${l.scripts.join("; ") || "no script attributed"}`);
      if (l.runtime.length > 0) lines.push(`      runtime: ${l.runtime.map((s) => `${s.name} ${f1(s.ms)}`).join(", ")}`);
    }
  }
  return lines;
}

/** The trace's JavaScript time by function: the most self time, and the most total time. */
function cpuLines(cpu: CpuProfile): string[] {
  const list = (fs: readonly { name: string; ms: number }[]): string[] => fs.slice(0, 15).map((f) => `  ${f1(f.ms).padStart(8)} ms  ${f.name}`);
  return ["", `JavaScript by function, median run's trace (${f0(cpu.ms)} ms sampled). Self time:`, ...list(cpu.self), "Total time (the function and what it called):", ...list(cpu.total)];
}

export function report(result: PerfResult): string {
  const o = result.options;
  const runs = result.runs.map((r) => r.summary);
  const ratios = [...new Set(result.runs.map((r) => r.ratio))].join(", ");
  const head = `cli perf ${o.sketch}: ${String(o.viewport.width)}×${String(o.viewport.height)} at dpr ${String(o.dpr)} (figure ratio ${ratios}), ${String(runs.length)} run${runs.length === 1 ? "" : "s"}, warm-up ${String(o.warmup)} ms${o.dev ? ", dev checks on" : ""}, ${result.browser}`;
  const lines = [head, "", "Medians over runs. frame: animation-frame interval p50/p95/max ms; >20/>33: frames over; shown/s: frames presented; input→present: first input event of a frame to the renderer finishing that frame (submitted and checked; the compositor shows it after); shown gap: interval between those finishes p50/p95/max ms (pan smoothness); long: long animation frames.", ""];
  lines.push(`${"step".padEnd(18)} ${"frame".padStart(17)} ${">20/>33".padStart(7)} ${"shown/s".padStart(6)} ${"input→present".padStart(17)} ${"shown gap".padStart(17)} ${"long".padStart(12)}`);
  lines.push(row("whole run", runs.map((r) => r.whole)));
  const labels = runs[0]?.phases.map((p) => p.label) ?? [];
  for (const [i, label] of labels.entries()) lines.push(row(`  ${label}`, runs.flatMap((r) => r.phases[i] ?? [])));
  const gcs = result.runs.flatMap((r) => (r.gc === undefined ? [] : [r.gc]));
  const mb = (b: number): string => (b / 1048576).toFixed(1);
  lines.push("", `JavaScript heap after the run (median): ${mb(median(result.runs.map((r) => r.heap.used)))} MB used, ${mb(median(result.runs.map((r) => r.heap.afterGc)))} MB after a forced collection.`);
  lines.push(`Renderer held after run 1 (textures and kept rasters in bytes): ${JSON.stringify(result.runs[0]?.held)}`);
  if (gcs.length > 0) lines.push("", `Garbage collection on renderer main threads over the whole trace (median): ${f0(median(gcs.map((g) => g.n)))} pauses, ${f1(median(gcs.map((g) => g.ms)))} ms in all, longest ${f1(median(gcs.map((g) => g.max)))} ms.`);
  const med = medianRun(runs);
  if (med !== undefined) lines.push(...details(med));
  const cpu = med === undefined ? undefined : result.runs[runs.indexOf(med)]?.cpu;
  if (cpu !== undefined) lines.push(...cpuLines(cpu));
  const problems = [...new Set(result.runs.flatMap((r) => [...r.errors, ...r.warnings]))];
  if (problems.length > 0) lines.push("", "Page errors and warnings:", ...problems.slice(0, 12).map((p) => `  ${p.slice(0, 300)}`));
  return `${lines.join("\n")}\n`;
}
