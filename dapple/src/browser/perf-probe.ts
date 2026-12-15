// The browser runtime's performance probe, for `cli perf` (headless/perf/): per
// animation frame, the milliseconds each runtime phase took (input folds,
// `update`, the model freeze, `draw` and its resolve, hit-scene re-records,
// the GPU renderer's lowering and encoding, the HTML layer), which symbol
// keys were recorded or lowered afresh, and when each batch of input reached
// the GPU. Off unless the page set `globalThis.__dapplePerf` before this
// module loaded. Off, `probe` is undefined: a per-input call site (update,
// freeze, hit test) is one undefined check; a per-frame one (`timed`, `looped`)
// also makes the closure it calls (five a frame); callbacks wrapped once at
// start (`probedSpan`, `probedHtml`) cost nothing.
import type { SurfaceRenderer } from "./scene/surface.js";
import type { PerfInput, PerfLoop, PerfSymbol, PerfPresent, PerfTake } from "../core/perf-data.js";

export type { PerfTake } from "../core/perf-data.js";

/** Entries kept at most, per list: about five minutes at 60 frames/s. */
const CAP = 20_000;

function push<T>(list: T[], item: T): void {
  list.push(item);
  if (list.length > CAP) list.splice(0, list.length - CAP);
}

interface OpenLoop {
  readonly at: number;
  readonly start: number;
  readonly spans: Record<string, number>;
  readonly calls: Record<string, number>;
  readonly recorded: PerfSymbol[];
  draw: number | undefined;
  folded: boolean;
}

export class PerfProbe {
  readonly #marks: boolean;
  #loops: PerfLoop[] = [];
  #presents: PerfPresent[] = [];
  #inputs: PerfInput[] = [];
  /** DOM input event timestamps since the last fold. */
  #events: number[] = [];
  /** Folded inputs not drawn yet, and drawn ones waiting for their frame's submit (frames collapse: a later present shows an earlier draw's inputs too). */
  #folded: PerfInput[] = [];
  #drawn: PerfInput[] = [];
  #loop: OpenLoop | undefined;
  #draws = 0;
  /** Each recorded scene's draw number, and the highest draw presented. */
  readonly #ids = new WeakMap<object, number>();
  #shown = 0;

  /** `marks`: also write each span as a `performance.measure`, so a Chrome trace shows it. */
  constructor(a: { marks: boolean }) {
    this.#marks = a.marks;
  }

  now(): number {
    return performance.now();
  }

  /** The page harness heard a DOM input event at `at` (its `timeStamp`). */
  event(at: number): void {
    this.#events.push(at);
  }

  #add(a: { spans: Record<string, number>; calls?: Record<string, number>; name: string; start: number }): void {
    const end = performance.now();
    a.spans[a.name] = (a.spans[a.name] ?? 0) + (end - a.start);
    if (a.calls !== undefined) a.calls[a.name] = (a.calls[a.name] ?? 0) + 1;
    if (this.#marks) performance.measure(`cl:${a.name}`, { start: a.start, end });
  }

  /** A phase that began at `start` ended now; outside a loop callback (the constructor's first draw) it counts in no frame. */
  span(name: string, start: number | undefined): void {
    const l = this.#loop;
    if (start === undefined || l === undefined) return;
    this.#add({ spans: l.spans, calls: l.calls, name, start });
  }

  /** Run `fn` as the phase `name`. */
  time<T>(name: string, fn: () => T): T {
    const start = performance.now();
    try {
      return fn();
    } finally {
      this.span(name, start);
    }
  }

