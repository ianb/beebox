// The scene surface of a headless run: each `draw` is recorded as a scene
// (testing mode: symbols audited, colors parsed at the call, unknown fonts
// warned, characters with no glyph warned), and a snapshot is rendered
// by the GPU renderer on Dawn, measuring each brushed mark for the faint-mark
// warning and the tick's brushed marks for the dotting warning. One
// GPU device per process, opened on first use and kept. The runner loads this
// module on its first run, so importing `./headless` does not load Dawn.
import type { TextMeasurer } from "../../core/text/measure.js";
import type { Vec2 } from "../../core/paint.js";
import { pointMark } from "./point-mark.js";
import type { ParamsDecl, ParamValues } from "../../core/tea.js";
import type { SketchHost } from "../../core/types.js";
import { openGpu, openTextMeasurer } from "../../device/open.js";
import type { GpuHandle } from "../../device/open.js";
import { CostWatch, GpuRenderer, ITERATION_LIMIT } from "../../gpu/renderer.js";
import type { Scene, SceneNode } from "../../scene/nodes.js";
import { sceneOutline } from "../../scene/outline/describe.js";
import { SceneRecorder } from "../../scene/recorder/view.js";
import type { NoteSink } from "../../scene/recorder/notes/record.js";
import { GpuRenderError } from "../../scene/errors.js";
import type { Capture, TickSurface } from "../tick-surface.js";
import type { UtilText } from "../tea-util.js";
import { outlinesOf } from "./outlines.js";
import { LABEL_HEIGHT, hitOverlay } from "./hit-overlay.js";
import { hitGrid } from "../../scene/hit/walk.js";
import { faintState, faintWarnings, markBox, markCenter } from "./faint.js";
import { countDots, dottingWarning } from "./dotting.js";
import type { Outline } from "./outlines.js";
import { SymbolCosts, costLine } from "../../scene/symbol-costs.js";
import type { DecodedImages } from "../../scene/images/preload.js";
import { GpuSummary, workLine } from "./gpu-summary.js";
import { RUN_LIMITS, SameDrawingWatch } from "../../scene/same-drawing/watch.js";
import type { HtmlPlaced } from "../../scene/html/nodes.js";
import type { Markdown } from "../../scene/html/markdown.js";
import { HtmlBoxes } from "./html-boxes.js";
import { lowerScene } from "../../svg/lower.js";
import { detailReport } from "./detail.js";
import { serializeSvg } from "../../svg/serialize.js";
import { encodePng } from "../recorder/capture.js";

/** What one `draw` recorded. */
type FrameRecord = ReturnType<SceneRecorder["record"]>;
type DebugBox = FrameRecord["debugBoxes"][number];

let processGpu: Promise<GpuHandle | undefined> | undefined;
let processText: Promise<{ text: TextMeasurer; fontKnown: (family: string) => boolean }> | undefined;

/** The process's one GPU device (timestamps asked for, for `--timing`), or undefined when Dawn finds no adapter. */
export function sharedGpu(): Promise<GpuHandle | undefined> {
  if (processGpu === undefined) {
    const opening = openGpu({ timestamps: true });
    processGpu = opening;
    // A device lost (a driver reset, memory exhausted) is not reused: the next run opens a fresh one.
    void opening.then((gpu) => gpu?.device.lost.then(() => {
      if (processGpu === opening) processGpu = undefined;
    }));
  }
  return processGpu;
}

/** The text measurer the recorder lays text out with, and whether napi-rs canvas has a font family. */
function sharedText(): Promise<{ text: TextMeasurer; fontKnown: (family: string) => boolean }> {
  processText ??= (async () => {
    const { GlobalFonts } = await import("@napi-rs/canvas");
    return { text: await openTextMeasurer(), fontKnown: (family: string) => GlobalFonts.has(family) };
  })();
  return processText;
}

