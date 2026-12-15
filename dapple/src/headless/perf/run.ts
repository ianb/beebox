// `cli perf <figure-dir>`: measure a figure in a real browser. Builds the perf
// page (page.ts), starts a Chrome of its own (chrome.ts) at a fixed viewport
// and device pixel ratio, and for each repeat loads the page fresh, waits for
// the first frame, idles through a warm-up, then plays the input script
// (script.ts, drive.ts) while the runtime's probe and the browser record. It
// writes `perf.json` (every run's summary, and the options) and `summary.txt`,
// prints the summary, and with `--trace` writes a Chrome trace per run.
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { PerfRun } from "../../core/perf-data.js";
import { CdpError } from "./cdp.js";
import type { Page } from "./cdp.js";
import { launchChrome } from "./chrome.js";
import type { CanvasBox } from "./drive.js";
import { playScript } from "./drive.js";
import { perfPageHtml, serve } from "./page.js";
import { defaultScript, readScript } from "./script.js";
import type { PerfScript } from "./script.js";
import { summarize } from "./summary.js";
import type { RunSummary } from "./summary.js";
import { report } from "./report.js";
import { traceGc, traceRun } from "./trace.js";
import type { GcTotal } from "./trace.js";
import { cpuProfile } from "./cpu-profile.js";
import type { CpuProfile } from "./cpu-profile.js";

export interface PerfOptions {
  readonly sketch: string;
  readonly script: string | undefined;
  readonly viewport: { readonly width: number; readonly height: number };
  readonly dpr: number;
  readonly warmup: number;
  readonly repeat: number;
  readonly out: string;
  readonly trace: boolean;
  /** Cost warnings and same-drawing checks on, as a live page has them. */
  readonly dev: boolean;
  readonly panel: boolean;
  readonly headed: boolean;
  /** `u.clock.date` (`--date`). */
  readonly today?: string;
  readonly clock?: { instant: string; zone: string };
  /** What draws (`--renderer`): the GPU, or live SVG (history/2026-12-12-svg-plan.md stage 3). */
  readonly renderer: "gpu" | "svg";
}

