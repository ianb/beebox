// The recorder: a draft 2.11 `DrawTools` whose drawing calls return nodes, and
// whose containers take their children as values; `draw` returns the frame's
// drawing. Arguments are captured by value at the call, and a container copies its
// children into a list it owns. Each node is stamped with its frame; a node
// from an earlier frame is refused. Checks that need a node's ancestors (its
// transform, paper, lit groups) run in the resolve walk (resolve.ts) once
// `draw` returns, or once a symbol body records. Symbol versions live across
// frames; in testing mode (`audit`) each asked-for version is recorded again
// and compared, and a difference warns. Warnings name the figure's line (each
// node keeps its call's stack in testing mode) and are given once per run each;
// testing mode also warns of a node made and never returned.
import { calloutsFor } from "./callouts.js";
import { placeLabels } from "../../core/callouts/layout.js";
import { curveCommands } from "../../core/contours.js";
import { SketchUsageError } from "../../core/errors.js";
import { formatArgs } from "../../core/format.js";
import { MADE_IN } from "../../core/paint.js";
import type { Bounds, ClipOptions, ClipShape, ImageBox, Drawing, DrawingNode, FlowOptions, Paint, PathCommand, TextBounds, TextBox, TextOptions, TextRun, Vec2 } from "../../core/paint.js";
import type { TextMeasurer } from "../../core/text/measure.js";
import { checkContent } from "../../core/text/measure.js";
import type { ButtonItem, ButtonsAnchor, ControlBox, CursorKind, PopupOptions, Vec2Like } from "../../core/tea.js";
import type { GroupOptions, Light, Paper, DrawingSymbol, DrawingSymbolOptions, UseOptions, Style, DrawTools } from "../../core/tea.js";
import { RemovedCallError, STATEMENT_DRAW, UnsupportedCallError } from "../errors.js";
import { IDENTITY, matrixOf } from "../mat.js";
import type { ColorParser } from "../colors.js";
import { fitImage } from "./fit-image.js";
import { checkColors, checkNumbers, checkPoints } from "./checks.js";
import type { Geom, PaperSettings, SymbolVersion, PixelsVersion, SceneNode, ShapeNode, TextNode } from "../nodes.js";
import type { CallSite } from "../call-site.js";
import { DEFAULT_PAPER } from "../nodes.js";
import { resolvePaper } from "./brush-style.js";
import { SymbolTable, placedVersion, sizeToRead } from "./symbols.js";
import { type SymbolScope, regionLayers, recordImage, recordSymbol, recordPixels } from "./symbol-calls.js";
import type { DecodedImages } from "../images/preload.js";
import { RecorderNotes, type NoteSink } from "./notes/record.js";
import { captureGeom, clipGeoms, copyPaint, resolveGroup, resolveUse, resolveStyle, roundRectCommands, withRule } from "./style.js";
import { HtmlCollector, buttonsSpec, escapeMarkdown, popupSpec, type HtmlMade } from "./html.js";
import { debugBoxesOf } from "./debug.js";
import { recordText } from "./text.js";
import type { GlyphMissing } from "./text-checks.js";
import { Audit, regionCheck, type RegionAudit, type MarkSite } from "./audit.js";
import { PureHelpers } from "./helpers.js";
import { holdsNonReceiving, resolveLight } from "./light.js";
import { Resolver, type ResolveContext, type TextFacts } from "./resolve.js";
import { valueNoise } from "./noise.js";
import { controlBoxes, drawStandIns, placeControl, type ControlParams } from "./controls.js";
import type { FrameOutputs, FrameRecord } from "./frame.js";
import { Children } from "./children.js";
import { layoutBox } from "../layout-box.js";
import { flowChildren } from "./flow.js";
import { checkHitPad, checkKeys, checkName } from "./options.js";

/** Deep equality of recorded nodes, symbol versions by identity: what the same-drawing watch compares frames with. */
export { sameData } from "./symbols.js";

