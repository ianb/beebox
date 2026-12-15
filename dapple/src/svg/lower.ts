// A resolved Scene (scene/nodes.ts) as SVG elements: the second reader of a
// scene, beside gpu/lower.ts. It follows the lowering contract (RENDERER.md,
// R1–R9) and reports omissions once per kind.
//
// Isolation is the delicate part. In SVG an element with `clip-path`, `mask`,
// `opacity` or `filter` composites as an isolated group, while dapple's `clip`
// (R4) and `at` (R3) are not isolated: a blend inside them reads the target.
// So a clip goes on a <g> only when nothing inside it blends with what is
// below; otherwise it moves onto each element inside (a clipPath per element,
// chained for nested clips). Symbols (R7), groups (R5) and both parts of a
// mask (R6) are isolated, as the contract says.
//
// The plan is history/2026-12-12-svg-plan.md at the repository root.
import type { Effects } from "../core/compose.js";
import type { PaperSettings, PixelsVersion, SymbolVersion, Geom, GroupNode, Mat, UseNode, Scene, SceneNode, ShapeNode, TextNode } from "../scene/nodes.js";
import { needsShapeLayer } from "../scene/nodes.js";
import { geomKey, keyOf } from "../scene/hash.js";
import { IDENTITY, invert, mul } from "../scene/mat.js";
import { geomBox, inkBox, transformed, versionBox, versionRect } from "../scene/bounds.js";
import { EMPTY, isEmpty, union } from "../scene/box.js";
import type { Rgba } from "../scene/colors.js";
import { Defs, regionOf } from "./defs.js";
import type { Attrs, El } from "./el.js";
import { blendCss, unsupportedBrush, unsupportedMessage, type UnsupportedKind } from "./coverage.js";
import { Eraser } from "./erase.js";
import { brushMark } from "./brush.js";
import { countEls, coverEl, el, fontAttrs, isIdentity, LAYER, matAttr, named, num, style } from "./el.js";
import { geomEl, snapped } from "./geometry.js";
import { effectsFilter } from "./effects.js";

export type { El } from "./el.js";
export { pathData } from "./geometry.js";

export interface SvgDeps {
  readonly metadata?: { title?: string; description?: string } | undefined;
  /** Parses a CSS color to sRGB 0..1 (`scene/colors.ts`); dapple's perceptual colors come out as the GPU draws them. */
  readonly colors: (css: string) => Rgba;
  /** A `pixels` version as a PNG data URI. */
  readonly png: (v: PixelsVersion) => string;
  /** Element ids start with this (several SVGs on one page must not share ids). Default "d". */
  readonly prefix?: string;
  /** Device pixels per canvas pixel, for paper and R7's whole-pixel placements. Default 1. */
  readonly ratio?: number;
  /** Where the figure made a node (`file:line`), for unsupported features; headless runs record it. */
  readonly site?: (n: SceneNode) => string | undefined;
}

export interface SvgResult {
  readonly root: El;
  /** What was unsupported, one line per kind. */
  readonly unsupported: readonly string[];
  readonly unsupportedKinds: readonly UnsupportedKind[];
  /** Elements written, defs included. */
  readonly elements: number;
}

/** A clip waiting to be applied to the elements inside it: its shapes, in the coordinates of `m`. */
interface PendingClip {
  readonly shapes: readonly Geom[];
  readonly m: Mat;
  /** The shapes as a string: with the matrix, the clipPath's key, so the same clip is found again in a later frame. */
  readonly key: string;
}

const pending = (shapes: readonly Geom[], m: Mat): PendingClip => ({ shapes, m, key: shapes.map(geomKey).join("") });

/** Where the walk is. */
export interface Here {
  /** The transform from the current definition's root: the canvas, or a symbol's own coordinates. */
  readonly m: Mat;
  /** What `background` fills: the canvas, or the symbol's box. */
  readonly box: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  /** Clips not yet applied, moved onto the elements inside them. */
  readonly clips: readonly PendingClip[];
  /** In the scene itself (not a symbol's definition): `m` is the transform from the canvas. */
  readonly top: boolean;
}

/** Backgrounds undo the enclosing transform, including any at scopes inside the queried nodes. */
function localInk(nodes: readonly SceneNode[], { m, box: b }: Here) {
  return inkBox(nodes, transformed(invert(m) ?? IDENTITY, { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h }));
}

/** Elements that are one outline: painted at most twice, a fill and then a stroke. */
const OUTLINES = new Set(["rect", "circle", "ellipse", "line", "polyline", "polygon", "path"]);

