// Lower a scene to jobs by the lowering contract (draft 2.3 section 3):
// shapes become coverage pieces in device pixels, brushed strokes become marks
// or smears (marks.ts), text becomes glyph quads (text.ts), isolating nodes
// and placed pictures become jobs sized to their content grown by their
// effects' reach (R5 bounds, R7), clips become coverage masks in their job.
// A lit group (R8) lowers its body three times: colour, gathering its lights,
// and its two material layers (material.ts), which the light pass shades; a
// fourth for the non-receiving layer when it holds `receivesShadow: false`.
import type { BrushExpander } from "../scene/brush/expand.js";
import type { ColorParser } from "../scene/colors.js";
import { det, invert, mul } from "../scene/mat.js";
import type { Geom, GroupNode, Mat, PaperSettings, PlaceNode, SceneNode, Scene, ShapeNode, TextNode } from "../scene/nodes.js";
import { MAX_CASTER_HEIGHT } from "../scene/nodes.js";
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
import { PicturePlacer, modeOf, rectOf } from "./place-pictures.js";
import type { LowerLeft, MeshPlacer } from "./mesh-place.js";

interface Here {
  readonly job: Job;
  /** Logical coordinates → canvas device pixels. */
  readonly matrix: Mat;
  readonly clip: ClipMask | null;
  /** Where this job's drawing can still be seen: the canvas grown by every enclosing effect's reach. */
  readonly visible: R;
  /**
   * Where drawing can be seen, not grown by effects: the canvas, or a picture tile's extent (a kept tile must
   * not depend on where the canvas edge falls). A wash reads past it as continuous (`Job.seen`). Undefined in a
   * turned picture's canonical layer, whose region is fixed (turns.ts).
   */
  readonly seen: R | undefined;
  /** Outside any picture's recording: a placement here may draw through a canonical layer (turns.ts). */
  readonly top: boolean;
  /** What `background` fills, as device rings: the canvas, or inside a picture its box under the placement. */
  readonly ground: readonly (readonly number[])[];
  /** The transform `background`'s paint uses: the base at the top level, the placement inside a picture. */
  readonly groundMatrix: Mat;
  /** The scope's pickup sources (scene/pickup.ts): one per picture (and the top level), started afresh wherever a picture is lowered; undefined in a lit group's material layers, which draw flat material whatever the colour. */
  readonly pickup: PickupIndex | undefined;
  /** Whether a brushed stroke here is a pickup source: not inside a clip, a mask, or a group with a clip or opacity 0. */
  readonly source: boolean;
  /** Inside a lit group's colour lowering, where its lights go; undefined outside one and in mask artwork (R8). */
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
  readonly #pictures: PicturePlacer<Here>;
  /** Meshable pictures placed outside any recording draw from kept meshes (mesh-place.ts); undefined: the tile path only. */
  readonly #meshes: MeshPlacer | undefined;
  /** Whether a shader effect with this source draws (compiled here, shaders not off); one that does not is planned as absent. */
  readonly #shaderOk: (source: string) => boolean;

  constructor(options: { defer: boolean; meshes: MeshPlacer | undefined; colors: ColorParser; width: number; height: number; ratio: number; expander: BrushExpander; glyphs: GlyphCache; kept: KeptValues; rasters: RasterCache; brushLimit: number; work: WorkTally; shaderOk: (source: string) => boolean }) {
    this.#shaderOk = options.shaderOk;
    this.#sources = new WorkSources({ path: this.#path, ratio: options.ratio, work: options.work, expander: options.expander });
    this.#canvas = { x0: 0, y0: 0, x1: Math.round(options.width * options.ratio), y1: Math.round(options.height * options.ratio) };
    this.#pictures = new PicturePlacer<Here>({
      rasters: options.rasters, ratio: options.ratio, colors: options.colors, work: options.work, canvas: this.#canvas, defer: options.defer,
      lower: (v, a) => this.#job(`place picture "${v.key}" tile ${a.key}`, { effects: undefined, here: { ...a.here, matrix: a.rm, ...a.region, ground: a.ground, groundMatrix: a.rm, top: false, pickup: new PickupIndex(), source: true }, body: (inner) => this.#nodes(v.children, inner) }),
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
  get turns(): PicturePlacer<Here>["turns"] {
    return this.#pictures.turns;
  }

  /** Per picture key, the tiles this lowering drew afresh and the CPU milliseconds they took (nested pictures count in each). */
  get pictureTiles(): { key: string; tiles: number; ms: number }[] {
    return this.#pictures.costs;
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
        // Mask artwork contributes no material: its colour alpha cuts colour and material alike (R8).
        const mask = this.#job("mask", { effects: undefined, here: { ...here, lights: undefined, mat: undefined, source: false }, body: (inner) => this.#path.part("mask", () => this.#nodes(n.mask, inner)) });
        this.#layer({ job: body, mask, opacity: 1, mode: 0, erase: false }, here);
        return;
      }
      case "text":
        this.#text(n, here);
        return;
      case "place":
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
    // A nested lit group, in an enclosing group's material layer: its finished colour alpha, effects
    // included, drawn as emissive, so it is not lit again (R8).
    const nested = lighting !== undefined && here.mat !== undefined;
    // A nested lit group's emissive replay keeps its pictures on their exact transforms, as its colour lowering does.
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

  /** In a material layer, the colour standing for `material` (or the placement's); undefined when drawing colour. */
  #matColor(here: Here, material: Material | undefined): Rgba | undefined {
    if (here.mat === undefined) return undefined;
    const m = materialOf(material, here.mat);
    if (here.mat.layer !== 1) return materialColor(m, { layer: here.mat.layer });
    // A caster's height is in its own coordinates; the shading measures it in the lit group's.
    const height = (casterHeight(m) * Math.sqrt(Math.abs(det(here.matrix)))) / here.mat.unit;
    here.mat.tallest.height = Math.max(here.mat.tallest.height, height);
    return materialColor(m, { layer: 1, height, encodeMax: here.mat.encodeMax });
  }

