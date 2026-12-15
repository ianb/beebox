// The browser runtime's surface for scene figures: each `draw` is recorded
// (draft section 8) and the scene drawn through the GPU renderer into the
// figure's WebGPU canvas. The last record is kept: waking from sleep draws it
// again without calling `draw`, so logs and snapshots neither repeat nor go
// missing. Every GPU step (a frame, sleep's release, waking) runs in one
// queue, so a release never lands inside a frame; frames that arrive while
// one is drawing collapse to the newest.
import { SketchMountError } from "../../scene/errors.js";
import type { DrawSurface } from "../runtime/engine.js";
import { CostWatch, GpuRenderer } from "../../gpu/renderer.js";
import type { Scene } from "../../scene/nodes.js";
import type { FrameRecord } from "../../scene/recorder/frame.js";
import type { GpuHandle } from "../../device/open.js";
import type { GpuLease, LeaseGpu } from "./shared-gpu.js";
import { leaseGpu, noteShaderRan, shaderLoss, shadersOffOnPage } from "./shared-gpu.js";
import { setDensity } from "../density.js";
import type { HtmlPlaced } from "../../scene/html/nodes.js";
import { probe, probedRenderer } from "../perf-probe.js";
import { RecordingSurface, type RecordingDeps } from "./recording-surface.js";

export interface SceneSurfaceDeps extends RecordingDeps {
  readonly lease: GpuLease;
  readonly untimed?: boolean;
  /** Opens a new lease after a lost device (default: the page's shared device). */
  readonly openLease?: LeaseGpu;
  /** Makes the renderer for a device (default: `GpuRenderer`); tests pass a stand-in. */
  readonly makeRenderer?: (gpu: GpuHandle) => SurfaceRenderer;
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

export class SceneSurface extends RecordingSurface implements DrawSurface {
  readonly #d: SceneSurfaceDeps;
  readonly #context: GPUCanvasContext;
  #lease: GpuLease;
  /** Device pixels per logical pixel: the canvas's now, and the one the last `resize` asked for. */
  #ratio: number;
  #wanted: number;
  #renderer: SurfaceRenderer | undefined;
  #state: State = "awake";
  /** Each recorded scene's HTML nodes, handed on when that scene is presented. */
  readonly #htmlFor = new WeakMap<Scene, readonly HtmlPlaced[]>();
  /** The simulation tick the kept record was drawn for. */
  #keptTick = 0;
  #want: { readonly scene: Scene; readonly tick: number; readonly budgeted: boolean } | undefined;
  /** The host emptied the renderer's caches (sleep, a released renderer, a new device): the next frame drawn refills them. */
  #cold = false;
  #frameQueued = false;
  #tail: Promise<void> = Promise.resolve();
  /** Cost warnings: a presented frame's work over budget, once per counter and top drawing. */
  readonly #watch: CostWatch | undefined;
  presents = 0;
  /** The device was lost; the figure shows `message` until it wakes. */
  onLost: (message: string) => void = () => {};
  #markDrawn: () => void = () => {};
  /** Resolves once a frame is on screen, or the surface ends first: a device lost during the initial draw waits for a wake. */
  readonly drawn = new Promise<void>((resolve) => {
    this.#markDrawn = resolve;
  });

  constructor(d: SceneSurfaceDeps) {
    super(d);
    this.#d = d;
    this.#lease = d.lease;
    this.#watch = d.costWarnings === true ? new CostWatch("every presented frame") : undefined;
    this.#ratio = d.ratio;
    this.#wanted = d.ratio;
    const ctx = d.canvas.getContext("webgpu");
    if (ctx === null) throw new SketchMountError({ detail: "the canvas gave no WebGPU context (it may already have another context)" });
    this.#context = ctx;
    OWNERS.set(d.canvas, this);
    this.#attach();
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
   * A web font finished loading: forget measured widths and symbol versions
   * (bodies record again), and free glyph bitmaps and symbol rasters drawn
   * with the fallback font. The runtime then calls `draw` again.
   */
  forgetTextWidths(): void {
    super.forgetTextWidths();
    void this.#enqueue(() => {
      this.#renderer?.release();
      this.#cold = true;
    });
  }

  protected submit(...[rec, tick, budgeted]: [FrameRecord, number, boolean]): void {
    probe?.drew(rec.scene, rec.symbols);
    this.#htmlFor.set(rec.scene, rec.html);
    this.#keptTick = tick;
    this.#show({ scene: rec.scene, tick, budgeted });
  }

  /** Bytes and counts the renderer holds between frames (zero while asleep). */
  get held(): SurfaceRenderer["held"] | undefined {
    return this.#renderer?.held;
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

  #show(want: { scene: Scene; tick: number; budgeted: boolean }): void {
    this.#want = want;
    if (this.#frameQueued) return;
    this.#frameQueued = true;
    void this.#enqueue(async () => {
      this.#frameQueued = false;
      const s = this.#want;
      this.#want = undefined;
      if (s !== undefined && this.#state === "awake") await this.#present(s.scene, { tick: s.tick, budgeted: s.budgeted });
    });
  }

  async #present(scene: Scene, at: { tick: number; budgeted?: boolean; cold?: boolean }): Promise<void> {
    const renderer = this.#renderer;
    if (renderer === undefined) return;
    try {
      // New shader effects compile before the canvas texture is taken: it is valid only until this task yields.
      const prepared = await renderer.prepare(scene);
      if (this.#renderer !== renderer || this.#state !== "awake") return;
      for (const w of this.#watch === undefined ? [] : prepared) this.log([`warning: ${w}`], { tick: at.tick, level: "warn" });
      await renderer.present(scene, { ratio: this.#ratio, target: this.#context.getCurrentTexture() });
      // A loss while presenting drops the renderer: a frame it then finishes is not on screen.
      if (this.#renderer !== renderer) return;
      if (renderer.stats.symbols.length > 0) this.costs?.lowered(renderer.stats.symbols);
      // A wake, a resize or a refill after a release draws into empty caches: not the drawing's cost.
      const cold = this.#cold || at.cold === true;
      this.#cold = false;
      for (const w of this.#watch?.check(renderer.stats.work, { tick: at.tick, ratio: this.#ratio, cold, budgeted: !!at.budgeted, untimed: !!this.#d.untimed }) ?? []) this.log([`warning: ${w}`], { tick: at.tick, level: "warn" });
    } catch (error) {
      // A lost device fails its frames; the loss is reported once, by `onLost`.
      if (this.#state === "awake" && this.#renderer === renderer) this.#d.onError(error);
      return;
    }
    this.presents++;
    this.#d.onHtml?.(this.#htmlFor.get(scene) ?? []);
    this.#markDrawn();
  }

  /**
   * Off screen: free every GPU texture and kept value. A recorded frame still
   * waiting is drawn first, so the frame on screen is the kept one. The
   * record, model and params stay.
   */
  sleep(): Promise<void> {
    return this.#enqueue(() => {
      if (this.#state === "awake") this.#state = "asleep";
      this.#renderer?.release();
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
      if (this.kept !== undefined) await this.#present(this.kept.scene, { cold: true, tick: this.#keptTick });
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
      if (this.kept !== undefined) await this.#present(this.kept.scene, { cold: true, tick: this.#keptTick });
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