export class SceneRecorder extends PureHelpers implements DrawTools {
  readonly auditRegion?: RegionAudit;
  readonly regionLayer = regionLayers(() => this.#scope("regions"));
  readonly #canvas: { width: number; height: number };
  readonly #text: TextMeasurer | undefined;
  /** Testing mode's checks (audit.ts); undefined when not testing. */
  readonly #audit: Audit | undefined;
  readonly #seed: number;
  readonly #params: ControlParams | undefined;
  readonly #table = new SymbolTable();
  readonly #colors: ColorParser | undefined;
  /** The figure's decoded images, for `image`; read at each call, so a runtime may fill the map before the first `draw`. */
  readonly #images: DecodedImages;
  readonly #notes: RecorderNotes;
  readonly #resolver: Resolver;
  /** Each text node's facts for the walk: kept for `keepInside`, and in testing mode for its checks. */
  readonly #texts = new WeakMap<TextNode, TextFacts>();
  /** The paper of each `d.paper` container: an identity `at` node the walk replaces with its children. */
  readonly #papers = new WeakMap<SceneNode, PaperSettings>();
  /** HTML nodes (`popup`, `buttons`): their specs, and the frame's gathered list (html.ts). */
  readonly #html = new HtmlCollector();
  readonly #children: Children;
  /** Testing mode: the stack of the call that made each node, for the walk's warnings; one map for the recorder's life (`#frameSites`: a cached symbol's nodes keep their sites), none in a re-record. */
  #sites: WeakMap<SceneNode, CallSite> | undefined;
  #frameSites: WeakMap<SceneNode, CallSite> | undefined;
  /** Testing mode: the nodes made this frame and not yet put in a container, a symbol body or the root, with their call. */
  #made: Map<SceneNode, string> | undefined;
  /** How many testing-mode re-records of kept symbols are running: their nodes are not counted as made, but may still take nodes that were. */
  #again = 0;
  #size: { width: number; height: number } | undefined;
  /** The symbol whose body is recording, for messages; undefined at the top level. */
  #symbol: string | undefined;
  /** The frame's outputs that are not drawing (section 8). */
  #out: FrameOutputs = { logs: [], snapshots: [], cursor: undefined, controls: [], symbols: [] };

  /**
   * `seed` is the run's seed, which `noise` uses (draft 2.3 section 15); default 0. `params` resolve `control` calls.
   * With `colors`, colors are parsed at the call (an unparsable one is an error there); with `fontKnown`, text in a
   * font family the runtime does not have warns; with `glyphMissing`, a character the font has no glyph for warns. With `onNote`, each log, warning and hint is also given to it as it
   * happens, including in a `draw` that then throws. `images` are what `image` draws (preloaded, scene/images/preload.ts).
   */
  constructor(size: { width: number; height: number }, options?: { text?: TextMeasurer; audit?: boolean; seed?: number; params?: ControlParams; colors?: ColorParser; fontKnown?: (family: string) => boolean; glyphMissing?: GlyphMissing; onNote?: NoteSink; images?: DecodedImages }) {
    super();
    this.#notes = new RecorderNotes(options?.onNote);
    this.#canvas = size;
    this.#size = size;
    this.#text = options?.text;
    this.#audit = options?.audit === true ? new Audit(size, { glyphMissing: options.glyphMissing, fontKnown: options.fontKnown, warn: (once, a) => this.#notes.warnAt(once, { ...a, message: `${a.message} (docs/draw-text.md#measuring-and-overlap)` }) }) : undefined;
    this.#seed = options?.seed ?? 0;
    this.#params = options?.params;
    this.#colors = options?.colors;
    this.#images = options?.images ?? new Map();
    this.#children = new Children({ frame: () => this.#notes.frame, taken: (node) => this.#made?.delete(node) });
    if (this.#audit) this.auditRegion = regionCheck(this.#children, this.#notes);
    this.#resolver = new Resolver({ notes: this.#notes, audit: this.#audit, text: this.#text, texts: this.#texts, papers: this.#papers, sites: () => this.#sites, html: this.#html });
  }

  /** The logical size, or the symbol's inside a sized symbol's body (section 5); a self-sizing symbol's body has none, and `sizeToRead` refuses it. */
  get width(): number {
    return sizeToRead(this.#size, { call: "d.width", symbol: this.#symbol }).width;
  }
  get height(): number {
    return sizeToRead(this.#size, { call: "d.height", symbol: this.#symbol }).height;
  }

  /** After a run (testing mode): drawings off the canvas, or unboxed text crossing its edge, on every frame. */
  readonly offCanvasWarnings = (): string[] => this.#audit?.offCanvas.warnings() ?? [];

  /** Testing mode: where the figure drew brushed mark `node`, when the faint-mark check judges it (audit.ts). */
  readonly markSite = (node: ShapeNode): MarkSite | undefined => this.#audit?.markSite(node);

  /** Forget every symbol version, so each body records again (a web font finished loading, draft section 20); or keep findable those a renderer holds (`SymbolTable.holdWhile`). */
  readonly forgetSymbols = (): void => this.#table.clear();
  readonly holdSymbols = (held: (v: SymbolVersion | PixelsVersion) => boolean): void => this.#table.holdWhile(held);

  /** Run `draw`, resolve the drawing it returns, and return the frame. A `draw` that returns `undefined` is the retired statement form. */
  record(draw: (d: DrawTools<{ seed: true }>) => unknown): FrameRecord {
    const out: FrameOutputs = { logs: [], snapshots: [], cursor: undefined, controls: [], symbols: [] };
    ({ size: this.#size, symbol: this.#symbol, out: this.#out } = { size: this.#canvas, symbol: undefined, out });
    this.#sites = this.#frameSites = this.#audit === undefined ? undefined : (this.#frameSites ?? new WeakMap());
    this.#made = this.#audit === undefined ? undefined : new Map();
    this.#again = 0;
    this.#table.beginFrame();
    this.#html.begin();
    this.#notes.begin();
    this.#audit?.begin();
    let root: readonly SceneNode[];
    let standIns: readonly SceneNode[];
    let notes: { warnings: string[]; hints: string[] };
    const top: ResolveContext = { matrix: IDENTITY, size: this.#canvas, symbol: undefined, lit: 0, inMask: false, paper: DEFAULT_PAPER };
    try {
      const drawn = draw(this);
      // MIGRATION-HINT
      if (drawn === undefined) throw new RemovedCallError(STATEMENT_DRAW);
      const list = this.#children.list("draw", drawn);
      root = this.#resolver.resolve(list, top);
      this.#notes.warnUnreturned(this.#made, this.#sites);
      this.#audit?.end();
      // Stand-ins are painted only where text can be measured (headless); the placements are kept either way.
      standIns = this.#text === undefined ? [] : this.#resolver.resolve(this.#children.list("stand-ins", drawStandIns(this, out.controls)), top);
    } finally {
      notes = this.#notes.end();
      this.#sites = undefined;
      this.#made = undefined;
    }
    return { scene: { ...this.#canvas, children: root }, ...out, html: this.#html.take(), debugBoxes: [...debugBoxesOf(root), ...controlBoxes(out.controls)], standIns, ...notes, sites: this.#frameSites };
  }

  /** `node`, stamped with this frame, its colors checked, and in testing mode its call site kept (not in a re-record) and it counted as made. */
  #stamp<N extends SceneNode>(node: N, call: string): N & DrawingNode {
    if (this.#colors !== undefined) checkColors(node, this.#colors);
    const made = Object.assign(node, { [MADE_IN]: this.#notes.frame });
    if (this.#audit !== undefined) this.#sites?.set(made, this.#audit.sites.here());
    if (this.#again === 0) this.#made?.set(made, call);
    return made;
  }
  #shape(call: string, args: { geom: Geom | string; style: Style }): ShapeNode & DrawingNode {
    this.#notes.live(call);
    const outline = captureGeom(call, args.geom);
    const geom = args.style.fillRule === undefined ? outline : withRule(outline, args.style.fillRule, `${call} fillRule`);
    const style = resolveStyle(args.style, { call, paper: DEFAULT_PAPER });
    return this.#stamp({ kind: "shape", call, name: checkName(args.style.name, call), hitPad: checkHitPad(args.style.hitPad, call), geom, style }, call);
  }
  /** The frame's outputs, for a call that is not drawing: only while `draw` runs, and never in a symbol body. */
  #output(call: string): FrameOutputs {
    this.#notes.live(call);
    if (this.#symbol !== undefined) throw new SketchUsageError({ detail: `d.${call} inside the body of ${this.#symbol}: a body runs only when its version records, so ${call} would come and go with the cache (draft section 8)` });
    return this.#out;
  }

  // ── shapes ──
  background(paint: Paint): DrawingNode {
    this.#notes.live("background");
    sizeToRead(this.#size, { call: "d.background (it fills the symbol's box)", symbol: this.#symbol });
    return this.#stamp({ kind: "background", paint: copyPaint(paint, "background") ?? "transparent" }, "background");
  }
  readonly rect = (...[x, y, w, h, style]: [number, number, number, number, Style]): DrawingNode => this.#shape("rect", { geom: { kind: "rect", x, y, w, h }, style });
  roundRect(...[x, y, w, h, radius, style]: [number, number, number, number, number | readonly number[], Style]): DrawingNode {
    return this.#shape("roundRect", { geom: { kind: "path", commands: roundRectCommands({ x, y, w, h }, radius) }, style });
  }
  readonly circle = (...[x, y, radius, style]: [number, number, number, Style]): DrawingNode => this.#shape("circle", { geom: { kind: "ellipse", x, y, rx: radius, ry: radius }, style });
  readonly ellipse = (...[x, y, rx, ry, style]: [number, number, number, number, Style]): DrawingNode => this.#shape("ellipse", { geom: { kind: "ellipse", x, y, rx, ry }, style });
  readonly line = (...[x1, y1, x2, y2, style]: [number, number, number, number, Style]): DrawingNode => this.#shape("line", { geom: { kind: "poly", points: [[x1, y1], [x2, y2]], closed: false }, style });
  readonly arc = (...[x, y, r, start, end, style]: [number, number, number, number, number, Style]): DrawingNode => this.#shape("arc", { geom: { kind: "arc", x, y, r, start, end }, style });
  readonly polyline = (points: readonly Vec2[], style: Style): DrawingNode => this.#shape("polyline", { geom: { kind: "poly", points, closed: false }, style });
  readonly polygon = (points: readonly Vec2[], style: Style): DrawingNode => this.#shape("polygon", { geom: { kind: "poly", points, closed: true }, style });
  readonly path = (commands: string | readonly PathCommand[], style: Style): DrawingNode => this.#shape("path", { geom: typeof commands === "string" ? commands : { kind: "path", commands }, style });
  curve(...[points, closed, style]: [readonly Vec2[], boolean, Style]): DrawingNode {
    checkPoints("curve", points);
    return this.#shape("curve", { geom: { kind: "path", commands: curveCommands(points, closed) }, style });
  }

  // ── text (section 7) ──
  #measurer(call: string): TextMeasurer {
    if (this.#text === undefined) throw new UnsupportedCallError({ call: `d.${call}`, detail: "this recorder was made without the runtime's text measurer" });
    return this.#text;
  }
  /** `content` laid out where no transform moves it, kept inside the canvas or the symbol's box (only keepInside reads that size). */
  #layText(content: string | readonly TextRun[], at: { box: TextBox; options: TextOptions | undefined; call: string }): ReturnType<typeof recordText> {
    checkContent(content, at);
    const canvas = at.options?.keepInside === true ? sizeToRead(this.#size, { call: `${at.call} with keepInside`, symbol: this.#symbol }) : (this.#size ?? this.#canvas);
    return recordText(content, { box: at.box, options: at.options ?? {}, measurer: this.#measurer(at.call.slice(2)), matrix: IDENTITY, canvas });
  }
  /** Text laid out where no transform moves it; a `keepInside` node is laid out again by the walk under its transform. */
  text(...[content, box, options]: [string | readonly TextRun[], TextBox, TextOptions?]): DrawingNode {
    this.#notes.live("text");
    const { node, bounds } = this.#layText(content, { box, options, call: "d.text" });
    const made = this.#stamp(node, "text");
    const keepInside = options?.keepInside === true;
    if (keepInside || this.#audit !== undefined) this.#texts.set(made, { bounds, unboxed: box.w === undefined && !keepInside, overlay: options?.overlay === true, keep: keepInside ? { content: structuredClone(content), box: { ...box }, options: structuredClone({ ...options }) } : undefined });
    return made;
  }
  readonly placeLabels = placeLabels;
  readonly callouts = calloutsFor(this, (key, message) => this.#notes.warn(key, message));
  textBounds(...[content, box, options]: [string | readonly TextRun[], TextBox, TextOptions?]): TextBounds {
    return this.#layText(content, { box, options, call: "d.textBounds" }).bounds;
  }
  textWidth(content: string | readonly TextRun[], options?: TextOptions): number {
    checkContent(content, { call: "d.textWidth", options });
    return this.#measurer("textWidth").width(content, options);
  }
  bounds(drawing: Drawing): Bounds | null {
    this.#notes.live("bounds");
    return layoutBox(this.#children.look("bounds", drawing));
  }

  // ── containers ──
  group(options: GroupOptions, children: unknown): DrawingNode {
    this.#notes.live("group");
    const kids = this.#children.list("group", children);
    const g = resolveGroup(options);
    const matrix = matrixOf(options);
    // R3 alone unless R5 is needed. False means automatic, so opacity still
    // applies once to the result, even when the children overlap.
    const isolate = options.isolate === true || g.opacity < 1 || g.blend !== "normal" || g.effects !== undefined || g.lighting !== undefined || g.clip !== undefined;
    if (!isolate) return this.#stamp({ kind: "at", name: g.name, hitPad: g.hitPad, matrix, children: kids }, "group");

    // R3 outside R5: lighting, effects and the final clip all see the
    // transform. Only R5 carries the name and hit padding.
    const group = this.#stamp({ kind: "group", ...g, nonReceiving: g.lighting !== undefined && holdsNonReceiving(kids), paper: DEFAULT_PAPER, children: kids }, "group");
    if (matrix === IDENTITY) return group;
    return this.#stamp({ kind: "at", name: undefined, hitPad: 0, matrix, children: this.#children.list("group", group) }, "group");
  }
  clip(...[shape, children, options]: [ClipShape | readonly ClipShape[], unknown, ClipOptions?]): DrawingNode {
    this.#notes.live("clip");
    if (options !== undefined) checkKeys("clip", { options, keys: ["clipRule"], what: "option" });
    const kids = this.#children.list("clip", children);
    return this.#stamp({ kind: "clip", shapes: clipGeoms(shape, { where: "clip", rule: options?.clipRule }), children: kids }, "clip");
  }
  mask(maskArt: unknown, children: unknown): DrawingNode {
    this.#notes.live("mask");
    const mask = this.#children.list("mask", maskArt);
    return this.#stamp({ kind: "mask", mask, body: this.#children.list("mask", children) }, "mask");
  }
  readonly row = (options: FlowOptions, children: unknown): DrawingNode => this.#flow("row", { options, children });
  readonly column = (options: FlowOptions, children: unknown): DrawingNode => this.#flow("column", { options, children });
  /** A flow: one `at` node holding each placed child in its own translating `at` (flow.ts). */
  #flow(call: "row" | "column", a: { options: FlowOptions; children: unknown }): DrawingNode {
    this.#notes.live(call);
    const kids = flowChildren(call, { options: a.options, nodes: this.#children.list(call, a.children) });
    return this.#stamp({ kind: "at", name: checkName(a.options.name, call), hitPad: checkHitPad(a.options.hitPad, call), matrix: IDENTITY, children: kids }, call);
  }
  /** R9 (draft 2.11): the paper for every brushed stroke and effect in `children`. */
  paper(...args: [Paper, unknown] | [Paper]): DrawingNode {
    this.#notes.live("paper");
    // MIGRATION-HINT
    if (args.length === 1) throw new RemovedCallError({ call: "d.paper(settings) as a statement", replacement: "d.paper(settings, children) sets the paper for the drawing it holds" });
    const [settings, children] = args;
    const kids = this.#children.list("paper", children);
    const node = this.#stamp({ kind: "at", name: undefined, hitPad: 0, matrix: IDENTITY, children: kids }, "paper");
    this.#papers.set(node, resolvePaper(settings));
    return node;
  }

  // ── symbols (section 5, R7) ──
  /** Record `body` as a symbol's nodes, then resolve them: its own coordinates, box and paper. A re-record (testing mode) keeps no call sites and counts no node as made. */
  #recordBody(name: string, a: { size: { width: number; height: number } | undefined; paper: PaperSettings; body: () => unknown; again: boolean }): readonly SceneNode[] {
    const saved = { size: this.#size, symbol: this.#symbol, sites: this.#sites, again: this.#again };
    // A re-record is compared and dropped: its nodes keep no stack (one per node was most of a symbol-heavy run's time) and are not counted as made.
    // A new version is kept, even one first asked for inside a re-record: its nodes get both.
    ({ size: this.#size, symbol: this.#symbol, sites: this.#sites, again: this.#again } = { size: a.size, symbol: name, sites: a.again ? undefined : this.#frameSites, again: a.again ? this.#again + 1 : 0 });
    try {
      const recorded = this.#children.list(`the body of ${name}`, a.body());
      const ctx: ResolveContext = { matrix: IDENTITY, size: a.size, symbol: name, lit: 0, inMask: false, paper: a.paper };
      return this.#audit?.text.body(() => this.#resolver.resolve(recorded, ctx)) ?? this.#resolver.resolve(recorded, ctx);
    } finally {
      ({ size: this.#size, symbol: this.#symbol, sites: this.#sites, again: this.#again } = saved);
    }
  }
  /** What a symbol call needs from the recorder; `call` must be made while `draw` runs. */
  #scope(call: string): SymbolScope {
    this.#notes.live(call);
    return { table: this.#table, audit: this.#audit !== undefined, frame: this.#notes.frame, recordBody: (name, a) => this.#recordBody(name, a), warn: (once, message) => this.#notes.warn(once, message), recorded: (key, ms) => this.#out.symbols.push({ key, ms }) };
  }
  symbol(options: DrawingSymbolOptions, body: () => unknown): DrawingSymbol {
    return recordSymbol(this.#scope("symbol"), { options, body });
  }
  pixels(options: DrawingSymbolOptions & { readonly width: number; readonly height: number }, fill: (image: { data: Uint8ClampedArray; width: number; height: number }) => void): DrawingSymbol {
    return recordPixels(this.#scope("pixels"), { options, fill });
  }
  image(name: string): DrawingSymbol;
  image(name: string, box: ImageBox): DrawingNode;
  image(name: string, box?: ImageBox): DrawingSymbol | DrawingNode {
    const frame = this.#scope("image").frame;
    const pic = recordImage(this.#images, { name, frame });
    if (box === undefined) return pic;
    const fit = fitImage(pic, box);
    const placed = this.#stamp({ kind: "use", symbol: placedVersion(pic, frame), x: 0, y: 0, fitted: true, ...resolveUse(undefined) }, "image");
    const image = this.group(fit.at, placed);
    return fit.clip === undefined ? image : this.clip(fit.clip, image);
  }
  use(...[symbol, x, y, options]: [DrawingSymbol, number, number, UseOptions?]): DrawingNode {
    this.#notes.live("use");
    const v = placedVersion(symbol, this.#notes.frame);
    if (!(Number.isFinite(x) && Number.isFinite(y))) checkNumbers("use", { values: { x, y } });
    return this.#stamp({ kind: "use", symbol: v, x, y, ...resolveUse(options) }, "use");
  }

  // ── outputs that are not drawing ──
  log(...args: readonly unknown[]): void {
    this.#output("log").logs.push(this.#notes.log(formatArgs(args)));
  }
  warn(key: string, message: string): void {
    this.#output("warn");
    this.#notes.sketchWarn({ key, message });
  }
  readonly snapshot = (label?: string): void => void this.#output("snapshot").snapshots.push(label);
  cursor(kind: CursorKind): void {
    this.#output("cursor").cursor = kind;
  }
  debugBox(...[label, x, y, w, h]: [string, number, number, number, number]): DrawingNode {
    this.#notes.live("debugBox");
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(w) && Number.isFinite(h))) checkNumbers("debugBox", { values: { x, y, w, h } });
    return this.#stamp({ kind: "debug", label, x, y, w, h }, "debugBox");
  }

  /** R8: a light for the nearest enclosing lit group, here or wherever this symbol is placed. */
  light(light: Light): DrawingNode {
    this.#notes.live("light");
    return this.#stamp({ kind: "light", light: resolveLight(light) }, "light");
  }
  noise(...[x, y, z]: [number, number?, number?]): number {
    return valueNoise(this.#seed, { x, y: y ?? 0, z: z ?? 0 });
  }

  // ── HTML over the canvas (html.ts): an empty `at` node the resolve walk gathers with its canvas anchor ──
  readonly popup = (...[key, anchor, markdown, options]: [string, Vec2Like, string, PopupOptions?]): DrawingNode => this.#htmlNode("popup", popupSpec(key, anchor, markdown, options));
  readonly buttons = (...[key, anchor, items]: [string, ButtonsAnchor, readonly ButtonItem[]]): DrawingNode => this.#htmlNode("buttons", buttonsSpec(key, anchor, items));
  readonly escapeMarkdown = escapeMarkdown;
  #htmlNode(call: string, made: HtmlMade): DrawingNode {
    this.#output(call);
    const node = this.#stamp({ kind: "at", name: undefined, hitPad: 0, matrix: IDENTITY, children: [] }, call);
    this.#html.made(node, made);
    return node;
  }

  /** Section 8: a kept placement, in canvas coordinates whatever container it is called in; headless stand-ins draw above the scene. */
  control(name: string, box: ControlBox): void {
    this.#output("control").controls.push(placeControl(name, box, this.#params));
  }
}