/**
 * Whether `kids` is one element that paints once: an outline with a fill or a stroke, not both. Nothing of it lies
 * under anything else of it, so a clip edge has nothing to show through.
 */
function paintsOnce(kids: readonly El[]): boolean {
  const [k] = kids;
  if (kids.length !== 1 || k === undefined || !OUTLINES.has(k.tag)) return false;
  const paints = (v: string | undefined, unset: boolean): boolean => (v === undefined ? unset : v !== "none");
  return !(paints(k.attrs["fill"], true) && paints(k.attrs["stroke"], false));
}

const isolated = (children: El[]): El => el("g", { style: "isolation:isolate" }, children);

/**
 * The walk. A static SVG makes one for its scene; a live SVG keeps one across frames (browser/scene/live-svg.ts), so its
 * definitions, which every frame finds again by key, are made once.
 */
export class Lowering {
  readonly defs: Defs;
  readonly #d: SvgDeps;
  #ratio: number;
  /** Each kind unsupported, with where the figure first made one. */
  readonly #unsupported = new Map<UnsupportedKind, string | undefined>();
  readonly #reading = new WeakMap<SceneNode, boolean>();

  constructor(d: SvgDeps) {
    this.defs = new Defs({ prefix: d.prefix ?? "d", colors: d.colors });
    this.#d = d;
    this.#ratio = d.ratio ?? 1;
  }

  /** A symbol definition may itself refer to a ratio-dependent paper filter. */
  clear(ratio?: number): void {
    this.#ratio = ratio ?? this.#ratio;
    this.defs.clear();
  }

  get ratio(): number {
    return this.#ratio;
  }

  /** The scene's body (its definitions go to `defs`), in canvas coordinates. */
  body(scene: Scene): El[] {
    return this.nodes(scene.children, { m: IDENTITY, box: { x: 0, y: 0, w: scene.width, h: scene.height }, clips: [], top: true });
  }

