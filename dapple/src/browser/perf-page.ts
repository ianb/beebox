// The page `cli perf` drives (headless/perf/): one figure mounted as a live
// page mounts it (the figure engaged from the start), with the runtime's perf
// probe on and a harness on `globalThis.__dapplePerf` that the tool calls
// over the DevTools protocol: `begin` and `end` bracket a measured run,
// `phase` labels its parts, `setParam` and `press` are `mountFigure`'s own
// (what a live page's handle calls). It keeps animation-frame times, long animation frames with their
// script attribution, and the probe's frames, presents and inputs. The page
// sets `__dapplePerf` before this bundle loads (perf-probe.ts reads it).
import { coerceModule, mountFigure } from "./mount.js";
import { startSize } from "./mount-size.js";
import type { MountHandle, SceneFigure } from "./mount.js";
import { PerfProbe } from "./perf-probe.js";
import type { PerfLongFrame, PerfRun } from "../core/perf-data.js";

/** The harness the tool calls, in place of the config object the page set. */
interface Harness {
  readonly probe: PerfProbe | undefined;
  ready: boolean;
  readonly errors: string[];
  readonly warnings: string[];
  begin: () => void;
  phase: (label: string) => void;
  setParam: MountHandle["setParam"];
  press: MountHandle["press"];
  /** Everything since `begin`; undefined without one. */
  end: () => PerfRun | undefined;
  /** The canvas's box in CSS pixels and its logical size, to aim input at canvas points. */
  canvas: () => { left: number; top: number; width: number; height: number; logicalWidth: number; logicalHeight: number; gestures: readonly string[] } | undefined;
}

/** The harness, holding the probe that perf-probe.ts made from the page's config as this bundle loaded. */
function harness(): Harness {
  const config: unknown = Reflect.get(globalThis, "__dapplePerf");
  const made: unknown = typeof config === "object" && config !== null ? Reflect.get(config, "probe") : undefined;
  const h: Harness = { probe: made instanceof PerfProbe ? made : undefined, ready: false, errors: [], warnings: [], begin: () => {}, phase: () => {}, setParam: () => {}, press: () => {}, end: () => {}, canvas: () => {} };
  Reflect.set(globalThis, "__dapplePerf", h);
  return h;
}

function longFrame(e: PerformanceEntry): PerfLongFrame {
  // A long-animation-frame entry's JSON holds its fields and its scripts' (lib.dom has no type for it yet).
  const json: unknown = e.toJSON();
  const get = (o: unknown, k: string): unknown => (typeof o === "object" && o !== null ? Reflect.get(o, k) : undefined);
  const num = (o: unknown, k: string): number => Number(get(o, k) ?? 0);
  const str = (o: unknown, k: string): string => String(get(o, k) ?? "");
  const scripts: unknown = get(json, "scripts");
  return {
    startTime: e.startTime,
    duration: e.duration,
    blockingDuration: num(json, "blockingDuration"),
    renderStart: num(json, "renderStart"),
    styleAndLayoutStart: num(json, "styleAndLayoutStart"),
    scripts: (Array.isArray(scripts) ? scripts : []).map((s: unknown) => ({ invoker: str(s, "invoker"), invokerType: str(s, "invokerType"), sourceFunctionName: str(s, "sourceFunctionName"), sourceURL: str(s, "sourceURL"), sourceCharPosition: num(s, "sourceCharPosition"), startTime: num(s, "startTime"), duration: num(s, "duration"), forcedStyleAndLayoutDuration: num(s, "forcedStyleAndLayoutDuration") })),
  };
}

/** Mount `module` for measuring; `costWarnings` as a live page has them (`cli perf --dev`). */
export function perfPage(module: unknown, opts: { costWarnings: boolean; panel: boolean; today?: string; clock?: { instant: string; zone: string }; renderer?: "gpu" | "svg" }): void {
  const h = harness();
  const coerced = coerceModule(module);
  const size = startSize(coerced, undefined);
  const gestures = coerced.gestures?.use ?? [];
  const host = document.createElement("main");
  // Shown at its logical width (narrower in a narrower window), so runs at one viewport and dpr draw the same device pixels.
  host.style.width = `${String(size.width)}px`;
  host.style.maxWidth = "100%";
  document.body.append(host);
  addEventListener("error", (e) => h.errors.push(`error: ${e.message}`));
  addEventListener("unhandledrejection", (e) => h.errors.push(`unhandled rejection: ${String(e.reason)}`));
  // Before the figure's own listeners: an input dates from its DOM event, not from when the runtime queued it.
  for (const type of ["wheel", "pointerdown", "pointermove", "pointerup", "pointercancel", "pointerleave", "keydown", "keyup"] as const) addEventListener(type, (e) => h.probe?.event(e.timeStamp), { capture: true, passive: true });
  let figure: SceneFigure | undefined;
  const mounted = mountFigure(host, {
    module,
    panel: opts.panel,
    costWarnings: opts.costWarnings,
    ...(opts.clock ? { clock: opts.clock.instant, zone: opts.clock.zone } : { today: opts.today ?? "2026-01-01" }),
    engage: "page",
    renderer: opts.renderer ?? "gpu",
    onError: (e) => h.errors.push(`figure failed: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`),
    inspect: (f) => {
      figure = f;
      void f.surface.drawn.then(() => {
        h.ready = true;
      });
    },
  });
  // A call from the tool dates its input from the call, as a DOM event dates a figure's.
  h.setParam = (name, value) => {
    h.probe?.event(performance.now());
    mounted.setParam(name, value);
  };
  h.press = (name) => {
    h.probe?.event(performance.now());
    mounted.press(name);
  };
  const origWarn = console.warn.bind(console);
  console.warn = (...args: unknown[]): void => {
    h.warnings.push(args.map(String).join(" "));
    origWarn(...args);
  };

  let run: { begin: number; rafs: number[]; longFrames: PerfLongFrame[]; phases: { label: string; start: number }[]; observer: PerformanceObserver; raf: number } | undefined;
  const tick = (now: number): void => {
    if (run === undefined) return;
    run.rafs.push(now);
    run.raf = requestAnimationFrame(tick);
  };
  h.begin = () => {
    h.probe?.take();
    const longFrames: PerfLongFrame[] = [];
    const observer = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) longFrames.push(longFrame(e));
    });
    observer.observe({ type: "long-animation-frame" });
    run = { begin: performance.now(), rafs: [], longFrames, phases: [], observer, raf: requestAnimationFrame(tick) };
  };
  h.phase = (label) => run?.phases.push({ label, start: performance.now() });
  h.end = () => {
    const r = run;
    if (r === undefined) return;
    run = undefined;
    cancelAnimationFrame(r.raf);
    for (const e of r.observer.takeRecords()) r.longFrames.push(longFrame(e));
    r.observer.disconnect();
    const probe = h.probe?.take() ?? { loops: [], presents: [], inputs: [] };
    return { begin: r.begin, end: performance.now(), rafs: r.rafs, longFrames: r.longFrames, phases: r.phases, probe, errors: [...h.errors], warnings: h.warnings.splice(0), held: figure?.surface.held, ratio: figure?.surface.ratio ?? 0 };
  };
  h.canvas = () => {
    const canvas = host.querySelector("canvas");
    if (canvas === null) return;
    const box = canvas.getBoundingClientRect();
    return { left: box.left, top: box.top, width: box.width, height: box.height, logicalWidth: size.width, logicalHeight: size.height, gestures };
  };
}
