// The browser runtime's surface for scene sketches: each `draw` is recorded
// (draft section 8) and the scene drawn through the GPU renderer into the
// figure's WebGPU canvas. The last record is kept: waking from sleep draws it
// again without calling `draw`, so logs and snapshots neither repeat nor go
// missing. Every GPU step (a frame, sleep's release, waking) runs in one
// queue, so a release never lands inside a frame; frames that arrive while
// one is drawing collapse to the newest.
import type { ParamsDecl, ParamValues, StillsDecl } from "../../core/tea.js";
import type { TextBox, TextOptions, TextRun } from "../../core/paint.js";
import type { PlaygroundModule } from "../sketch-types.js";
import { SketchMountError } from "../../scene/errors.js";
import type { TextMeasure } from "../../core/text/measure.js";
import type { DrawSurface, Drawn, SurfaceLog } from "../runtime/engine.js";
import type { TextMeasurer } from "../../core/text/measure.js";
import type { ColorParser } from "../../scene/colors.js";
import { CostWatch, GpuRenderer, TileRetries } from "../../gpu/renderer.js";
import type { Pixels } from "../../gpu/renderer.js";
import { SceneRecorder } from "../../scene/recorder/view.js";
import type { NoteSink } from "../../scene/recorder/notes/record.js";
import type { Scene } from "../../scene/nodes.js";
import type { GpuHandle } from "../../device/open.js";
import type { GpuLease, LeaseGpu } from "./shared-gpu.js";
import { leaseGpu, noteShaderRan, shaderLoss, shadersOffOnPage } from "./shared-gpu.js";
import { PictureCosts } from "../../scene/picture-costs.js";
import { PAGE_LIMITS, SameDrawingWatch } from "../../scene/same-drawing/watch.js";
import { setDensity } from "../density.js";
import type { PictureCost } from "../../scene/picture-costs.js";
import type { DecodedImages } from "../../scene/images/preload.js";
import type { HtmlPlaced } from "../../scene/html/nodes.js";
import { probe, probedRenderer, timed } from "../perf-probe.js";
import { UnderScenes } from "../../scene/stills/under-frame.js";
import type { SubmittedUnder } from "../../scene/stills/under-frame.js";

/** Everything one `draw` produced (draft section 8). */
type FrameRecord = ReturnType<SceneRecorder["record"]>;

/** One frame on screen: why it was drawn, when its work was submitted, and how long that took. */
export interface Presented {
  readonly why: "frame" | "wake" | "resize";
  readonly at: number;
  readonly ms: number;
}

export interface SceneSurfaceDeps {
  readonly canvas: HTMLCanvasElement;
  readonly size: { width: number; height: number };
  /** Device pixels per logical pixel at the start; `resize` changes it. */
  readonly ratio: number;
  readonly seed: number;
  readonly decl: ParamsDecl;
  /** The sketch's `draw`, called with the recorder as its View (a scene sketch's `draw` takes the draft View). */
  readonly draw: PlaygroundModule["draw"];
  readonly text: TextMeasurer;
  /** Parses colors at the call (`colorsFrom(browser2d())`, made at mount), so a bad color fails there, naming the call. */
  readonly colors: ColorParser;
  /** The sketch's decoded images, which `v.image` draws. */
  readonly images?: DecodedImages;
  /** The sketch's stills, which `v.still` draws. */
  readonly stills?: StillsDecl;
  /** Stills the host shows as an image beneath the canvas (with `onUnder`): a frame that places one `under: true` presents only its foreground. */
  readonly stillImages?: ReadonlySet<string>;
  /** As each presented frame is submitted: its under still shown as an image, with the size it was drawn at, or `undefined` for none. */
  readonly onUnder?: (under: SubmittedUnder | undefined) => void;
  readonly lease: GpuLease;
  /** A frame failed to draw on the GPU: the figure stops and reports it. */
  readonly onError: (error: unknown) => void;
  /** Development: warn when a presented frame's work passes its budget (gpu/budget.ts). Off for a published figure. */
  readonly costWarnings?: boolean;
  /** Opens a new lease after a lost device (default: the page's shared device). */
  readonly openLease?: LeaseGpu;
  /** Makes the renderer for a device (default: `GpuRenderer`); tests pass a stand-in. */
  readonly makeRenderer?: (gpu: GpuHandle) => SurfaceRenderer;
  /** A frame is on screen: the `popup` and `buttons` nodes its draw returned, so the HTML over the canvas matches the frame shown. */
  readonly onHtml?: (html: readonly HtmlPlaced[]) => void;
}

