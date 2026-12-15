// Lower a scene to jobs by the lowering contract (draft 2.3 section 3):
// shapes become coverage pieces in device pixels, brushed strokes become marks
// or smears (marks.ts), text becomes glyph quads (text.ts), isolating nodes
// and placed symbols become jobs sized to their content grown by their
// effects' reach (R5 bounds, R7), clips become coverage masks in their job.
// A lit group (R8) lowers its body three times: color, gathering its lights,
// and its two material layers (material.ts), which the light pass shades; a
// fourth for the non-receiving layer when it holds `receivesShadow: false`.
import type { BrushExpander } from "../scene/brush/expand.js";
import type { ColorParser } from "../scene/colors.js";
import { det, invert, mul, snapPlacement } from "../scene/mat.js";
import type { Geom, GroupNode, Mat, PaperSettings, UseNode, SceneNode, Scene, ShapeNode, TextNode } from "../scene/nodes.js";
import { MAX_CASTER_HEIGHT, needsShapeLayer } from "../scene/nodes.js";
import type { Effects, Material } from "../core/tea.js";
import type { Rgba } from "../scene/colors.js";
import type { LightOut } from "./light.js";
import { lightPlanOf } from "./light.js";
import type { MatMode, MaterialLayer } from "./material.js";
import { LIT_RESULT, bevelOf, casterHeight, materialColor, materialOf, materialPlan } from "./material.js";
import { fxPlanOf, withoutShader } from "./effects.js";
import type { GlyphCache } from "./glyphs.js";
import type { ClipMask, Item, Job, R } from "./jobs.js";
import { EMPTY, cutOf, inter, isEmpty, pad, union } from "./jobs.js";
import type { BrushFrame } from "./marks.js";
import { brushDraw } from "./marks.js";
import { PickupIndex, sourceOf, startOf, wantsPickup } from "../scene/pickup.js";
import type { PaintRec } from "./paint.js";
import { imageRec, paintRec } from "./paint.js";
import { boundsOf, clipBox, fillRings } from "./rings.js";
import { NodePath } from "./node-path.js";
import type { KeptValues, LinShape } from "./geometry-cache.js";
import { linShape, placePiece } from "./geometry-cache.js";
import type { RasterCache } from "./rasters.js";
import { ShapeGeometry } from "./shape-geometry.js";
import { lineQuads } from "./text.js";
import { WorkSources, type WorkTally } from "./work-sources.js";
import { SymbolPlacer, modeOf, rectOf } from "./use-symbols.js";
import type { LowerLeft, MeshPlacer } from "./mesh-place.js";

interface Here {
  readonly job: Job;
  /** Logical coordinates → canvas device pixels. */
  readonly matrix: Mat;
  readonly clip: ClipMask | null;
  /** Where this job's drawing can still be seen: the canvas grown by every enclosing effect's reach. */
  readonly visible: R;
  /**
   * Where drawing can be seen, not grown by effects: the canvas, or a symbol tile's extent (a kept tile must
   * not depend on where the canvas edge falls). A wash reads past it as continuous (`Job.seen`). Undefined in a
   * turned symbol's canonical layer, whose region is fixed (turns.ts).
   */
  readonly seen: R | undefined;
  /** Outside any symbol's recording: a placement here may draw through a canonical layer (turns.ts). */
  readonly top: boolean;
  /** What `background` fills, as device rings: the canvas, or inside a symbol its box under the placement. */
  readonly ground: readonly (readonly number[])[];
  /** The transform `background`'s paint uses: the base at the top level, the placement inside a symbol. */
  readonly groundMatrix: Mat;
  /** The scope's pickup sources (scene/pickup.ts): one per symbol (and the top level), started afresh wherever a symbol is lowered; undefined in a lit group's material layers, which draw flat material whatever the color. */
  readonly pickup: PickupIndex | undefined;
  /** Whether a brushed stroke here is a pickup source: not inside a clip, a mask, or a group with a clip or opacity 0. */
  readonly source: boolean;
  /** Inside a lit group's color lowering, where its lights go; undefined outside one and in mask artwork (R8). */
  readonly lights: LightOut[] | undefined;
  /** Inside a lit group's material lowering: which layer, and the materials in force. */
  readonly mat: MatMode | undefined;
}