export interface SceneSurfaceOptions {
  readonly width: number;
  readonly height: number;
  readonly host: SketchHost;
  readonly seed: number;
  readonly decl: ParamsDecl;
  readonly getParams: () => ParamValues<ParamsDecl>;
  /** The figure's decoded images, which `d.image` draws; the runner fills the map before `init`. */
  readonly images: DecodedImages;
  /** The names the figure's `images` export declares: what a popup's Markdown may show. */
  readonly imageNames: readonly string[];
  /** Device pixels per canvas pixel. */
  readonly ratio: number;
  /** Write each snapshot's scene outline (true), only the first snapshot's ("first"), or none. */
  readonly scene: boolean | "first";
  /** Report where each snapshot's drawing is spent (`--detail`, detail.ts). */
  readonly detail?: boolean;
  /** With `scene`, end each node's line with the figure line that made it (default: yes). */
  readonly sceneLines?: boolean;
  /** Outline debug boxes, controls, clips and placed symbols over each snapshot. */
  readonly outline: boolean;
  /** Also write each snapshot as SVG, from the same scene (`--svg`). */
  readonly svg?: boolean;
  readonly svgMetadata?: { title?: string; description?: string } | undefined;
  /** Ring this point over each snapshot. */
  readonly mark?: Vec2 | undefined;
  /** Draw what a click at each integer point would hit (hit-overlay.ts) over each snapshot, with its line. */
  readonly hits: boolean;
  /** Per snapshot, the renderer's counts and (when the device grants timestamps) pass times. */
  readonly untimed?: boolean;
  readonly timing: boolean;
  /** Every symbol through kept tiles, never from meshes (`--tiles`). */
  readonly tiles: boolean;
  /** Tests: open the device another way. Default: the process's one device. */
  readonly openGpu?: () => Promise<GpuHandle | undefined>;
}

/** The scene surface, or undefined when there is no GPU adapter. */
export async function openSceneSurface(o: SceneSurfaceOptions): Promise<SceneSurface | undefined> {
  const gpu = await (o.openGpu ?? sharedGpu)();
  if (gpu === undefined) return undefined;
  return new SceneSurface(o, { gpu, ...(await sharedText()) });
}

const OUTLINE_COLORS = { symbol: "#ff00aa", clip: "#00c8ff", box: "#ffd000" } as const;

/** Premultiplied RGBA, as the renderer reads back, to the unpremultiplied bytes `ImageData` (and the PNG) hold. */
function unpremultiply(src: Uint8Array): Uint8ClampedArray {
  const out = new Uint8ClampedArray(src.length);
  for (let i = 0; i + 3 < src.length; i += 4) {
    const a = src[i + 3] ?? 0;
    out[i + 3] = a;
    if (a === 0) continue;
    for (let k = 0; k < 3; k++) out[i + k] = Math.round(((src[i + k] ?? 0) * 255) / a);
  }
  return out;
}

function round(ms: number): string {
  return ms.toFixed(2);
}

export class SceneSurface implements TickSurface {
  readonly #o: SceneSurfaceOptions;
  readonly #gpu: GpuHandle;
  readonly #recorder: SceneRecorder;
  readonly #overlay: SceneRecorder;
  readonly #html: HtmlBoxes;
  readonly #renderer: GpuRenderer;
  readonly #text: TextMeasurer;
  readonly #faint = faintState();
  readonly #costs: SymbolCosts | undefined;
  readonly #watch: CostWatch;
  readonly #same = new SameDrawingWatch(RUN_LIMITS, { summary: true });
  /** The tick rendered last, to tell a tick that follows unrendered ones. */
  #lastRendered = -1;
  readonly #summary = new GpuSummary();
  #last: FrameRecord | undefined;
  #captures = 0;
  /** The run warned about dotting already (dotting.ts): it warns once. */
  #dotted = false;
  /** Groups and shapes already warned for a shader loop that hit the limit. */
  readonly #limited = new Set<string>();
  readonly text: UtilText;
  readonly adapter: string;

  constructor(o: SceneSurfaceOptions, a: { gpu: GpuHandle; text: TextMeasurer; fontKnown: (family: string) => boolean }) {
    this.#o = o;
    if (o.timing) this.#costs = new SymbolCosts();
    this.#gpu = a.gpu;
    this.#watch = new CostWatch(o.timing ? "every tick (--timing)" : "snapshots only; run with --timing to inspect every tick");
    this.adapter = a.gpu.description;
    const size = { width: o.width, height: o.height };
    // Headless rendering is testing mode: reused symbols are sampled for comparison.
    // Logs, warnings and hints reach the transcript as they happen, in call order with console output, and before a failing `draw` ends the run.
    const onNote: NoteSink = (note) => {
      if (note.sketch === undefined) o.host.recordLog({ level: note.kind, message: note.message });
      else o.host.recordSketchWarning({ ...note.sketch, message: note.message });
    };
    this.#renderer = new GpuRenderer(a.gpu, { timing: o.timing, peaks: true, meshes: !o.tiles });
    this.#recorder = new SceneRecorder(size, { text: a.text, audit: true, seed: o.seed, params: { decl: o.decl, values: o.getParams }, colors: a.gpu.colors, fontKnown: a.fontKnown, glyphMissing: this.#renderer.glyphMissing, onNote, images: o.images });
    this.#overlay = new SceneRecorder(size, { text: a.text });
    this.#html = new HtmlBoxes({ images: new Set(o.imageNames), width: o.width, height: o.height });
    this.#text = a.text;
    const where = { transform: { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }, pixelRatio: 1, canvas: size };
    // As `draw` measures text with no transform inside the canvas.
    this.text = {
      width: (content, options) => a.text.width(content, options),
      bounds: (...[content, box, options]) => a.text.place(content, { box, options: options ?? {}, where }).bounds,
    };
  }