export interface PerfResult {
  readonly options: PerfOptions;
  readonly browser: string;
  readonly script: PerfScript;
  readonly runs: readonly { readonly box: CanvasBox; readonly summary: RunSummary; readonly gc: GcTotal | undefined; readonly cpu: CpuProfile | undefined; readonly ratio: number; readonly held: unknown; readonly heap: { readonly used: number; readonly afterGc: number }; readonly errors: readonly string[]; readonly warnings: readonly string[] }[];
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Functions listed by self and by total time from a trace's CPU samples. */
const CPU_FUNCTIONS = 25;

/** After the last script step, wait for the next tick and its presentation, allowing for a slow frame. */
const DRAIN_MS = 250;

/** The page's JavaScript heap in bytes: as the run left it, and after a forced collection. */
async function heapOf(page: Page): Promise<{ used: number; afterGc: number }> {
  const size = async (): Promise<number> => {
    const r: unknown = await page.send("Runtime.getHeapUsage");
    return typeof r === "object" && r !== null ? Number(Reflect.get(r, "usedSize")) : Number.NaN;
  };
  const used = await size();
  await page.send("HeapProfiler.collectGarbage");
  return { used, afterGc: await size() };
}

async function canvasBox(page: Page): Promise<CanvasBox> {
  const c: unknown = await page.evaluate("__dapplePerf.canvas()");
  if (typeof c !== "object" || c === null) throw new CdpError({ detail: "the page has no canvas to aim at" });
  const n = (k: string): number => Number(Reflect.get(c, k));
  return { left: n("left"), top: n("top"), width: n("width"), height: n("height"), logicalWidth: n("logicalWidth"), logicalHeight: n("logicalHeight") };
}

async function load(page: Page, a: { url: string; options: PerfOptions }): Promise<{ box: CanvasBox; gestures: readonly string[] }> {
  const { viewport, dpr } = a.options;
  await page.send("Emulation.setDeviceMetricsOverride", { width: viewport.width, height: viewport.height, deviceScaleFactor: dpr, mobile: false });
  await page.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await page.send("Page.navigate", { url: a.url });
  for (let i = 0; i < 600; i++) {
    await sleep(100);
    // A page still loading has no harness yet; undefined means poll again.
    const state: unknown = await page.evaluate("(() => { const h = globalThis.__dapplePerf; return h === undefined || h.errors === undefined ? undefined : { ready: h.ready, errors: h.errors, canvas: h.ready ? h.canvas() : undefined }; })()").catch(() => {});
    if (typeof state !== "object" || state === null) continue;
    const errors: unknown = Reflect.get(state, "errors");
    if (Array.isArray(errors) && errors.length > 0) throw new CdpError({ detail: `the figure failed to start: ${errors.join("; ")}` });
    const canvas: unknown = Reflect.get(state, "canvas");
    if (Reflect.get(state, "ready") === true && typeof canvas === "object" && canvas !== null) {
      const gestures: unknown = Reflect.get(canvas, "gestures");
      const n = (k: string): number => Number(Reflect.get(canvas, k));
      return { box: { left: n("left"), top: n("top"), width: n("width"), height: n("height"), logicalWidth: n("logicalWidth"), logicalHeight: n("logicalHeight") }, gestures: Array.isArray(gestures) ? gestures.map(String) : [] };
    }
  }
  throw new CdpError({ detail: "the figure drew no first image within 60 s" });
}

function isRun(v: unknown): v is PerfRun {
  return typeof v === "object" && v !== null && Array.isArray(Reflect.get(v, "rafs")) && typeof Reflect.get(v, "probe") === "object";
}

export async function perfCommand(options: PerfOptions): Promise<PerfResult> {
  const out = resolve(options.out);
  mkdirSync(out, { recursive: true });
  const html = await perfPageHtml({ sketch: options.sketch, costWarnings: options.dev, panel: options.panel, marks: options.trace, today: options.today, clock: options.clock, renderer: options.renderer });
  const server = await serve(html);
  const browser = await launchChrome({ headed: options.headed }).catch(async (error: unknown) => {
    await server.close();
    throw error;
  });
  const runs: PerfResult["runs"][number][] = [];
  let script: PerfScript | undefined;
  try {
    for (let r = 0; r < options.repeat; r++) {
      const { page } = browser;
      const { box: first, gestures } = await load(page, { url: server.url, options });
      script ??= options.script === undefined ? defaultScript({ size: { width: first.logicalWidth, height: first.logicalHeight }, gestures }) : readScript(resolve(options.script));
      await sleep(options.warmup);
      // The box as it is when input starts (layout can move during the warm-up).
      const box = await canvasBox(page);
      const steps = script.steps;
      const measured = await traceRun(page, {
        on: options.trace,
        run: async () => {
          await page.evaluate("__dapplePerf.begin()");
          await playScript({ page, box, steps });
          // Let the last inputs fold and their frame reach the GPU before the snapshot, as a step of its own so the last step's window ends with it.
          await page.evaluate("__dapplePerf.phase(\"(drain)\")");
          await sleep(DRAIN_MS);
          return page.evaluate("__dapplePerf.end()");
        },
      });
      if (!isRun(measured.value)) throw new CdpError({ detail: "the page returned no run" });
      const run = measured.value;
      const heap = await heapOf(page);
      if (measured.events !== undefined) writeFileSync(join(out, `trace-${String(r + 1)}.json`), JSON.stringify({ traceEvents: measured.events }));
      runs.push({ box, summary: summarize(run), gc: measured.events === undefined ? undefined : traceGc(measured.events), cpu: measured.events === undefined ? undefined : cpuProfile(measured.events, CPU_FUNCTIONS), ratio: run.ratio, held: run.held, heap, errors: run.errors, warnings: run.warnings });
    }
  } finally {
    await browser.close();
    await server.close();
  }
  const result: PerfResult = { options, browser: `${browser.version}${options.headed ? "" : " headless"}`, script: script ?? { steps: [] }, runs };
  writeFileSync(join(out, "perf.json"), JSON.stringify(result, null, 1));
  const text = report(result);
  writeFileSync(join(out, "summary.txt"), text);
  return result;
}