/** What the surface uses of a renderer. */
export type SurfaceRenderer = Pick<GpuRenderer, "prepare" | "present" | "release" | "destroy" | "held" | "stats">;

/**
 * The surface that configured each canvas last. A torn-down surface's queued
 * `unconfigure` must not undo a newer surface on the same canvas (React reuses
 * the element when the module changes).
 */
const OWNERS = new WeakMap<HTMLCanvasElement, SceneSurface>();

/** `failed`: a frame threw; GPU resources are freed, the canvas keeps its last frame until teardown. */
export type State = "awake" | "asleep" | "lost" | "failed" | "destroyed";

export class SceneSurface implements DrawSurface {
  readonly #d: SceneSurfaceDeps;
  readonly #recorder: SceneRecorder;
  readonly #context: GPUCanvasContext;
  readonly textMeasure: TextMeasure;
  #lease: GpuLease;
  /** Device pixels per logical pixel: the canvas's now, and the one the last `resize` asked for. */
  #ratio: number;
  #wanted: number;
  #renderer: SurfaceRenderer | undefined;
  #state: State = "awake";
  #params: ParamValues<ParamsDecl> = {};
  #kept: FrameRecord | undefined;
  /** Each recorded scene's HTML nodes, handed on when that scene is presented. */
  readonly #htmlFor = new WeakMap<Scene, readonly HtmlPlaced[]>();
  readonly #under: UnderScenes;
  /** The simulation frame the kept record was drawn for. */
  #keptFrame = 0;
  #want: { readonly scene: Scene; readonly frame: number } | undefined;
  /** The host emptied the renderer's caches (sleep, a released renderer, a new device): the next frame drawn refills them. */
  #cold = false;
  #frameNow: () => number = () => 0;
  #frameQueued = false;
  #tail: Promise<void> = Promise.resolve();
  #log: SurfaceLog = () => {};
  readonly #costs = new PictureCosts();
  /** Cost warnings: a presented frame's work over budget, once per counter and top drawing. */
  readonly #watch: CostWatch | undefined;
  /** With cost warnings: drawings rebuilt unchanged (scene/same-drawing/watch.ts). */
  readonly #same: SameDrawingWatch | undefined;
  /** `draw` calls recorded, and frames put on screen. */
  records = 0;
  presents = 0;
  readonly #retries = new TileRetries<Scene>();
  /** Read every presented frame back into `lastPixels` (testing; costs a readback per frame). */
  capture = false;
  lastPixels: Pixels | undefined;
  /** With `capture`, the frame drawn on waking. */
  wakePixels: Pixels | undefined;
  readonly presented: Presented[] = [];
  /** Sleep frees GPU textures only, keeping CPU-side caches (brush expansions, coverage geometry, glyphs). */
  keepCpuOnSleep = false;
  /** The device was lost; the figure shows `message` until it wakes. */
  onLost: (message: string) => void = () => {};
  #markDrawn: () => void = () => {};
  /** Resolves once a frame is on screen, or the surface ends first: a device lost during frame 0 waits for a wake. */
  readonly drawn = new Promise<void>((resolve) => {
    this.#markDrawn = resolve;
  });