  /** Run `fn` as the loop callback for the animation frame at `at`. */
  loop(at: number, fn: () => void): void {
    const l: OpenLoop = { at, start: performance.now(), spans: {}, calls: {}, recorded: [], draw: undefined, folded: false };
    this.#loop = l;
    try {
      fn();
    } finally {
      // A callback that ran a step and folded no input: events from before it made none (a move the figure ignored); they date nothing.
      if ((l.calls["update:tick"] ?? 0) > 0 && !l.folded) this.#events = this.#events.filter((t) => t > l.start);
      this.#loop = undefined;
      push(this.#loops, { at: l.at, ms: performance.now() - l.start, spans: l.spans, calls: l.calls, recorded: l.recorded, draw: l.draw });
    }
  }

  /** The runtime folded inputs of these types; the next draw shows them. */
  folded(types: readonly string[]): void {
    const now = performance.now();
    if (this.#loop !== undefined) this.#loop.folded = true;
    const events = this.#events.splice(0);
    const input: PerfInput = { types, first: Math.min(now, ...events), last: events.length === 0 ? now : Math.max(...events), folded: now, draw: undefined, submitted: undefined };
    this.#folded.push(input);
    push(this.#inputs, input);
  }

  /** A `draw` recorded `scene`; its present carries the draw's number. */
  drew(scene: object, recorded: readonly { key: string; ms: number }[]): void {
    const id = ++this.#draws;
    this.#ids.set(scene, id);
    if (this.#loop !== undefined) {
      this.#loop.draw = id;
      this.#loop.recorded.push(...recorded);
    }
    for (const input of this.#folded) input.draw = id;
    this.#drawn.push(...this.#folded.splice(0));
  }

  /** The surface submitted `scene`'s frame: its inputs and every earlier draw's are on their way to the screen. */
  #presented(a: { scene: object; start: number; spans: Record<string, number>; stats: SurfaceRenderer["stats"]; device: GPUDevice }): void {
    const draw = this.#ids.get(a.scene) ?? 0;
    const { stats } = a;
    for (const [name, ms] of Object.entries(stats.cpu)) a.spans[`render.${name}`] = ms;
    const entry = this.#submitted({ draw, start: a.start, spans: a.spans, lowered: stats.symbols.map((p) => ({ key: p.key, ms: p.ms, tiles: p.tiles })), tilesDrawn: stats.tilesDrawn, tileHits: stats.tileHits });
    void a.device.queue.onSubmittedWorkDone().then(() => {
      entry.gpuDone = performance.now();
    });
  }

  /**
   * The SVG surface patched the DOM to show `scene` (history/2026-12-12-svg-plan.md stage 3): its spans are `svg.lower` and `svg.patch`.
   * The browser's style, layout and paint come after, in the same animation frame: they show in frame intervals and
   * long animation frames, not here.
   */
  svgPresented(a: { scene: object; start: number; spans: Record<string, number> }): void {
    this.#submitted({ draw: this.#ids.get(a.scene) ?? 0, start: a.start, spans: a.spans, lowered: [], tilesDrawn: 0, tileHits: 0 });
  }

  #submitted(a: Pick<PerfPresent, "draw" | "start" | "spans" | "lowered" | "tilesDrawn" | "tileHits">): PerfPresent {
    const { draw } = a;
    const submitted = performance.now();
    const entry: PerfPresent = { ...a, again: draw <= this.#shown, submitted, gpuDone: undefined };
    this.#shown = Math.max(this.#shown, draw);
    push(this.#presents, entry);
    const shown = this.#drawn.filter((i) => (i.draw ?? 0) <= draw);
    this.#drawn = this.#drawn.filter((i) => (i.draw ?? 0) > draw);
    for (const input of shown) input.submitted = submitted;
    return entry;
  }

  /** `renderer`, its `prepare` and `present` timed: each present is one `PerfPresent`. */
  wrap(a: { device: GPUDevice; renderer: SurfaceRenderer }): SurfaceRenderer {
    const r = a.renderer;
    let begun: { start: number; prepare: number } | undefined;
    return {
      prepare: async (scene) => {
        const start = performance.now();
        try {
          return await r.prepare(scene);
        } finally {
          begun = { start, prepare: performance.now() - start };
        }
      },
      present: async (...args) => {
        const start = performance.now();
        const out = await r.present(...args);
        const spans: Record<string, number> = { "present.prepare": begun?.prepare ?? 0, "present.render": performance.now() - start };
        this.#presented({ scene: args[0], start: begun?.start ?? start, spans, stats: r.stats, device: a.device });
        begun = undefined;
        return out;
      },
      release: (options) => r.release(options),
      destroy: () => r.destroy(),
      get held() {
        return r.held;
      },
      get stats() {
        return r.stats;
      },
    };
  }

  /** The HTML layer synced to the last frame presented: its time counts in that present. */
  html(fn: () => void): void {
    const start = performance.now();
    try {
      fn();
    } finally {
      const last = this.#presents.at(-1);
      if (last !== undefined) this.#add({ spans: last.spans, name: "present.html", start });
    }
  }

  take(): PerfTake {
    const out = { loops: this.#loops, presents: this.#presents, inputs: this.#inputs };
    this.#loops = [];
    this.#presents = [];
    this.#inputs = [];
    this.#events = [];
    return out;
  }
}

function startProbe(): PerfProbe | undefined {
  const config: unknown = Reflect.get(globalThis, "__dapplePerf");
  if (typeof config !== "object" || config === null) return undefined;
  const made = new PerfProbe({ marks: Reflect.get(config, "marks") === true });
  Reflect.set(config, "probe", made);
  return made;
}

/** The page's probe, or undefined (the normal case: nothing is measured). */
export const probe: PerfProbe | undefined = startProbe();

/** Run `fn`, as the phase `name` when the probe is on. */
export function timed<T>(name: string, fn: () => T): T {
  return probe === undefined ? fn() : probe.time(name, fn);
}

/** The surface's renderer, timed when the probe is on. */
export function probedRenderer(a: { device: GPUDevice; renderer: SurfaceRenderer }): SurfaceRenderer {
  return probe === undefined ? a.renderer : probe.wrap(a);
}

/** `fn`, timed as the phase `name` of the frame it runs in when the probe is on; `fn` itself when it is off. */
export function probedSpan<A extends unknown[]>(name: string, fn: (...args: A) => void): (...args: A) => void {
  const p = probe;
  return p === undefined ? fn : (...args) => p.time(name, () => fn(...args));
}

/** The HTML layer's sync, timed when the probe is on. */
export function probedHtml<T>(sync: (html: T) => void): (html: T) => void {
  const p = probe;
  return p === undefined ? sync : (html) => p.html(() => sync(html));
}

/** Run the loop callback `fn` for the animation frame at `at`, as one frame when the probe is on. */
export function looped(at: number, fn: () => void): void {
  if (probe === undefined) fn();
  else probe.loop(at, fn);
}
