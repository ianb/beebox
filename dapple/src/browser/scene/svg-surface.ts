// The browser surface that draws each frame as live SVG (history/2026-12-12-svg-plan.md, stage 3):
// the figure's `draw` is recorded as the GPU surface records it, and the scene
// is shown by kept <svg> elements stacked over the figure's canvas
// (live-svg.ts), whose symbol definitions are built once and whose body is
// patched frame by frame. Input, hit testing and the HTML layer are the
// runtime's, as on the GPU: the SVG takes no pointer events, so presses reach
// the canvas below.
//
// See docs/svg.md for approximations and the omissions reported once per kind.
import type { Scene, PixelsVersion } from "../../scene/nodes.js";
import type { HtmlPlaced } from "../../scene/html/nodes.js";
import type { FrameRecord } from "../../scene/recorder/frame.js";
import { LiveSvg } from "./live-svg.js";
import type { LiveHeld } from "./live-svg.js";
import type { FigureSurface, SurfaceState } from "./figure-surface.js";
import { RecordingSurface, type RecordingDeps } from "./recording-surface.js";
import { probe } from "../perf-probe.js";

export type SvgSurfaceDeps = RecordingDeps;

/** A pixels version as a PNG data URL (its bytes are straight RGBA). */
function pngOf(v: PixelsVersion): string {
  const c = document.createElement("canvas");
  c.width = v.width;
  c.height = v.height;
  const ctx = c.getContext("2d");
  if (ctx === null) return "";
  ctx.putImageData(new ImageData(new Uint8ClampedArray(v.data.buffer, v.data.byteOffset, v.data.byteLength).slice(), v.width, v.height), 0, 0);
  return c.toDataURL("image/png");
}

export class SvgSurface extends RecordingSurface implements FigureSurface {
  readonly #d: SvgSurfaceDeps;
  readonly #live: LiveSvg;
  readonly #resized: ResizeObserver | undefined;
  #state: SurfaceState = "awake";
  #ratio: number;
  #want: { readonly scene: Scene; readonly html: readonly HtmlPlaced[] | undefined } | undefined;
  #reported = 0;
  presents = 0;
  onLost: (message: string) => void = () => {};
  #markDrawn: () => void = () => {};
  readonly drawn = new Promise<void>((resolve) => {
    this.#markDrawn = resolve;
  });

  constructor(d: SvgSurfaceDeps) {
    super(d);
    this.#d = d;
    this.#ratio = d.ratio;
    const host = document.createElement("div");
    host.className = "dapple-svg";
    host.setAttribute("role", "group");
    // Over the canvas, under the HTML layer (z-index 2); presses go through to the canvas.
    Object.assign(host.style, { position: "absolute", zIndex: "1", pointerEvents: "none", overflow: "hidden", borderRadius: "6px" });
    this.#live = new LiveSvg(host, { colors: (css) => d.colors(css), png: pngOf, ratio: d.ratio, prefix: `dsvg${String(Math.floor(Math.random() * 1e6))}` });
    // A version whose definition the page keeps stays findable, so a return to it reuses the definition.
    this.recorder.holdSymbols((v) => this.#live.holds(v));
    d.canvas.parentElement?.append(host);
    this.#place();
    this.#resized = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => this.#place());
    this.#resized?.observe(d.canvas);
  }

  /** Put the layers' host on the canvas's box. */
  #place(): void {
    const c = this.#d.canvas;
    if (!(this.#live.host instanceof HTMLElement)) return;
    const s = this.#live.host.style;
    s.left = `${String(c.offsetLeft)}px`;
    s.top = `${String(c.offsetTop)}px`;
    s.width = `${String(c.offsetWidth)}px`;
    s.height = `${String(c.offsetHeight)}px`;
    this.#live.setBox(c.offsetWidth, c.offsetHeight);
  }

  forgetTextWidths(): void {
    super.forgetTextWidths();
    this.#live.clear();
  }

  protected submit(rec: FrameRecord): void {
    probe?.drew(rec.scene, rec.symbols);
    if (this.#state === "awake") this.#queue(rec.scene, rec.html);
  }

  /**
   * Show the frame once the code running now has finished (a microtask: before the browser renders). What runs after
   * `draw` (the controls overlay, the HTML layer) reads layout; after the SVG changed, each read would make the browser
   * restyle the whole SVG then and there, not once in the frame's own rendering. Frames queued meanwhile collapse to the
   * newest.
   */
  #queue(...[scene, html]: [scene: Scene, html?: readonly HtmlPlaced[]]): void {
    const queued = this.#want === undefined;
    this.#want = { scene, html };
    if (!queued) return;
    queueMicrotask(() => {
      const w = this.#want;
      this.#want = undefined;
      if (w !== undefined && this.#state === "awake") this.#show(w.scene, w.html);
    });
  }

  #show(...[scene, html]: [scene: Scene, html?: readonly HtmlPlaced[]]): void {
    // The HTML layer first: it reads layout, which after the SVG changed would force a restyle of every element.
    if (html !== undefined) this.#d.onHtml?.(html);
    const start = performance.now();
    try {
      const f = this.#live.show(scene, this.#ratio);
      probe?.svgPresented({ scene, start, spans: { "svg.lower": f.lowerMs, "svg.patch": f.patchMs } });
    } catch (error) {
      this.#d.onError(error);
      return;
    }
    const unsupported = this.#live.unsupported;
    for (const line of unsupported.slice(this.#reported)) this.log([`warning: svg: ${line}`], { level: "warn", once: `svg-unsupported:${line}` });
    this.#reported = unsupported.length;
    this.presents++;
    this.#markDrawn();
  }

  get unsupported(): readonly string[] { return this.#live.unsupported; }

  get held(): LiveHeld {
    return this.#live.held;
  }

  get state(): SurfaceState {
    return this.#state;
  }

  get ratio(): number {
    return this.#ratio;
  }

  /** Off screen: the DOM stays (the browser does not paint what is hidden), the loop stops. */
  sleep(): Promise<void> {
    if (this.#state === "awake") this.#state = "asleep";
    return Promise.resolve();
  }

  wake(): Promise<void> {
    if (this.#state !== "asleep") return Promise.resolve();
    this.#state = "awake";
    if (this.kept !== undefined) this.#show(this.kept.scene);
    return Promise.resolve();
  }

  /** Rebuild paper and snap placements at the new device ratio, on wake if asleep. */
  resize(ratio: number): Promise<void> {
    this.#place();
    if (ratio === this.#ratio) return Promise.resolve();
    this.#ratio = ratio;
    if (this.#state === "awake" && this.#want === undefined && this.kept !== undefined) this.#show(this.kept.scene);
    return Promise.resolve();
  }

  settled(): Promise<void> {
    return Promise.resolve();
  }

  fail(): Promise<void> {
    if (this.#state !== "destroyed") this.#state = "failed";
    this.#markDrawn();
    return Promise.resolve();
  }

  destroy(): Promise<void> {
    this.#state = "destroyed";
    this.#markDrawn();
    this.#resized?.disconnect();
    this.#live.host.remove();
    return Promise.resolve();
  }
}