  constructor(d: SceneSurfaceDeps) {
    this.#d = d;
    this.#lease = d.lease;
    this.#watch = d.costWarnings === true ? new CostWatch("every presented frame") : undefined;
    this.#same = d.costWarnings === true ? new SameDrawingWatch(PAGE_LIMITS) : undefined;
    this.#ratio = d.ratio;
    this.#wanted = d.ratio;
    const ctx = d.canvas.getContext("webgpu");
    if (ctx === null) throw new SketchMountError({ detail: "the canvas gave no WebGPU context (it may already have another context)" });
    this.#context = ctx;
    OWNERS.set(d.canvas, this);
    // `v.warn` reaches the console as it is called, once per key (the engine), whichever redraw (hit test, paused) made it.
    const onNote: NoteSink = (note) => note.sketch !== undefined && this.#log([`warning: ${note.message}`], { level: "warn", once: note.sketch.key });
    this.#recorder = new SceneRecorder(d.size, { onNote, text: d.text, colors: d.colors, seed: d.seed, params: { decl: d.decl, values: () => this.#params }, ...(d.images === undefined ? {} : { images: d.images }), ...(d.stills === undefined ? {} : { stills: d.stills }), ...(d.stillImages === undefined ? {} : { stillImages: d.stillImages }) });
    this.#under = new UnderScenes({ images: d.stillImages, onUnder: d.onUnder });
    this.textMeasure = {
      width: (content, options) => d.text.width(content, options),
      bounds: (...[content, box, options]: [string | readonly TextRun[], TextBox, TextOptions?]) => d.text.place(content, { box, options: options ?? {}, where: { transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, pixelRatio: 1, canvas: d.size } }).bounds,
    };
    this.#attach();
  }

  /** The runtime's log sink and its frame now; set once the runtime exists. */
  bind(...[log, frame]: [SurfaceLog, (() => number)?]): this {
    this.#log = log;
    if (frame !== undefined) this.#frameNow = frame;
    return this;
  }

  #attach(): void {
    const { gpu } = this.#lease;
    this.#context.configure({ device: gpu.device, format: "rgba8unorm", usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_DST, alphaMode: "premultiplied" });
    // A shader that fails to compile here draws its group without it; after a loss where shaders ran, none draw (shared-gpu.ts).
    this.#renderer = probedRenderer({ device: gpu.device, renderer: this.#d.makeRenderer?.(gpu) ?? new GpuRenderer(gpu, { shaders: { drop: true, off: shadersOffOnPage, ran: noteShaderRan } }) });
    const lease = this.#lease;
    lease.onLost((info) => {
      if (this.#lease !== lease || this.#state === "destroyed" || this.#state === "failed") return;
      this.#state = "lost";
      this.#renderer = undefined;
      const off = shaderLoss() ? " Shader effects are turned off on this page until it is reloaded." : "";
      this.onLost(`The GPU device was lost (${info.reason === "unknown" ? info.message : info.reason}). The figure redraws when it next comes into view.${off}`);
    });
  }

