// `cli perf --trace`: a Chrome trace around one measured run (the timeline,
// JavaScript samples, garbage collection, the GPU process, and the probe's
// spans as user timings `cl:<name>`), and the garbage-collection time in it.
// Open a written trace in Chrome DevTools' Performance panel or Perfetto.
import { CdpError } from "./cdp.js";
import type { Page } from "./cdp.js";

const CATEGORIES = [
  "devtools.timeline",
  "disabled-by-default-devtools.timeline",
  "disabled-by-default-devtools.timeline.frame",
  "blink.user_timing",
  "v8.execute",
  "disabled-by-default-v8.cpu_profiler",
  "disabled-by-default-v8.gc",
  "gpu",
  "toplevel",
];

export interface GcTotal {
  /** Main-thread garbage collection in the trace: count, milliseconds in all, the longest pause. */
  readonly n: number;
  readonly ms: number;
  readonly max: number;
}

/** Run `run`, traced when `on`; the trace's events come back beside its value. */
export async function traceRun(page: Page, a: { on: boolean; run: () => Promise<unknown> }): Promise<{ value: unknown; events: unknown[] | undefined }> {
  if (!a.on) return { value: await a.run(), events: undefined };
  const events: unknown[] = [];
  const offData = page.cdp.on({ method: "Tracing.dataCollected" }, (p) => {
    const value: unknown = typeof p === "object" && p !== null ? Reflect.get(p, "value") : undefined;
    if (Array.isArray(value)) events.push(...value);
  });
  let offComplete = (): void => {};
  const complete = new Promise<void>((resolve) => {
    offComplete = page.cdp.on({ method: "Tracing.tracingComplete" }, () => resolve());
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  let ended = false;
  try {
    await page.send("Tracing.start", { transferMode: "ReportEvents", traceConfig: { includedCategories: CATEGORIES, recordMode: "recordContinuously" } });
    const value = await a.run();
    ended = true;
    await page.send("Tracing.end");
    await Promise.race([complete, new Promise((_, reject) => (timer = setTimeout(() => reject(new CdpError({ detail: "the trace did not finish within 60 s" })), 60_000)))]);
    return { value, events };
  } finally {
    clearTimeout(timer);
    // A run that failed still stops the trace, so the next command does not start one inside it.
    if (!ended) await page.send("Tracing.end").catch(() => {});
    offData();
    offComplete();
  }
}

const GC_EVENTS = new Set(["MinorGC", "MajorGC"]);

const field = (e: unknown, k: string): unknown => (typeof e === "object" && e !== null ? Reflect.get(e, k) : undefined);

/** Garbage collection on the renderer's main thread (`CrRendererMain`; workers and the browser process left out), from a trace's complete events. */
export function traceGc(events: readonly unknown[]): GcTotal {
  const main = new Set(events.filter((e) => field(e, "name") === "thread_name" && field(field(e, "args"), "name") === "CrRendererMain").map((e) => `${String(field(e, "pid"))}:${String(field(e, "tid"))}`));
  const durations = events.flatMap((e) => {
    const name = field(e, "name");
    const dur = field(e, "dur");
    const thread = `${String(field(e, "pid"))}:${String(field(e, "tid"))}`;
    return typeof name === "string" && GC_EVENTS.has(name) && typeof dur === "number" && main.has(thread) ? [dur / 1000] : [];
  });
  return { n: durations.length, ms: durations.reduce((n, d) => n + d, 0), max: durations.reduce((m, d) => Math.max(m, d), 0) };
}