  /** R1, or R2 when the style has effects: the fill, then the stroke (plain or brushed). */
  #shapeNode(n: ShapeNode, here: Here): void {
    const s = n.style;
    const m = here.matrix;
    const fill = s.fill === undefined ? undefined : this.#geo.fill(n.geom, m);
    const plain = s.brush === undefined && s.stroke !== undefined && s.weight > 0;
    const stroke = plain ? this.#geo.stroke(n.geom, { style: s, m }) : undefined;
    const t = { tx: m[4], ty: m[5] };
    const mat = this.#matColor(here, s.material);
    // Blends are colour's: material composites normally (R8).
    const inMat = (mode: number): number => (mat === undefined ? mode : 0);
    const both = (at: Here, mode: { mode: number; erase: boolean; brushMode: number }): void => {
      if (s.fill !== undefined && fill !== undefined) this.#draw({ shape: fill, ...t, paint: paintRec(s.fill, { matrix: m, colors: this.#colors }), mode: inMat(mode.mode), erase: mode.erase, mat }, at);
      if (s.stroke !== undefined && stroke !== undefined) this.#draw({ shape: stroke, ...t, paint: paintRec(s.stroke, { matrix: m, colors: this.#colors }), mode: inMat(mode.mode), erase: mode.erase, mat }, at);
      if (s.brush !== undefined) this.#brushed(n, { here: at, mode: inMat(mode.brushMode), erase: mode.erase, mat });
    };
    const bevel = here.mat?.layer === 0 ? bevelOf(materialOf(s.material, here.mat), { x: Math.hypot(m[0], m[1]), y: Math.hypot(m[2], m[3]) }) : undefined;
    if (s.effects === undefined && bevel === undefined) {
      both(here, { mode: modeOf(s.blend), erase: s.erase, brushMode: modeOf(s.brush?.blend ?? "normal") });
      return;
    }
    const job = this.#job(n.call, { effects: s.effects, paper: s.effectsPaper, here, body: (inner) => both(inner, { mode: 0, erase: false, brushMode: modeOf(s.brush?.own ?? "normal") }), src: n });
    if (bevel !== undefined) {
      // The rim's blur reaches past the shape; its normals are kept only under the shape's coverage.
      job.bevel = bevel;
    }
    this.#layer({ job, mask: undefined, opacity: 1, mode: inMat(modeOf(s.blend)), erase: s.erase }, here);
  }

  #brushed(n: ShapeNode, a: { here: Here; mode: number; erase: boolean; mat: Rgba | undefined }): void {
    const { here } = a;
    const t0 = performance.now();
    const under = this.#pickup(n, here);
    const d = this.#sources.brushed(n, () => brushDraw(n, { frame: this.#brush, matrix: here.matrix, visible: here.visible, under }));
    this.#brushMs += performance.now() - t0;
    if (d === undefined) return;
    const box = clipBox(here.clip, d.box);
    if (isEmpty(box)) return;
    // A smudge moves colour, not material (R8).
    if (d.k === "smear") {
      if (a.mat === undefined) here.job.items.push({ ...d, box, mode: 0, erase: false, clip: here.clip });
    }
    else here.job.items.push({ ...d, box, mode: a.mode, erase: a.erase, clip: here.clip, mat: a.mat, node: a.mat === undefined ? n : undefined });
  }

  /** Stroke `n`'s under colour when it asks for pickup; then `n` joins the scope's sources if it leaves paint. Before any visibility test, so every tile of a picture agrees. */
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
        const paint = paintRec(halo && n.halo !== undefined ? n.halo.paint : n.fill, { matrix: here.matrix, colors: this.#colors });
        const quads = lineQuads(n, { line, halo, matrix: here.matrix, glyphs: this.#glyphs, visible: pad(here.visible, 2) });
        if (paint === undefined || quads.length === 0) continue;
        const box = clipBox(here.clip, quads.reduce((b, q) => union(b, q.box), EMPTY));
        if (!isEmpty(box)) here.job.items.push({ k: "glyphs", quads, paint, box, mode, erase: n.erase, clip: here.clip, mat });
      }
    }
  }

  /** R7: replay the picture under the current transform plus (x, y), into its own layer; `background` inside fills its box. */
  #place(n: PlaceNode, here: Here): void {
    // Draft 2.6: every placement's device translation snaps to whole device pixels (rotation and scale unchanged).
    const u = mul(here.matrix, [1, 0, 0, 1, n.x, n.y]);
    const m: Mat = [u[0], u[1], u[2], u[3], Math.round(u[4]), Math.round(u[5])];
    if (invert(m) === undefined) return;
    const v = n.picture;
    // Outside a lit group a picture draws in kept tiles or a turned layer (place-pictures.ts); inside one its lights and materials join the group's.
    if (v.kind === "picture" && here.lights === undefined && here.mat === undefined) {
      // Left-over nodes of a meshed picture (text, complex fills) lower onto its target under its placement.
      const lower: LowerLeft = (nodes, at) => this.#nodes(nodes, { ...here, job: at.job, clip: null, visible: at.visible, matrix: at.m, ground: fillRings(rectOf(at.version), at.m), groundMatrix: at.m, top: false, pickup: new PickupIndex(), source: true });
      if (here.top && this.#meshes?.place(n, { version: v, m, here, lower }) === true) return;
      this.#pictures.place(n, { version: v, m, here });
      return;
    }
    const ground = fillRings(rectOf(v), m);
    // R8: the placement's material for the picture's shapes that have none.
    const mat = here.mat === undefined ? undefined : { ...here.mat, fallback: n.material ?? here.mat.fallback };
    const job = this.#job(`place ${v.kind} "${v.key}"`, {
      effects: undefined,
      here: { ...here, matrix: m, ground, groundMatrix: m, mat, top: false, pickup: here.mat === undefined ? new PickupIndex() : undefined, source: true },
      body: (inner) => {
        if (v.kind === "picture") this.#nodes(v.children, inner);
        else this.#draw({ shape: linShape(fillRings({ kind: "rect", x: 0, y: 0, w: v.width, h: v.height }, m)), tx: 0, ty: 0, paint: imageRec(v, m), mode: 0, erase: false, mat: this.#matColor(inner, undefined) }, inner);
      },
    });
    // A material layer holds material values, not colours: no tint or multiply there.
    const colour = (css: string | undefined): Rgba | undefined => (mat === undefined && css !== undefined ? this.#colors(css) : undefined);
    this.#layer({ job, mask: undefined, opacity: n.opacity, mode: mat === undefined ? modeOf(n.blend) : 0, erase: n.erase, tint: colour(n.tint), multiply: colour(n.multiply) }, here);
  }

  /** A shape's fill or stroke (linear rings moved by tx, ty), cut to where it can be seen; nothing when it cannot be. */
  #draw(d: { shape: LinShape; tx: number; ty: number; paint: PaintRec | undefined; mode: number; erase: boolean; mat?: Rgba | undefined }, here: Here): void {
    if (d.paint === undefined) return;
    const p = placePiece(d.shape, { tx: d.tx, ty: d.ty, cut: cutOf(here.visible) });
    if (p === undefined) return;
    const box = clipBox(here.clip, p.box);
    if (isEmpty(box)) return;
    here.job.items.push({ k: "shape", piece: p, paint: d.paint, box, mode: d.mode, erase: d.erase, clip: here.clip, mat: d.mat });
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
      ? { rings: [], piece: cov.piece, parent, depth, box: cov.piece === undefined ? EMPTY : clipBox(parent, cov.piece.box) }
      : { rings: cov.rings, piece: undefined, parent, depth, box: clipBox(parent, boundsOf(cov.rings)) };
    if (!isEmpty(c.box)) here.job.clips.push(this.#sources.clip(c));
    return c;
  }
}