export class Lowering {
  readonly #colors: ColorParser;
  readonly #canvas: R;
  readonly #base: Mat;
  readonly #brush: BrushFrame;
  #brushMs = 0;
  readonly #glyphs: GlyphCache;
  readonly #geo: ShapeGeometry;
  /** The node being lowered, for render errors. */
  readonly #path = new NodePath();
  readonly #sources: WorkSources;
  readonly #symbols: SymbolPlacer<Here>;
  /** Meshable symbols placed outside any recording draw from kept meshes (mesh-place.ts); undefined: the tile path only. */
  readonly #meshes: MeshPlacer | undefined;
  /** Whether a shader effect with this source draws (compiled here, shaders not off); one that does not is planned as absent. */
  readonly #shaderOk: (source: string) => boolean;

  constructor(options: { meshes: MeshPlacer | undefined; colors: ColorParser; width: number; height: number; ratio: number; expander: BrushExpander; glyphs: GlyphCache; kept: KeptValues; rasters: RasterCache; brushLimit: number; work: WorkTally; shaderOk: (source: string) => boolean }) {
    this.#shaderOk = options.shaderOk;
    this.#sources = new WorkSources({ path: this.#path, ratio: options.ratio, work: options.work, expander: options.expander });
    this.#canvas = { x0: 0, y0: 0, x1: Math.round(options.width * options.ratio), y1: Math.round(options.height * options.ratio) };
    this.#symbols = new SymbolPlacer<Here>({
      rasters: options.rasters, ratio: options.ratio, colors: options.colors, work: options.work, canvas: this.#canvas,
      lower: (v, a) => this.#job(`use symbol "${v.key}" tile ${a.key}`, { effects: undefined, here: { ...a.here, matrix: a.rm, ...a.region, ground: a.ground, groundMatrix: a.rm, top: false, pickup: new PickupIndex(), source: true }, body: (inner) => this.#nodes(v.children, inner) }),
    });
    this.#geo = new ShapeGeometry(options.kept);
    this.#meshes = options.meshes;
    this.#colors = options.colors;
    this.#base = [options.ratio, 0, 0, options.ratio, 0, 0];
    this.#brush = { expander: options.expander, colors: options.colors, ratio: options.ratio, brushLimit: options.brushLimit };
    this.#glyphs = options.glyphs;
  }

  /** The root job: the canvas. */
  /** CPU milliseconds this lowering spent on brushed strokes: expansion, preparation and placement (`FrameStats.cpu.brush`). */
  get brushMs(): number {
    return this.#brushMs;
  }

  /** Canonical layers drawn afresh and reused, target pixels composited through them, and placements refused one (`FrameStats.turns`). */
  get turns(): SymbolPlacer<Here>["turns"] {
    return this.#symbols.turns;
  }

  /** Per symbol key, the tiles this lowering drew afresh and the CPU milliseconds they took (nested symbols count in each). */
  get symbolTiles(): { key: string; tiles: number; ms: number }[] {
    return this.#symbols.costs;
  }

  lower(scene: Scene): Job {
    const root: Job = { name: "canvas", rect: this.#canvas, items: [], clips: [], fx: undefined };
    const c = this.#canvas;
    const ground = [[c.x0, c.y0, c.x1, c.y0, c.x1, c.y1, c.x0, c.y1]];
    this.#nodes(scene.children, { job: root, matrix: this.#base, clip: null, visible: this.#canvas, seen: this.#canvas, ground, groundMatrix: this.#base, lights: undefined, mat: undefined, top: true, pickup: new PickupIndex(), source: true });
    return root;
  }

  /** A layer job; `src` names the group or shape it draws, for the work counters. */
  #job(name: string, a: { effects: Effects | undefined; paper?: PaperSettings | undefined; here: Here; body: (inner: Here) => void; src?: { name: string | undefined; call: string } }): Job {
    const planned = fxPlanOf(a.effects, { matrix: a.here.matrix, colors: this.#colors, where: name, ratio: this.#brush.ratio, paper: a.paper });
    const { reach, clamped } = planned;
    const plan = planned.plan?.shader === undefined || this.#shaderOk(planned.plan.shader.source) ? planned.plan : withoutShader(planned.plan, true);
    const job: Job = { name, rect: EMPTY, items: [], clips: [], fx: a.here.mat === undefined ? plan : materialPlan(plan, a.here.mat.layer), seen: a.here.seen };
    const visible = pad(a.here.visible, reach);
    a.body({ ...a.here, job, clip: null, visible });
    let content = EMPTY;
    for (const it of job.items) if (!it.erase) content = union(content, it.box);
    // No ink: no layer (padding an empty box would make one round the origin, blurred for nothing).
    job.rect = isEmpty(content) ? EMPTY : inter(pad(content, reach), visible);
    if (a.src !== undefined) job.src = this.#sources.of({ ...a.src, box: job.rect, clamped });
    return job;
  }

  #nodes(nodes: readonly SceneNode[], here: Here): void {
    for (const [i, n] of nodes.entries()) this.#path.inside(n, { index: i + 1, lower: () => this.#node(n, here) });
  }

  #node(n: SceneNode, here: Here): void {
    switch (n.kind) {
      case "shape":
        this.#shapeNode(n, here);
        return;
      case "background":
        this.#draw({ shape: linShape(here.ground), tx: 0, ty: 0, paint: paintRec(n.paint, { matrix: here.groundMatrix, colors: this.#colors }), mode: 0, erase: false, mat: this.#matColor(here, undefined) }, here);
        return;
      case "at":
        this.#nodes(n.children, { ...here, matrix: mul(here.matrix, n.matrix) });
        return;
      case "group":
        this.#group(n, here);
        return;
      case "clip": {
        const clip = this.#clip(n.shapes, here);
        // Nothing inside a clip that cannot be seen draws; only lights for the lit group are still gathered.
        if (isEmpty(clip.box) && here.lights === undefined) return;
        this.#nodes(n.children, { ...here, clip, source: false });
        return;
      }
      case "mask": {
        const body = this.#job("mask body", { effects: undefined, here: { ...here, source: false }, body: (inner) => this.#nodes(n.body, inner) });
        // Mask artwork contributes no material: its color alpha cuts color and material alike (R8).
        const mask = this.#job("mask", { effects: undefined, here: { ...here, lights: undefined, mat: undefined, source: false }, body: (inner) => this.#path.part("mask", () => this.#nodes(n.mask, inner)) });
        this.#layer({ job: body, mask, opacity: 1, mode: 0, erase: false }, here);
        return;
      }
      case "text":
        this.#text(n, here);
        return;
      case "use":
        this.#place(n, here);
        return;
      case "light":
        here.lights?.push({ light: n.light, matrix: here.matrix });
        return;
      case "debug":
        return;
    }
  }

  /** R5, or R8 for a lit group: lit by its own lights, and only emissive to an enclosing lit group's materials. */
  #group(n: GroupNode, here: Here): void {
    const name = n.name ?? "group";
    const lighting = n.lighting;
    const lights: LightOut[] = [];
    // A nested lit group, in an enclosing group's material layer: its finished color alpha, effects
    // included, drawn as emissive, so it is not lit again (R8).
    const nested = lighting !== undefined && here.mat !== undefined;
    // A nested lit group's emissive replay keeps its symbols on their exact transforms, as its color lowering does.
    const own = { ...here, source: here.source && n.clip === undefined && n.opacity > 0 };
    const inner = lighting === undefined ? own : nested ? { ...own, lights: undefined, mat: undefined, top: false } : { ...own, lights };
    const job = this.#job(name, { effects: n.effects, paper: n.paper, here: inner, body: (i) => this.#nodes(n.children, i), src: { name: n.name, call: "group" } });
    if (lighting !== undefined && here.mat === undefined) {
      const unit = Math.sqrt(Math.abs(det(here.matrix)));
      const tallest = { height: 0 };
      const mat = (layer: MaterialLayer, encodeMax: number): Job => this.#job(`${name} material ${layer}`, { effects: undefined, here: { ...own, visible: job.rect, lights: undefined, pickup: undefined, mat: { layer, fallback: undefined, unit, tallest, encodeMax } }, body: (i) => this.#nodes(n.children, i), src: { name: n.name, call: "group" } });
      const layer0 = mat(0, MAX_CASTER_HEIGHT);
      let layer1 = mat(1, MAX_CASTER_HEIGHT);
      // A transform can make a caster taller than the encoding holds: encode against the tallest instead.
      const encodeMax = Math.max(MAX_CASTER_HEIGHT, tallest.height);
      if (encodeMax > MAX_CASTER_HEIGHT) layer1 = mat(1, encodeMax);
      // Only a group that holds `receivesShadow: false` pays for the non-receiving layer.
      job.light = { plan: lightPlanOf(lights, { lighting, matrix: here.matrix, colors: this.#colors, ratio: this.#brush.ratio, tallest: tallest.height, encodeMax }), mats: n.nonReceiving ? [layer0, layer1, mat(2, encodeMax)] : [layer0, layer1] };
    }
    const clip = n.clip === undefined ? here.clip : this.#clip(n.clip, here);
    const outer = here.mat;
    const mat = lighting !== undefined && outer !== undefined ? materialColor(LIT_RESULT, { layer: outer.layer }) : undefined;
    this.#layer({ job, mask: undefined, opacity: n.opacity, mode: here.mat === undefined ? modeOf(n.blend) : 0, erase: false, mat }, { ...here, clip });
  }

  /** In a material layer, the color standing for `material` (or the placement's); undefined when drawing color. */
  #matColor(here: Here, material: Material | undefined): Rgba | undefined {
    if (here.mat === undefined) return undefined;
    const m = materialOf(material, here.mat);
    if (here.mat.layer !== 1) return materialColor(m, { layer: here.mat.layer });
    // A caster's height is in its own coordinates; the shading measures it in the lit group's.
    const height = (casterHeight(m) * Math.sqrt(Math.abs(det(here.matrix)))) / here.mat.unit;
    here.mat.tallest.height = Math.max(here.mat.tallest.height, height);
    return materialColor(m, { layer: 1, height, encodeMax: here.mat.encodeMax });
  }

  /** R1, or R2 for effects or overlapping paints with element opacity: the fill, then the stroke (plain or brushed). */
  #shapeNode(n: ShapeNode, here: Here): void {
    const s = n.style;
    const m = here.matrix;
    // The atlas sums signed area. Parity must be tested *before* integrating
    // coverage, so a complex evenodd fill paints through its winding mask.
    const parity = s.fill !== undefined && n.geom.rule === "evenodd" && !this.#geo.simple(n.geom, m);
    const fill = s.fill === undefined || parity ? undefined : this.#geo.fill(n.geom, m);
    const plain = s.brush === undefined && s.stroke !== undefined && s.strokeWidth > 0;
    const stroke = plain ? this.#geo.stroke(n.geom, { style: s, m }) : undefined;
    const t = { tx: m[4], ty: m[5] };
    const mat = this.#matColor(here, s.material);
    // Blends are color's: material composites normally (R8).
    const inMat = (mode: number): number => (mat === undefined ? mode : 0);
    const bevel = here.mat?.layer === 0 ? bevelOf(materialOf(s.material, here.mat), { x: Math.hypot(m[0], m[1]), y: Math.hypot(m[2], m[3]) }) : undefined;
    const layered = needsShapeLayer(s) || bevel !== undefined;
    const opacity = layered ? 1 : s.opacity;
    const both = (at: Here, mode: { mode: number; erase: boolean; brushMode: number }): void => {
      if (s.fill !== undefined) {
        const paint = paintRec(s.fill, { matrix: m, colors: this.#colors });
        if (fill !== undefined) this.#draw({ shape: fill, ...t, paint, mode: inMat(mode.mode), erase: mode.erase, opacity, mat }, at);
        else if (paint !== undefined) {
          const clip = this.#clip([n.geom], at);
          const box = clip.box;
          if (!isEmpty(box)) {
            const piece = { box, ox: 0, oy: 0, rings: [], rect: [0, 0, box.x1 - box.x0, box.y1 - box.y0] as const };
            at.job.items.push({ k: "shape", piece, paint, box, clip, mode: inMat(mode.mode), erase: mode.erase, opacity, mat });
          }
        }
      }
      if (s.stroke !== undefined && stroke !== undefined) this.#draw({ shape: stroke, ...t, paint: paintRec(s.stroke, { matrix: m, colors: this.#colors }), mode: inMat(mode.mode), erase: mode.erase, opacity, mat }, at);
      if (s.brush !== undefined) this.#brushed(n, { here: at, mode: inMat(mode.brushMode), erase: mode.erase, opacity, mat });
    };
    if (!layered) {
      both(here, { mode: modeOf(s.blend), erase: s.erase, brushMode: modeOf(s.brush?.blend ?? "normal") });
      return;
    }
    const job = this.#job(n.call, { effects: s.effects, paper: s.effectsPaper, here, body: (inner) => both(inner, { mode: 0, erase: false, brushMode: modeOf(s.brush?.own ?? "normal") }), src: n });
    if (bevel !== undefined) {
      // The rim's blur reaches past the shape; its normals are kept only under the shape's coverage.
      job.bevel = bevel;
    }
    this.#layer({ job, mask: undefined, opacity: s.opacity, mode: inMat(modeOf(s.blend)), erase: s.erase }, here);
  }

  #brushed(n: ShapeNode, a: { here: Here; mode: number; erase: boolean; opacity: number; mat: Rgba | undefined }): void {
    const { here } = a;
    const t0 = performance.now();
    const under = this.#pickup(n, here);
    const d = this.#sources.brushed(n, () => brushDraw(n, { frame: this.#brush, matrix: here.matrix, visible: here.visible, under }));
    this.#brushMs += performance.now() - t0;
    if (d === undefined) return;
    const box = clipBox(here.clip, d.box);
    if (isEmpty(box)) return;
    // A smudge moves color, not material (R8).
    if (d.k === "smear") {
      if (a.mat === undefined) here.job.items.push({ ...d, box, opacity: a.opacity, mode: 0, erase: false, clip: here.clip });
    }
    else here.job.items.push({ ...d, box, opacity: a.opacity, mode: a.mode, erase: a.erase, clip: here.clip, mat: a.mat, node: a.mat === undefined ? n : undefined });
  }

  /** Stroke `n`'s under color when it asks for pickup; then `n` joins the scope's sources if it leaves paint. Before any visibility test, so every tile of a symbol agrees. */
  #pickup(n: ShapeNode, here: Here): number | undefined {
    const index = here.pickup;
    if (index === undefined) return undefined;
    const start = wantsPickup(n) ? startOf(n, here.matrix) : undefined;
    const under = start === undefined ? undefined : index.under(start);
    const source = here.source ? sourceOf(n, { matrix: here.matrix, colors: this.#colors }) : undefined;
    if (source !== undefined) index.add(source);
    return under;
  }

  /** Text: per line, the halo's glyphs and then the fill's, as today's strokeText then fillText. */
  #text(n: TextNode, here: Here): void {
    const mat = this.#matColor(here, undefined);
    const mode = mat === undefined ? modeOf(n.blend) : 0;
    for (const line of n.lines) {
      for (const halo of n.halo === undefined ? [false] : [true, false]) {
        const color = halo ? n.halo?.paint : n.fill;
        if (color === undefined) continue;
        const paint = paintRec(color, { matrix: here.matrix, colors: this.#colors });
        const quads = lineQuads(n, { line, halo, matrix: here.matrix, glyphs: this.#glyphs, visible: pad(here.visible, 2) });
        if (paint === undefined || quads.length === 0) continue;
        const box = clipBox(here.clip, quads.reduce((b, q) => union(b, q.box), EMPTY));
        if (!isEmpty(box)) here.job.items.push({ k: "glyphs", quads, paint, box, mode, erase: n.erase, clip: here.clip, mat });
      }
    }
  }

  /** R7: replay the symbol under the current transform plus (x, y), into its own layer; `background` inside fills its box. */
  #place(n: UseNode, here: Here): void {
    // Draft 2.6: every placement's device translation snaps to whole device pixels (rotation and scale unchanged).
    const m = snapPlacement(here.matrix, n);
    if (invert(m) === undefined) return;
    const v = n.symbol;
    // Outside a lit group a symbol draws in kept tiles or a turned layer (use-symbols.ts); inside one its lights and materials join the group's.
    if (v.kind === "symbol" && here.lights === undefined && here.mat === undefined) {
      // Left-over nodes of a meshed symbol (text, complex fills) lower onto its target under its placement.
      const lower: LowerLeft = (nodes, at) => this.#nodes(nodes, { ...here, job: at.job, clip: null, visible: at.visible, matrix: at.m, ground: fillRings(rectOf(at.version), at.m), groundMatrix: at.m, top: false, pickup: new PickupIndex(), source: true });
      if (here.top && this.#meshes?.place(n, { version: v, m, here, lower }) === true) return;
      this.#symbols.place(n, { version: v, m, here });
      return;
    }
    const ground = fillRings(rectOf(v), m);
    // R8: the placement's material for the symbol's shapes that have none.
    const mat = here.mat === undefined ? undefined : { ...here.mat, fallback: n.material ?? here.mat.fallback };
    const job = this.#job(`use ${v.kind} "${v.key}"`, {
      effects: undefined,
      here: { ...here, matrix: m, ground, groundMatrix: m, mat, top: false, pickup: here.mat === undefined ? new PickupIndex() : undefined, source: true },
      body: (inner) => {
        if (v.kind === "symbol") this.#nodes(v.children, inner);
        else this.#draw({ shape: linShape(fillRings({ kind: "rect", x: 0, y: 0, w: v.width, h: v.height }, m)), tx: 0, ty: 0, paint: imageRec(v, m), mode: 0, erase: false, mat: this.#matColor(inner, undefined) }, inner);
      },
    });
    // A material layer holds material values, not colors: no tint or multiply there.
    const color = (css: string | undefined): Rgba | undefined => (mat === undefined && css !== undefined ? this.#colors(css) : undefined);
    this.#layer({ job, mask: undefined, opacity: n.opacity, mode: mat === undefined ? modeOf(n.blend) : 0, erase: n.erase, tint: color(n.tint), multiply: color(n.multiply) }, here);
  }

  /** A shape's fill or stroke (linear rings moved by tx, ty), cut to where it can be seen; nothing when it cannot be. */
  #draw(d: { shape: LinShape; tx: number; ty: number; paint: PaintRec | undefined; opacity?: number; mode: number; erase: boolean; mat?: Rgba | undefined }, here: Here): void {
    if (d.paint === undefined) return;
    const p = placePiece(d.shape, { tx: d.tx, ty: d.ty, cut: cutOf(here.visible) });
    if (p === undefined) return;
    const box = clipBox(here.clip, p.box);
    if (isEmpty(box)) return;
    here.job.items.push({ k: "shape", piece: p, paint: d.paint, box, opacity: d.opacity, mode: d.mode, erase: d.erase, clip: here.clip, mat: d.mat });
  }

  #layer(l: { job: Job; mask: Job | undefined; opacity: number; mode: number; erase: boolean; mat?: Rgba | undefined; tint?: Rgba | undefined; multiply?: Rgba | undefined }, here: Here): void {
    const area = l.mask === undefined ? l.job.rect : inter(l.job.rect, l.mask.rect);
    const item: Item = { k: "layer", ...l, box: clipBox(here.clip, area), clip: here.clip };
    if (!isEmpty(item.box)) here.job.items.push(item);
  }

  /** A clip in the current job: the union of `shapes` (one shape: its coverage piece), inside any enclosing clip. */
  #clip(shapes: readonly Geom[], here: Here): ClipMask {
    const parent = here.clip;
    const depth = parent === null ? 0 : parent.depth + 1;
    const cov = this.#geo.clip(shapes, { m: here.matrix, cut: cutOf(here.visible) });
    const c: ClipMask = "piece" in cov
      ? { shapes: [], piece: cov.piece, parent, depth, box: cov.piece === undefined ? EMPTY : clipBox(parent, cov.piece.box) }
      : { shapes: cov.shapes, evenodd: shapes[0]?.rule === "evenodd", piece: undefined, parent, depth, box: clipBox(parent, boundsOf(cov.shapes.flat())) };
    if (!isEmpty(c.box)) here.job.clips.push(this.#sources.clip(c));
    return c;
  }
}
