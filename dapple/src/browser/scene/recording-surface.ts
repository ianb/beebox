// Browser recording shared by live SVG and WebGPU. Hit-test redraws only
// record. A displayed draw also updates the watch, logs, costs and cursor.
import type { ParamsDecl, ParamValues } from "../../core/tea.js";
import type { TextBox, TextOptions, TextRun } from "../../core/paint.js";
import type { TextMeasure, TextMeasurer } from "../../core/text/measure.js";
import type { ColorParser } from "../../scene/colors.js";
import type { Scene } from "../../scene/nodes.js";
import { SceneRecorder } from "../../scene/recorder/view.js";
import type { FrameRecord } from "../../scene/recorder/frame.js";
import type { NoteSink } from "../../scene/recorder/notes/record.js";
import { SymbolCosts, type SymbolCost } from "../../scene/symbol-costs.js";
import type { DecodedImages } from "../../scene/images/preload.js";
import type { HtmlPlaced } from "../../scene/html/nodes.js";
import { PAGE_LIMITS, SameDrawingWatch } from "../../scene/same-drawing/watch.js";
import type { Drawn, SurfaceLog } from "../runtime/engine.js";
import type { PlaygroundModule } from "../sketch-types.js";
import { timed } from "../perf-probe.js";

export interface RecordingDeps {
  readonly canvas: HTMLCanvasElement;
  readonly size: { width: number; height: number };
  readonly ratio: number;
  readonly seed: number;
  readonly decl: ParamsDecl;
  readonly draw: PlaygroundModule["draw"];
  readonly text: TextMeasurer;
  readonly colors: ColorParser;
  readonly images?: DecodedImages;
  readonly collectSymbolCosts?: boolean;
  /** Development pages watch for repeated drawings. */
  readonly costWarnings?: boolean;
  readonly onHtml?: (html: readonly HtmlPlaced[]) => void;
  readonly onError: (error: unknown) => void;
}

export abstract class RecordingSurface {
  readonly #d: RecordingDeps;
  protected readonly recorder: SceneRecorder;
  protected readonly costs: SymbolCosts | undefined;
  protected log: SurfaceLog = () => {};
  readonly textMeasure: TextMeasure;
  readonly #same: SameDrawingWatch | undefined;
  #tickNow: () => number = () => 0;
  #params: ParamValues<ParamsDecl> = {};
  #kept: FrameRecord | undefined;
  records = 0;

  protected constructor(d: RecordingDeps) {
    this.#d = d;
    if (d.collectSymbolCosts === true) this.costs = new SymbolCosts();
    this.#same = d.costWarnings === true ? new SameDrawingWatch(PAGE_LIMITS) : undefined;
    // `d.warn` reaches the console as it is called, once per key (the engine), whichever redraw (hit test, paused) made it.
    const onNote: NoteSink = (note) => note.sketch !== undefined && this.log([`warning: ${note.message}`], { level: "warn", once: note.sketch.key });
    this.recorder = new SceneRecorder(d.size, { onNote, text: d.text, colors: d.colors, seed: d.seed, params: { decl: d.decl, values: () => this.#params }, ...(d.images === undefined ? {} : { images: d.images }) });
    this.textMeasure = {
      width: (content, options) => d.text.width(content, options),
      bounds: (...[content, box, options]: [string | readonly TextRun[], TextBox, TextOptions?]) => d.text.place(content, { box, options: options ?? {}, where: { transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, pixelRatio: 1, canvas: d.size } }).bounds,
    };
  }

  /** A restart took a new seed. */
  reseed(seed: number): void {
    this.recorder.seed = seed;
  }

  /** The runtime's log sink and its tick now; set once the runtime exists. */
  bind(...[log, tick]: [SurfaceLog, (() => number)?]): this {
    this.log = log;
    if (tick !== undefined) this.#tickNow = tick;
    return this;
  }

  forgetTextWidths(): void {
    this.#d.text.clear();
    this.recorder.forgetSymbols();
  }

  protected abstract submit(...args: [rec: FrameRecord, tick: number, budgeted: boolean]): void;

  draw(...[model, params, sounded, budgeted = true]: [unknown, ParamValues<ParamsDecl>, boolean?, boolean?]): Drawn {
    const rec = timed("draw.record", () => this.#record(model, params));
    const tick = this.#tickNow();
    this.records++;
    this.costs?.recorded(rec.symbols);
    for (const line of rec.logs) this.log([line]);
    for (const w of rec.warnings) this.log([`warning: ${w}`], { tick, level: "warn" });
    if (rec.cursor !== undefined && this.#d.canvas.style.cursor !== rec.cursor) this.#d.canvas.style.cursor = rec.cursor;
    this.#kept = rec;
    if (budgeted) for (const w of timed("draw.same", () => this.#same?.drew({ tick, scene: rec.scene, controls: [...rec.controls, ...rec.html], model, params, sounded: sounded === true })) ?? []) this.log([`warning: ${w}`], { tick, level: "warn" });
    this.submit(rec, tick, budgeted);
    return { placements: new Map(rec.controls.map((c) => [c.name, c.box])), scene: rec.scene };
  }

  recordScene(model: unknown, params: ParamValues<ParamsDecl>): Scene {
    return this.#record(model, params).scene;
  }

  #record(model: unknown, params: ParamValues<ParamsDecl>): FrameRecord {
    this.#params = params;
    return this.recorder.record((d): unknown => timed("draw.view", () => Reflect.apply(this.#d.draw, undefined, [d, model, params])));
  }

  /** The last recorded frame (kept for waking). */
  get kept(): FrameRecord | undefined {
    return this.#kept;
  }

  /** What new symbol versions cost, by key, since the last call (symbol-costs.ts): a dev readout of which symbols make frames slow. */
  symbolCosts(): SymbolCost[] {
    return this.costs?.take() ?? [];
  }
}