  get unsupportedKinds() { return [...this.#unsupported.keys()]; }

  get unsupported(): string[] {
    return [...this.#unsupported].map(([k, site]) => `${unsupportedMessage(k)}${site === undefined ? "" : ` (first at ${site})`} (docs/svg.md)`);
  }

  #unsupportedFeature(kind: UnsupportedKind, n: SceneNode): void {
    if (!this.#unsupported.has(kind)) this.#unsupported.set(kind, this.#d.site?.(n));
  }

  /** Whether drawing `n` reads what is below it inside the nearest isolated group: a blend other than normal, or erase. */
  #reads(n: SceneNode): boolean {
    const known = this.#reading.get(n);
    if (known !== undefined) return known;
    let r = false;
    if (n.kind === "shape") r = n.style.blend !== "normal" || (n.style.brush?.blend ?? "normal") !== "normal" || n.style.erase;
    else if (n.kind === "text" || n.kind === "use") r = n.blend !== "normal" || n.erase;
    else if (n.kind === "group") r = n.blend !== "normal";
    else if (n.kind === "at" || n.kind === "clip") r = n.children.some((c) => this.#reads(c));
    this.#reading.set(n, r);
    return r;
  }

  /**
   * `e` cut by the pending clips: one clipPath per clip, chained, each moved into `e`'s user space, which is `here.m`
   * composed with `e`'s own `transform` (a caller with one passes that `m`).
   */
  #clipped(e: El, here: Here): El {
    if (here.clips.length === 0) return e;
    const inv = invert(here.m);
    if (inv === undefined) return e;
    let outer: string | undefined;
    for (const c of here.clips) {
      const rel = mul(inv, c.m);
      const within = outer;
      outer = this.defs.keyed(`c|${c.key}|${rel.join(",")}|${within ?? ""}`, "c", (id) => {
        const t: Attrs = isIdentity(rel) ? {} : { transform: matAttr(rel) };
        const shapes = c.shapes.map((g) => geomEl(g, "clip-rule")).map((s) => ({ ...s, attrs: { ...s.attrs, ...t } }));
        return el("clipPath", { id, clipPathUnits: "userSpaceOnUse", ...(within === undefined ? {} : { "clip-path": `url(#${within})` }) }, shapes);
      });
    }
    return { ...e, attrs: { ...e.attrs, "clip-path": `url(#${outer ?? ""})` } };
  }

  readonly #erase = new Eraser();

  nodes(ns: readonly SceneNode[], here: Here): El[] {
    if (!ns.some(n => this.#erase.reads(n))) return ns.flatMap(n => this.#node(n, here));
    return this.#erase.draw(ns, { here, defs: this.defs, box: localInk(ns, here), node: (n, at) => this.#node(n, at), pending });
  }

  #node(n: SceneNode, here: Here): El[] {
    switch (n.kind) {
      case "shape":
        return this.#shape(n, here);
      case "background": {
        // The whole canvas (or symbol box), whatever the transforms around it.
        const inv = invert(here.m);
        const b = here.box;
        const r = el("rect", { x: num(b.x), y: num(b.y), width: num(b.w), height: num(b.h), ...this.defs.paint(n.paint, "fill"), ...(inv === undefined || isIdentity(inv) ? {} : { transform: matAttr(inv) }) });
        // Its own transform undoes `here.m`: its user space is the definition's root.
        return [this.#clipped(r, { ...here, m: inv === undefined ? here.m : IDENTITY })];
      }
      case "at": {
        const kids = this.nodes(n.children, { ...here, m: mul(here.m, n.matrix) });
        return kids.length === 0 ? [] : [el("g", { transform: matAttr(n.matrix), ...named(n.name) }, kids)];
      }
      case "clip":
        return this.#clip(n, here);
      case "group":
        return this.#group(n, here);
      case "mask": {
        // Nothing shows outside what the mask art draws, so its box is the mask's region.
        const box = localInk(n.mask, here);
        if (box === null) return [];
        // R6 masks by alpha; SVG's default is luminance, which would hide everything under black mask art.
        const art = isolated(this.nodes(n.mask, { ...here, clips: [] }));
        const region = regionOf(box);
        const id = this.defs.keyed(`m|${keyOf(region)}|${keyOf(art)}`, "m", (mid) => el("mask", { id: mid, "mask-type": "alpha", maskUnits: "userSpaceOnUse", ...region }, [art]));
        return [this.#clipped(el("g", { mask: `url(#${id})` }, [isolated(this.nodes(n.body, { ...here, clips: [] }))]), here)];
      }
      case "text":
        return this.#text(n, here);
      case "use":
        return this.#place(n, here);
      case "light":
        this.#unsupportedFeature("lighting", n);
        return [];
      case "debug":
        return [];
    }
  }

  #clip(n: { readonly shapes: readonly Geom[]; readonly children: readonly SceneNode[] }, here: Here): El[] {
    const children = n.children;
    const clip = pending(n.shapes, here.m);
    if (children.some((c) => this.#reads(c))) return this.nodes(children, { ...here, clips: [...here.clips, clip] });
    const kids = this.nodes(children, { ...here, clips: [] });
    if (kids.length === 0) return [];
    const at = { ...here, clips: [...here.clips, clip] };
    // One element painted once has nothing under it to show.
    if (paintsOnce(kids)) return [this.#clipped(el("g", {}, kids), at)];
    // Chrome clips each child of a clipped <g> on its own, so where an antialiased clip edge crosses opaque
    // shapes drawn over one another the lower ones show through (conflation: the map's tile seams). An opacity
    // just under 1 makes the <g> one layer, cut once; 0.9999 of an 8-bit alpha rounds back to the same value.
    // The layer's first child covers the clip and draws nothing, which keeps the layer out of Chrome's compositor
    // (el.ts, `coverEl`).
    const box = n.shapes.map(geomBox).reduce(union, EMPTY);
    const cover = isEmpty(box) || ![box.x0, box.y0, box.x1, box.y1].every(Number.isFinite) ? [] : [coverEl(box)];
    return [this.#clipped(el("g", { opacity: LAYER }, [...cover, ...kids]), at)];
  }

  #stroke(s: ShapeNode["style"]): Attrs {
    if (s.brush !== undefined) return {};
    if (s.stroke === undefined || s.strokeWidth <= 0) return {};
    return {
      ...this.defs.paint(s.stroke, "stroke"),
      "stroke-width": num(s.strokeWidth),
      ...(s.strokeLinecap === "butt" ? {} : { "stroke-linecap": s.strokeLinecap }),
      ...(s.strokeLinejoin === "miter" ? {} : { "stroke-linejoin": s.strokeLinejoin }),
      ...(s.strokeLinejoin === "miter" && s.strokeMiterlimit !== 4 ? { "stroke-miterlimit": num(s.strokeMiterlimit) } : {}),
      ...(s.strokeDasharray === undefined ? {} : { "stroke-dasharray": s.strokeDasharray.map(num).join(" "), ...(s.strokeDashoffset === 0 ? {} : { "stroke-dashoffset": num(s.strokeDashoffset) }) }),
    };
  }

  #shape(n: ShapeNode, here: Here): El[] {
    const s = n.style;
    if (s.brush !== undefined && s.stroke !== undefined && s.strokeWidth > 0) return this.#brushed(n, here);
    const opacity: Attrs = s.opacity < 1 ? { opacity: num(s.opacity) } : {};
    const stroke = this.#stroke(s);
    const stroked = Object.keys(stroke).length > 0;
    if (s.fill === undefined && !stroked) return [];
    const fill: Attrs = s.fill === undefined ? { fill: "none" } : this.defs.paint(s.fill, "fill");
    const geom = geomEl(n.geom);
    const blend = blendCss(s.blend);
    const at = (a: Attrs): El => this.#clipped(el(geom.tag, { ...geom.attrs, ...named(n.name), ...a }), here);
    // R1: with a blend, the fill and then the stroke each blend with what is below.
    if (blend !== undefined && s.fill !== undefined && stroked && !needsShapeLayer(s)) {
      return [at({ ...fill, style: `mix-blend-mode:${blend}` }), at({ fill: "none", ...stroke, style: `mix-blend-mode:${blend}` })];
    }
    // R2: a shape with effects is one layer (its fill and stroke together), composited once with its blend.
    if (s.effects !== undefined) {
      const fx = this.#effects(s.effects, s.effectsPaper, [n], n, here);
      return [this.#clipped(el("g", { ...opacity, ...fx, style: style({ isolation: "isolate", "mix-blend-mode": blend }) }, [el(geom.tag, { ...geom.attrs, ...named(n.name), ...fill, ...stroke })]), here)];
    }
    return [at({ ...opacity, ...fill, ...stroke, ...(blend === undefined ? {} : { style: `mix-blend-mode:${blend}` }) })];
  }

  #brushed(n: ShapeNode, here: Here): El[] {
    const s = n.style;
    const stroke = s.brush;
    if (!stroke) return [];
    const missing = unsupportedBrush(stroke.brush);
    const kids: El[] = [];
    const layered = needsShapeLayer(s);
    const opacity: Attrs = s.opacity < 1 ? { opacity: num(s.opacity) } : {};
    if (s.fill !== undefined) {
      const g = geomEl(n.geom);
      kids.push(el(g.tag, { ...g.attrs, ...this.defs.paint(s.fill, "fill"),
        style: style({ "mix-blend-mode": layered ? undefined : blendCss(s.blend) }) }));
    }
    if (missing) this.#unsupportedFeature(missing, n);
    else if (s.stroke && s.strokeWidth > 0) {
      const mark = brushMark(n, { defs: this.defs, deps: this.#d, ratio: this.#ratio, matrix: here.m });
      if (mark) kids.push({ ...mark, attrs: { ...mark.attrs, style: style({ "mix-blend-mode": blendCss(layered ? stroke.own : stroke.blend) }) } });
    }
    const filter = this.#effects(s.effects, s.effectsPaper, [n], n, here);
    if (kids.length === 0) return [];
    if (layered) return [this.#clipped(el("g", { ...named(n.name), ...opacity, ...filter,
      style: style({ isolation: "isolate", "mix-blend-mode": blendCss(s.blend) }) }, kids), here)];
    return [el("g", named(n.name), kids.map(k => this.#clipped(k, here)))];
  }

  #group(n: GroupNode, here: Here): El[] {
    if (n.lighting !== undefined) this.#unsupportedFeature("lighting", n);
    const fx = this.#effects(n.effects, n.paper, n.children, n, here);
    const kids = this.nodes(n.children, { ...here, clips: [] });
    if (kids.length === 0 || n.opacity <= 0) return [];
    const g = el("g", { ...named(n.name), ...(n.opacity < 1 ? { opacity: num(n.opacity) } : {}), ...fx, style: style({ isolation: "isolate", "mix-blend-mode": blendCss(n.blend) }) }, kids);
    // R5: the group's own clip cuts its finished layer before opacity and blend. It joins the chain of outer clips
    // on the same <g> (in the same coordinates), so no wrapper isolates the group's blend from what is below.
    const own: readonly PendingClip[] = n.clip === undefined ? [] : [pending(n.clip, here.m)];
    return [this.#clipped(g, { ...here, clips: [...here.clips, ...own] })];
  }

  /** The filter attribute for `effects` on `drawn` (svg/effects.ts); an effect SVG cannot draw is unsupported, once a kind. */
  #effects(...[effects, paper, drawn, n, here]: [Effects | undefined, PaperSettings | undefined, readonly SceneNode[], SceneNode, Here]): Attrs {
    if (effects === undefined) return {};
    const fx = effectsFilter(this.defs, { effects, paper, ratio: this.#ratio, box: localInk(drawn, here), png: this.#d.png });
    for (const kind of fx.unsupported) this.#unsupportedFeature(kind, n);
    return fx.id === undefined ? {} : { filter: `url(#${fx.id})` };
  }

  #text(n: TextNode, here: Here): El[] {
    const first = n.lines[0];
    if (first === undefined) return [];
    // Each line's alphabetic baseline: `baselineY` is line 0's; the lines keep their recorded spacing.
    const base = (y: number): number => n.baselineY + (y - first.y);
    const spans: El[] =
      n.runs === undefined
        ? n.lines.filter((l) => l.glyphs.length > 0).map((l) => el("tspan", { x: l.xs.map(num).join(" "), y: num(base(l.y)) }, [l.glyphs.join("")]))
        : n.runs
            .filter((r) => r.to > r.from)
            .map((r) => el("tspan", { x: first.xs.slice(r.from, r.to).map(num).join(" "), y: num(base(first.y) + r.dy), ...fontAttrs(n.fontFamily, r) }, [first.glyphs.slice(r.from, r.to).join("")]));
    if (spans.length === 0) return [];
    // A halo is a band around the letters, under them: a round-joined stroke painted first (gpu/glyphs.ts).
    const halo: Attrs = n.halo === undefined ? {} : { ...this.defs.paint(n.halo.paint, "stroke"), "stroke-width": num(n.halo.width), "stroke-linejoin": "round", "paint-order": "stroke" };
    const t = el("text", { ...named(n.name), ...fontAttrs(n.fontFamily, n), ...(n.fill === undefined ? { fill: "none" } : this.defs.paint(n.fill, "fill")), ...halo, style: style({ "white-space": "pre", "mix-blend-mode": blendCss(n.blend) }) }, spans);
    return [this.#clipped(t, here)];
  }

  /** A symbol or pixels version's definition, made once: an isolated group (R7), or an image. */
  #symbol(v: SymbolVersion | PixelsVersion): string {
    return this.defs.keyed(v, "p", (id) => {
      if (v.kind === "pixels") return el("image", { id, width: num(v.width), height: num(v.height), preserveAspectRatio: "none", href: this.#d.png(v) });
      const kids = this.nodes(v.children, { m: IDENTITY, box: { x: v.x, y: v.y, w: v.width, h: v.height }, clips: [], top: false });
      return el("g", { id, style: "isolation:isolate", "data-symbol": v.key }, kids);
    });
  }

  #place(n: UseNode, here: Here): El[] {
    if (n.opacity <= 0) return [];
    const id = this.#symbol(n.symbol);
    const filter = this.defs.recolor(n.multiply, n.tint, regionOf(versionBox(n.symbol) ?? versionRect(n.symbol)));
    // R7: a placement's device translation rounds to whole pixels (scene/mat.ts snapPlacement). Only where the
    // transform from the canvas is known: in the scene itself, not inside a symbol, whose one definition serves
    // every placement of it.
    const [x, y] = here.top && n.fitted !== true ? snapped(here.m, n, this.#ratio) : [n.x, n.y];
    const use = el("use", {
      href: `#${id}`,
      ...named(n.name),
      ...(x === 0 && y === 0 ? {} : { transform: `translate(${num(x)} ${num(y)})` }),
      ...(n.opacity < 1 ? { opacity: num(n.opacity) } : {}),
      ...(filter === undefined ? {} : { filter: `url(#${filter})` }),
      style: style({ "mix-blend-mode": blendCss(n.blend) }),
    });
    // The <use>'s translate is part of its user space, where its clips are drawn.
    return [this.#clipped(use, { ...here, m: mul(here.m, [1, 0, 0, 1, x, y]) })];
  }
}

/** The scene as an <svg> element, `width` × `height` canvas pixels. */
export function lowerScene(scene: Scene, d: SvgDeps): SvgResult {
  const l = new Lowering(d);
  const body = l.body(scene);
  const size = { width: num(scene.width), height: num(scene.height) };
  const made = l.defs.take();
  const defs = made.length === 0 ? [] : [el("defs", {}, made)];
  const meta: El[] = [];
  if (d.metadata?.title) meta.push(el("title", {}, [d.metadata.title]));
  if (d.metadata?.description) meta.push(el("desc", {}, [d.metadata.description]));
  const root = el("svg", { role: "img", xmlns: "http://www.w3.org/2000/svg", ...size, viewBox: `0 0 ${size.width} ${size.height}` }, [...meta, ...defs, ...body]);
  return { root, unsupported: l.unsupported, unsupportedKinds: l.unsupportedKinds, elements: countEls(root) };
}
