// Shared fake-DOM + fake-rAF harness for the browser mount tests. Importing
// this module installs `document`/`requestAnimationFrame`/`cancelAnimationFrame`
// fakes on globalThis — node --test runs each file in its own process, so the
// install can't leak into the SSR test's asserted-DOM-free environment.
import type { ParamsDecl } from "@ianbicking/canvas-loop";
import type { FigureGpu } from "@ianbicking/canvas-loop/browser";
import { openTextMeasurer } from "../src/device/open.js";
import type { GpuHandle } from "../src/device/open.js";
import type { GpuLease } from "../src/browser/scene/shared-gpu.js";
import { emptyWork } from "../src/gpu/renderer.js";
import type { SurfaceRenderer } from "../src/browser/scene/surface.js";

// ── fake DOM ─────────────────────────────────────────────────────────

type Listener = (event: unknown) => void;

/** How a fake `<img>` loads once its `src` is set: at once, unless a test holds or fails it (`loadWith`); then it fires `load` or `error`. */
let loader: (img: FakeElement) => Promise<void> = async () => {};

/** Make each fake image's load call `fn` (undefined: load at once again). */
export function loadWith(fn: ((img: FakeElement) => Promise<void>) | undefined): void {
  loader = fn ?? (async () => {});
}

export class FakeElement {
  tagName: string;
  className = "";
  textContent = "";
  type = "";
  value = "";
  min = "";
  max = "";
  step = "";
  checked = false;
  selected = false;
  tabIndex = -1;
  title = "";
  clientWidth = 0;
  clientHeight = 0;
  offsetLeft = 0;
  offsetTop = 0;
  offsetWidth = 0;
  offsetHeight = 0;
  attributes = new Map<string, string>();
  width = 0;
  height = 0;
  style: Record<string, string> = {};
  children: FakeElement[] = [];
  parent: FakeElement | null = null;
  listeners = new Map<string, Listener[]>();
  addedListeners = 0;
  removedListeners = 0;