  draw(paint: (d: unknown) => unknown): void {
    this.#last = undefined;
    const rec = this.#recorder.record((d) => paint(d));
    this.#last = rec;
    this.#costs?.recorded(rec.symbols);
    for (const label of rec.snapshots) this.#o.host.requestSnapshot(label);
    for (const message of this.#html.problems(rec.html)) this.#o.host.recordLog({ level: "warn", message: `${message} (docs/html-layer.md#markdown)` });
  }

  htmlNodes(): readonly HtmlPlaced[] {
    return this.#last?.html ?? [];
  }

  readMarkdown(source: string): Markdown {
    return this.#html.read(source);
  }

  sameDrawing(drawn: { tick: number; model: unknown; params: unknown; sounded: boolean }): readonly string[] {
    const rec = this.#last;
    return rec === undefined ? [] : this.#same.drew({ ...drawn, scene: rec.scene, controls: [...rec.standIns, ...rec.html] });
  }

  hitScene(): Scene | undefined {
    return this.#last?.scene;
  }

  async prepare(): Promise<void> {
    const rec = this.#last;
    if (rec === undefined) return;
    for (const message of await this.#renderer.prepare(rec.scene)) this.#o.host.recordLog({ level: "warn", message });
  }

  async capture(tick: number, budgeted?: boolean): Promise<Capture> {
    const rec = this.#last;
    if (rec === undefined) throw new GpuRenderError({ detail: "capture before the first draw" });
    // Control stand-ins, then the outline overlay, then the hit overlay, draw above the scene.
    const overlay = this.#o.outline ? this.#outlines(rec.debugBoxes, outlinesOf(rec.scene.children)) : [];
    const hits = this.#o.hits ? this.#hits(rec.scene, tick) : undefined;
    let html: { nodes: readonly SceneNode[]; lines: readonly string[] } = { nodes: [], lines: [] };
    if (rec.html.length > 0) {
      let lines: string[] = [];
      const nodes = this.#overlay.record((d) => {
        const drawn = this.#html.draw(d, rec.html);
        lines = drawn.lines;
        return drawn.drawing;
      }).scene.children;
      html = { nodes, lines };
    }
    const drawn: Scene = { ...rec.scene, children: [...rec.scene.children, ...rec.standIns, ...html.nodes, ...overlay, ...(hits?.nodes ?? []), ...this.#overlay.record((d) => pointMark(d, this.#o)).scene.children] };
    const px = await this.#renderer.render(drawn, this.#o.ratio);
    const svg = this.#o.svg === true ? this.#svg(drawn, rec.sites) : undefined;
    this.#captures++;
    this.#warnFaint();
    this.#warnDotting(rec.scene);
    this.#warnLimits();
    const warnings = this.#rendered(tick, budgeted);
    const first = this.#captures === 1;
    // The HTML nodes' text and links, then the scene outline (`--scene`), as one preformatted block.
    const outline = this.#o.scene === true || (this.#o.scene === "first" && first) ? sceneOutline(rec.scene, { colors: this.#gpu.colors, ...(this.#o.sceneLines === false ? {} : { sites: rec.sites }) }) : undefined;
    const detail = this.#o.detail === true ? detailReport(rec.scene, { sites: rec.sites, ratio: this.#o.ratio }) : undefined;
    const parts = [...html.lines, ...(outline === undefined ? [] : [outline]), ...(detail === undefined ? [] : [detail])];
    const block = parts.length === 0 ? undefined : parts.join("\n");
    const lines = [...(hits === undefined ? [] : [hits.line]), ...(this.#o.timing ? this.#timingLines() : [])];
    return { pixels: { width: px.width, height: px.height, data: unpremultiply(px.data) }, lines, block, warnings, ...(svg === undefined ? {} : { svg }) };
  }

  /** `--svg`: the scene the tick drew, as SVG (src/svg/). */
  #svg(...[scene, sites]: [scene: Scene, sites: FrameRecord["sites"]]): NonNullable<Capture["svg"]> {
    const r = lowerScene(scene, { metadata: this.#o.svgMetadata, colors: this.#gpu.colors, ratio: this.#o.ratio, site: (n) => sites?.get(n)?.line, png: (v) => `data:image/png;base64,${encodePng({ width: v.width, height: v.height, data: new Uint8ClampedArray(v.data.buffer, v.data.byteOffset, v.data.byteLength) }).toString("base64")}` });
    return { text: serializeSvg(r.root), elements: r.elements, unsupported: r.unsupported };
  }

  async measure(tick: number, budgeted?: boolean): Promise<readonly string[]> {
    const rec = this.#last;
    if (rec === undefined) throw new GpuRenderError({ detail: "measure before the first draw" });
    await this.#renderer.measure({ ...rec.scene, children: [...rec.scene.children, ...rec.standIns] }, this.#o.ratio);
    this.#warnLimits();
    this.#costs?.lowered(this.#renderer.stats.symbols);
    return this.#rendered(tick, budgeted);
  }

  /** After a tick is rendered: its times for the summary, and its cost warnings. */
  #rendered(tick: number, budgeted?: boolean): string[] {
    if (this.#o.timing) this.#summary.add(tick, this.#renderer.stats, this.#renderer.gpuTimes);
    // A tick after ticks that were not rendered (sparse captures) prepares strokes and draws tiles for all of them:
    // that is not one tick's cost, so those counters are not judged on it.
    const cold = this.#lastRendered !== tick - 1;
    this.#lastRendered = tick;
    return this.#watch.check(this.#renderer.stats.work, { tick, ratio: this.#o.ratio, cold, budgeted: budgeted !== false, untimed: !!this.#o.untimed });
  }

  finish(): void {
    for (const message of this.#recorder.offCanvasWarnings()) this.#o.host.recordLog({ level: "warn", message });
    if (this.#o.timing) for (const message of this.#summary.lines(this.#o.untimed)) this.#o.host.recordLog({ level: "log", message });
    for (const message of this.#same.summary()) this.#o.host.recordLog({ level: "log", message });
  }

  close(): void {
    this.#last = undefined;
    this.#recorder.forgetSymbols();
    this.#overlay.forgetSymbols();
    this.#renderer.destroy();
  }

  /** Whether a mark with box `b` and measured peak `alpha` drew nothing on the canvas because it lies off it. */
  #offCanvas(b: readonly [number, number, number, number] | undefined, alpha: number): boolean {
    if (b === undefined) return false;
    const { width: w, height: h } = this.#o;
    if (b[2] < 0 || b[3] < 0 || b[0] > w || b[1] > h) return true;
    return alpha === 0 && (b[0] < 0 || b[1] < 0 || b[2] > w || b[3] > h);
  }

  /**
   * Brushed marks the tick drew too faint to see (faint.ts); marks the recorder does not watch (erased, in mask
   * artwork, `faint: true`) are skipped, and so are top-level marks that drew no pixel on the canvas: those wholly
   * off it, and those crossing its edge that measure 0 (the off-canvas warning covers marks that never show).
   */
  #warnFaint(): void {
    const marks = this.#renderer.peaks.flatMap((p) => {
      const site = this.#recorder.markSite(p.node);
      if (site === undefined) return [];
      if (site.symbol === undefined && this.#offCanvas(markBox(p.node.geom, site.matrix), p.alpha)) return [];
      return [{ call: p.node.call, alpha: p.alpha, clipped: p.clipped, bristle: p.node.style.brush?.brush.kind === "bristle", symbol: site.symbol, get line() { return site.line.line; }, get center() { return markCenter(p.node.geom, site.matrix); } }];
    });
    for (const message of faintWarnings(marks, this.#faint)) this.#o.host.recordLog({ level: "warn", message });
  }

  /** A snapshot whose brushed marks read as dots (dotting.ts), once per run. */
  #warnDotting(scene: Scene): void {
    if (this.#dotted) return;
    const message = dottingWarning(countDots(scene, { width: this.#o.width, height: this.#o.height }));
    if (message === undefined) return;
    this.#dotted = true;
    this.#o.host.recordLog({ level: "warn", message });
  }

  /** Shader loops that hit `ITERATION_LIMIT` this tick, once per group or shape. */
  #warnLimits(): void {
    for (const site of this.#renderer.shaderLimits) {
      if (this.#limited.has(site.key)) continue;
      this.#limited.add(site.key);
      this.#o.host.recordLog({ level: "warn", message: `the shader in ${site.label} ran its loops past ${ITERATION_LIMIT} iterations at some pixels, so they stopped early and those pixels are wrong: bound the loops (each loop iteration counts, all loops in a pixel together) (docs/effect-shader.md#pixels-inputs-and-limits)` });
    }
  }

  /** `--outline`: each box, clip and placement as a stroke with a see-through label, as today's painter draws them. */
  #outlines(boxes: readonly DebugBox[], cuts: readonly Outline[]): readonly SceneNode[] {
    const all = [...cuts, ...boxes.map((b) => ({ kind: "box" as const, label: b.label, points: b.corners }))];
    return this.#overlay.record((d) =>
      all.map(({ kind, label, points }) => {
        const first = points[0];
        if (first === undefined) return null;
        return [
          d.polygon(points, { stroke: OUTLINE_COLORS[kind], strokeWidth: 1.5 }),
          d.rect(first[0], first[1] - 12, label.length * 5.6 + 6, 12, { fill: "rgba(0,0,0,0.35)" }),
          d.text(label, { x: first[0] + 3, y: first[1] - 11 }, { fontSize: 10, fill: "#ffffff" }),
        ];
      }),
    ).scene.children;
  }

  /** `--hits`: the hit map of the scene clicks in the next tick are tested against (`hitScene`), drawn as images and labels, and its line. */
  #hits(scene: Scene, tick: number): { nodes: readonly SceneNode[]; line: string } {
    const t0 = performance.now();
    const size = { width: this.#o.width, height: this.#o.height };
    const map = { ...hitGrid(scene, size), width: Math.max(0, Math.ceil(size.width)), height: Math.max(0, Math.ceil(size.height)) };
    const { chunks, labels, line } = hitOverlay(map, { ms: performance.now() - t0, measure: (text) => this.#text.width(text, { fontSize: 10 }) + 6 });
    // Each tick's image is a new version: the tick is in its deps.
    const nodes = this.#overlay.record((d) => [
      ...chunks.map((c) => d.use(d.pixels({ key: `hits ${c.x},${c.y}`, width: c.width, height: c.height, deps: [tick] }, (im) => im.data.set(c.data)), c.x, c.y)),
      ...labels.map((l) => [
        d.rect(l.x, l.y, l.width, LABEL_HEIGHT, { fill: "rgba(0,0,0,0.6)", stroke: l.color, strokeWidth: 1 }),
        d.text(l.text, { x: l.x + 3, y: l.y + 1 }, { fontSize: 10, fill: "#ffffff" }),
      ]),
    ]).scene.children;
    return { nodes, line };
  }

  /** `--timing`: the renderer's counts for this tick, and GPU pass times when the device grants timestamps. */
  #timingLines(): string[] {
    const s = this.#renderer.stats;
    const held = this.#renderer.held;
    this.#costs?.lowered(s.symbols);
    const symbols = costLine(this.#costs?.take() ?? []);
    const lines = [
      `render: passes ${s.passes}, effect passes ${s.effectPasses}, copies ${s.copies}, draws ${s.draws}; brushed strokes ${s.strokes} (expanded ${s.expanded}, cache hits ${s.cacheHits}); kept rasters ${held.tiles} (${held.tileBytes} bytes); cpu lower ${round(s.cpu.lower)} ms (brush ${round(s.cpu.brush)} ms), encode ${round(s.cpu.encode)} ms`,
    ];
    const times = this.#renderer.gpuTimes;
    if (times !== undefined) {
      const kinds = Object.entries(times.kinds).map(([kind, t]) => `${kind} ${round(t.ms)} ms (${t.passes})`);
      lines.push(`gpu: ${round(times.spanMs)} ms; ${kinds.join(", ")}${times.untimed > 0 ? `; ${times.untimed} passes untimed` : ""}`);
    }
    lines.push(workLine(s));
    if (symbols !== undefined) lines.push(`new symbols since the last snapshot (record, and tiles lowered for this tick): ${symbols}`);
    return lines;
  }
}