  /**
   * A web font finished loading: forget measured widths and picture versions
   * (bodies record again), and free glyph bitmaps and picture rasters drawn
   * with the fallback font. The runtime then calls `draw` again.
   */
  forgetTextWidths(): void {
    this.#d.text.clear();
    this.#recorder.forgetPictures();
    void this.#enqueue(() => {
      this.#renderer?.release();
      this.#cold = true;
    });
  }

  /** Draw and show `model` with `params`; `sounded` when a fold since the last draw started a sound (such a redraw is not idle). */
  draw(...[model, params, sounded]: [unknown, ParamValues<ParamsDecl>, boolean?]): Drawn {
    const rec = timed("draw.record", () => this.#record(model, params));
    // The scene the canvas presents (a built frame's foreground), so the probe ties its present to this draw; hits use `rec.scene`.
    const shown = this.#under.shown(rec);
    probe?.drew(shown, rec.pictures);
    this.records++;
    this.#costs.recorded(rec.pictures);
    for (const line of rec.logs) this.#log([line]);
    for (const w of rec.warnings) this.#log([`warning: ${w}`], { frame: this.#frameNow(), level: "warn" });
    if (rec.cursor !== undefined && this.#d.canvas.style.cursor !== rec.cursor) this.#d.canvas.style.cursor = rec.cursor;
    this.#kept = rec;
    this.#htmlFor.set(shown, rec.html);
    this.#keptFrame = this.#frameNow();
    const frame = this.#keptFrame;
    for (const w of timed("draw.same", () => this.#same?.drew({ frame, scene: rec.scene, controls: [...rec.controls, ...rec.html], model, params, sounded: sounded === true })) ?? []) this.#log([`warning: ${w}`], { frame, level: "warn" });
    this.#show({ scene: shown, frame: this.#keptFrame });
    return { placements: new Map(rec.controls.map((c) => [c.name, c.box])), scene: rec.scene };
  }

  recordScene(model: unknown, params: ParamValues<ParamsDecl>): Scene {
    return this.#record(model, params).scene;
  }

  #record(model: unknown, params: ParamValues<ParamsDecl>): FrameRecord {
    this.#params = params;
    return this.#recorder.record((v): unknown => timed("draw.view", () => Reflect.apply(this.#d.draw, undefined, [v, model, params])));
  }

  /** The last recorded frame (kept for waking). */
  get kept(): FrameRecord | undefined {
    return this.#kept;
  }

  /** Bytes and counts the renderer holds between frames (zero while asleep). */
  get held(): SurfaceRenderer["held"] | undefined {
    return this.#renderer?.held;
  }

  /** What new picture versions cost, by key, since the last call (picture-costs.ts): a dev readout of which pictures make frames slow. */
  pictureCosts(): PictureCost[] {
    return this.#costs.take();
  }

  /** Counts and CPU times of the last frame drawn. */
  get stats(): SurfaceRenderer["stats"] | undefined {
    return this.#renderer?.stats;
  }

  get state(): State {
    return this.#state;
  }

  get device(): GPUDevice {
    return this.#lease.gpu.device;
  }

  #enqueue(op: () => Promise<void> | void): Promise<void> {
    const run = this.#tail.then(op);
    // The caller gets `run` and sees its rejection; the tail only orders the next op after it settles.
    this.#tail = run.catch(() => {});
    return run;
  }

  #show(want: { scene: Scene; frame: number }): void {
    this.#want = want;
    if (this.#frameQueued) return;
    this.#frameQueued = true;
    void this.#enqueue(async () => {
      this.#frameQueued = false;
      const s = this.#want;
      this.#want = undefined;
      if (s !== undefined && this.#state === "awake") await this.#present(s.scene, { why: "frame", frame: s.frame });
    });
  }

  async #present(...[scene, at]: [Scene, { why: Presented["why"]; frame: number }]): Promise<void> {
    const { why } = at;
    const renderer = this.#renderer;
    if (renderer === undefined) return;
    const t0 = performance.now();
    try {
      // New shader effects compile before the canvas texture is taken: it is valid only until this task yields.
      const prepared = await renderer.prepare(scene);
      // Failed, torn down or asleep while preparing: no frame is submitted, so nothing shows the under layer again.
      if (this.#renderer !== renderer || this.#state !== "awake") return;
      for (const w of this.#watch === undefined ? [] : prepared) this.#log([`warning: ${w}`], { frame: at.frame, level: "warn" });
      const complete = this.#retries.takeComplete();
      const px = await renderer.present(scene, { ratio: this.#ratio, target: this.#context.getCurrentTexture(), read: this.capture, complete, submitted: this.#under.submitted });
      // A loss while presenting drops the renderer: a frame it then finishes is not on screen.
      if (this.#renderer !== renderer) return;
      if (renderer.stats.pictures.length > 0) this.#costs.lowered(renderer.stats.pictures);
      // A wake, a resize or a refill after a release draws into empty caches: not the drawing's cost.
      const cold = this.#cold || why !== "frame";
      this.#cold = false;
      for (const w of this.#watch?.check(renderer.stats.work, { frame: at.frame, ratio: this.#ratio, cold }) ?? []) this.#log([`warning: ${w}`], { frame: at.frame, level: "warn" });
      if (px !== undefined) this.lastPixels = px;
      if (px !== undefined && why === "wake") this.wakePixels = px;
      // A tile refused for this frame's new-raster budget draws on a later present: present the same scene again
      // until none is refused (each present keeps what it drew), unless a newer scene is already waiting.
      if (this.#retries.after({ scene, refused: renderer.stats.turns.tilesRefused > 0, complete }) && this.#want === undefined) this.#show({ scene, frame: at.frame });
    } catch (error) {
      // A lost device fails its frames; the loss is reported once, by `onLost`.
      if (this.#state === "awake" && this.#renderer === renderer) this.#d.onError(error);
      return;
    }
    this.presents++;
    this.#d.onHtml?.(this.#htmlFor.get(scene) ?? []);
    this.#markDrawn();
    this.presented.push({ why, at: performance.now(), ms: performance.now() - t0 });
    if (this.presented.length > 600) this.presented.splice(0, 300);
  }

  /**
   * Off screen: free every GPU texture and kept value. A recorded frame still
   * waiting is drawn first, so the frame on screen is the kept one. The
   * record, model and params stay.
   */
  sleep(): Promise<void> {
    return this.#enqueue(() => {
      if (this.#state === "awake") this.#state = "asleep";
      this.#renderer?.release({ keepCpu: this.keepCpuOnSleep });
      this.#cold = true;
    });
  }

  /** Back on screen: open a new device if the old one was lost, then draw the kept record again (no `draw` call). */
  wake(): Promise<void> {
    return this.#enqueue(async () => {
      if (this.#ended()) return;
      if (this.#state === "lost") await this.#reopen();
      // Torn down or failed while the new device was opening, or the new device was lost already (stays lost, retryable).
      if (this.#ended() || this.#renderer === undefined) return;
      this.#state = "awake";
      this.#applySize();
      if (this.#kept !== undefined) await this.#present(this.#under.shown(this.#kept), { why: "wake", frame: this.#keptFrame });
    });
  }

  /**
   * Shown at a new size: draw at `ratio` device pixels per logical pixel from
   * now on. The kept record is drawn again at it (no `draw` call), on the GPU
   * queue, so a frame already drawing finishes at the old size first. Setting
   * a canvas's size clears it, so the size changes only when a frame can be
   * drawn at once: asleep or lost, waking applies it. Of several resizes
   * queued, the last wins.
   */
  resize(ratio: number): Promise<void> {
    this.#wanted = ratio;
    return this.#enqueue(async () => {
      if (this.#state !== "awake" || !this.#applySize()) return;
      if (this.#kept !== undefined) await this.#present(this.#under.shown(this.#kept), { why: "resize", frame: this.#keptFrame });
    });
  }

  /** Give the canvas the wanted backing store; true when it changed (the caller then draws). */
  #applySize(): boolean {
    if (this.#wanted === this.#ratio) return false;
    setDensity(this.#d.canvas, { ...this.#d.size, ratio: this.#wanted });
    this.#ratio = this.#wanted;
    return true;
  }

  /** Device pixels per logical pixel the figure is drawn at, once any resize waiting has applied. */
  get ratio(): number {
    return this.#wanted;
  }

  #ended(): boolean {
    return this.#state === "destroyed" || this.#state === "failed";
  }

  async #reopen(): Promise<void> {
    this.#lease.release();
    const lease = await (this.#d.openLease ?? leaseGpu)();
    if (this.#ended()) {
      lease.release();
      return;
    }
    this.#lease = lease;
    this.#attach();
  }

  /** A frame threw: free the renderer and the lease (idempotent); the canvas keeps its last frame. */
  fail(): Promise<void> {
    if (this.#ended()) return this.#tail;
    this.#state = "failed";
    this.#want = undefined;
    this.#markDrawn();
    return this.#enqueue(() => this.#freeGpu());
  }

  /** Free everything; idempotent. */
  destroy(): Promise<void> {
    if (this.#state === "destroyed") return this.#tail;
    this.#state = "destroyed";
    this.#want = undefined;
    this.#markDrawn();
    return this.#enqueue(() => {
      this.#freeGpu();
      if (OWNERS.get(this.#d.canvas) !== this) return;
      OWNERS.delete(this.#d.canvas);
      this.#context.unconfigure();
    });
  }

  /** Resolves when every GPU step queued so far (frames, sleep, waking) has finished. */
  settled(): Promise<void> {
    return this.#tail;
  }

  #freeGpu(): void {
    this.#renderer?.destroy();
    this.#renderer = undefined;
    this.#lease.release();
  }
}