  constructor(tagName: string) {
    this.tagName = tagName;
    // CSSStyleDeclaration's property-name calls, over the same camelCase fields the tests read; not enumerable, so a style compares as its values.
    const style = this.style;
    const camel = (property: string): string => property.replace(/-([a-z])/gu, (_, c: string) => c.toUpperCase());
    Object.defineProperties(style, {
      getPropertyValue: { value: (property: string): string => style[camel(property)] ?? "" },
      setProperty: { value: (property: string, value: string): void => void (style[camel(property)] = value) },
    });
  }
  append(...kids: FakeElement[]): void {
    for (const kid of kids) {
      kid.parent = this;
      this.children.push(kid);
    }
  }
  replaceChildren(...kids: FakeElement[]): void {
    for (const kid of this.children) kid.parent = null;
    this.children = [];
    this.append(...kids);
  }
  remove(): void {
    if (this.parent === null) return;
    this.parent.children = this.parent.children.filter((c) => c !== this);
    this.parent = null;
  }
  addEventListener(type: string, fn: Listener): void {
    this.addedListeners += 1;
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  removeEventListener(type: string, fn: Listener): void {
    this.removedListeners += 1;
    this.listeners.set(type, (this.listeners.get(type) ?? []).filter((f) => f !== fn));
  }
  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }
  /** Calls recorded, so key-engagement tests can assert what the controller asked for. */
  calls: string[] = [];
  focus(): void {
    // No real focus here: the call is recorded, and a test fires "focus" itself.
    this.calls.push("focus");
  }
  blur(): void {
    this.calls.push("blur");
  }
  scrollIntoView(): void {
    this.calls.push("scrollIntoView");
  }
  #src = "";
  /** An `<img>`'s source: setting it loads the image through `loadWith`'s function and fires `load` or `error`. */
  get src(): string {
    return this.#src;
  }
  set src(value: string) {
    this.#src = value;
    if (this.tagName === "img") void loader(this).then(() => this.fire("load", {}), (error: unknown) => this.fire("error", error));
  }
  /** Insert `kid` as this element's first child. */
  prepend(kid: FakeElement): void {
    kid.remove();
    kid.parent = this;
    this.children.unshift(kid);
  }
  get parentElement(): FakeElement | null {
    return this.parent;
  }
  /** The element's classes, as `className` holds them. */
  readonly classList = {
    contains: (name: string): boolean => this.className.split(" ").includes(name),
    add: (name: string): void => {
      if (!this.classList.contains(name)) this.className = `${this.className} ${name}`.trim();
    },
    remove: (name: string): void => {
      this.className = this.className.split(" ").filter((c) => c !== "" && c !== name).join(" ");
    },
  };
  /** Insert `kid` right after this element in its parent. */
  after(kid: FakeElement): void {
    const parent = this.parent;
    if (parent === null) return;
    kid.parent = parent;
    parent.children.splice(parent.children.indexOf(this) + 1, 0, kid);
  }
  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }
  /** Pointers captured by this element (pointer ids). */
  captured = new Set<number>();
  setPointerCapture(id: number): void {
    this.captured.add(id);
  }
  hasPointerCapture(id: number): boolean {
    return this.captured.has(id);
  }
  releasePointerCapture(id: number): void {
    this.captured.delete(id);
  }
  /** Call this element's listeners for `type` with `event`. */
  fire(type: string, event: unknown): void {
    for (const fn of this.listeners.get(type) ?? []) fn(event);
  }
  /** Whether `other` is this element or inside it. */
  contains(other: unknown): boolean {
    for (let at: FakeElement | null = other instanceof FakeElement ? other : null; at !== null; at = at.parent) if (at === this) return true;
    return false;
  }
  /** Fire `event.type` here, then on each parent while the event bubbles. */
  dispatchEvent(event: Event): boolean {
    this.fire(event.type, event);
    if (event.bubbles) this.parent?.dispatchEvent(event);
    return true;
  }
  getBoundingClientRect(): { left: number; top: number; width: number; height: number } {
    return { left: 0, top: 0, width: this.width, height: this.height };
  }
  /** What the WebGPU context stand-in was asked: configured and unconfigured counts. */
  gpuContext = { configured: 0, unconfigured: 0 };
  getContext(kind: string): unknown {
    if (kind === "webgpu") {
      return { configure: () => void this.gpuContext.configured++, unconfigure: () => void this.gpuContext.unconfigured++, getCurrentTexture: () => ({}) };
    }
    // A permissive 2D-context stand-in: method calls no-op, property sets stick.
    if (kind !== "2d") return null;
    // Property writes land on the target; reads of unset names yield a no-op
    // function, so any context method call succeeds.
    const target: Record<PropertyKey, unknown> = {};
    return new Proxy(target, {
      get: (t, prop) => (prop in t ? t[prop] : () => null),
    });
  }
  click(): void {
    for (const fn of this.listeners.get("click") ?? []) fn({});
  }
  /** Depth-first search of the fake tree. */
  find(match: (el: FakeElement) => boolean): FakeElement | null {
    if (match(this)) return this;
    for (const kid of this.children) {
      const hit = kid.find(match);
      if (hit !== null) return hit;
    }
    return null;
  }
}

export function asHTMLElement(el: FakeElement): HTMLElement {
  // eslint-disable-next-line no-restricted-syntax -- test boundary: the fake element stands in for the DOM element mount code duck-types against
  return el as unknown as HTMLElement;
}

export function asHTMLCanvas(el: FakeElement): HTMLCanvasElement {
  // eslint-disable-next-line no-restricted-syntax -- test boundary: the fake element stands in for the canvas element attachSketch duck-types against
  return el as unknown as HTMLCanvasElement;
}

export const rafState: {
  next: number;
  pending: Map<number, (now: number) => void>;
  cancelled: number[];
  now: number;
} = {
  next: 1,
  pending: new Map(),
  cancelled: [],
  now: 0,
};

/** Holds the fake document's listeners (figures watch `visibilitychange`). */
const documentEvents = new FakeElement("#document");

Object.assign(globalThis, {
  document: {
    createElement: (tag: string) => new FakeElement(tag),
    createElementNS: (_ns: string, tag: string) => new FakeElement(tag),
    activeElement: null,
    visibilityState: "visible",
    addEventListener: (type: string, fn: Listener) => documentEvents.addEventListener(type, fn),
    removeEventListener: (type: string, fn: Listener) => documentEvents.removeEventListener(type, fn),
  },
  requestAnimationFrame: (cb: (now: number) => void): number => {
    rafState.pending.set(rafState.next, cb);
    return rafState.next++;
  },
  cancelAnimationFrame: (id: number): void => {
    rafState.cancelled.push(id);
    rafState.pending.delete(id);
  },
});

// ── stand-in GPU ─────────────────────────────────────────────────────

Object.assign(globalThis, { GPUTextureUsage: Reflect.get(globalThis, "GPUTextureUsage") ?? { RENDER_ATTACHMENT: 16, COPY_DST: 2 } });

/** A lease on a stand-in device: the figure code reads only `device` off the handle. */
export interface FakeLease extends GpuLease {
  released: boolean;
  /** Lose the device, as a driver reset would. */
  lose(): void;
}

export function fakeLease(): FakeLease {
  let listener: ((info: GPUDeviceLostInfo) => void) | undefined;
  const lease: FakeLease = {
    // eslint-disable-next-line no-restricted-syntax -- test stand-in: the figure reads only `device` off the handle, and only for its own getter
    gpu: { device: {} } as GpuHandle,
    released: false,
    onLost: (l) => {
      listener = l;
    },
    release: () => {
      lease.released = true;
      listener = undefined;
    },
    // eslint-disable-next-line no-restricted-syntax -- test stand-in: the listener reads only `reason` and `message`
    lose: () => listener?.({ reason: "unknown", message: "driver reset" } as GPUDeviceLostInfo),
  };
  return lease;
}

const stubRenderer = (present?: () => Promise<void>) => (): SurfaceRenderer => ({
  prepare: async () => [],
  present: async () => {
    await present?.();
  },
  release: () => {},
  destroy: () => {},
  held: { textures: 0, bytes: 0, inUse: 0, images: 0, imageBytes: 0, strokes: 0, geometry: 0, tiles: 0, tileBytes: 0, arenaBytes: 0, arenaCpu: 0, meshBuffers: 0, meshTargets: 0, meshCpu: 0, meshChunks: 0 },
  // eslint-disable-next-line no-restricted-syntax -- test stand-in: the surface reads only the new-picture costs, work counters and refused tiles of the stats it passes through
  stats: { pictures: [], work: emptyWork(), turns: { tilesRefused: 0 } } as unknown as SurfaceRenderer["stats"],
});

const text = await openTextMeasurer();

/**
 * A figure's device, text and colors as stand-ins: `lease` opens a fake lease
 * (pass a pending promise to hold the figure before `ready`). Colors parse as
 * opaque black.
 */
export function fakeGpu(lease?: () => Promise<GpuLease>, present?: () => Promise<void>): FigureGpu {
  return { lease: lease ?? (async () => fakeLease()), text, colors: () => [0, 0, 0, 1], makeRenderer: stubRenderer(present) };
}

/** Let pending promises and the figure's lazy import settle. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
}

/**
 * Turn the event loop until `done()` holds, for work that leaves the microtask
 * queue (a real DecompressionStream inflates on the thread pool, so a fixed
 * number of turns is not enough under load). Fails after `turns` turns.
 */
export async function settleUntil(...args: [done: () => boolean, turns?: number]): Promise<void> {
  const [done, turns = 5000] = args;
  for (let i = 0; i < turns; i++) {
    if (done()) return;
    await new Promise((r) => setImmediate(r));
  }
  throw new Error(`settleUntil: still not done after ${turns} event-loop turns`);
}

/** Fire every pending rAF callback `times` times, 17 virtual ms apart. */
export function runFrames(times: number): void {
  for (let i = 0; i < times; i += 1) {
    rafState.now += 17;
    const batch = [...rafState.pending.entries()];
    for (const [id, cb] of batch) {
      rafState.pending.delete(id);
      cb(rafState.now);
    }
  }
}

export function captureWarnings(fn: () => void): string[] {
  const warnings: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(" "));
  };
  try {
    fn();
  } finally {
    console.warn = original;
  }
  return warnings;
}

/** As captureWarnings, for a body that awaits (the figure starts asynchronously). */
export async function captureWarningsAsync(fn: () => Promise<void>): Promise<string[]> {
  const warnings: string[] = [];
  const original = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(" "));
  };
  try {
    await fn();
  } finally {
    console.warn = original;
  }
  return warnings;
}

// ── test sketch module ───────────────────────────────────────────────

export const decl = {
  speed: { type: "number", min: 0, max: 5, default: 1 },
  glow: { type: "boolean", default: true },
  tone: { type: "select", options: ["sky", "ember"], default: "sky" },
  reset: { type: "trigger" },
} as const satisfies ParamsDecl;

export function makeModule(): { module: Record<string, unknown>; counters: { draws: number } } {
  const counters = { draws: 0 };
  const module = {
    params: decl,
    canvas: { width: 120, height: 90 },
    init: () => ({ t: 0 }),
    // A moving sketch: each tick is a new model, so each frame draws (a still one draws once).
    update: (model: { t: number }) => ({ t: model.t + 1 }),
    draw: () => {
      counters.draws += 1;
      return null;
    },
  };
  return { module, counters };
}
