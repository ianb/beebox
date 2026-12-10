// The resolve walk: one pass over a returned tree, after `draw` returns (or a
// picture body records), for what needs a node's ancestors: the transform,
// the paper scope, the lit groups around it, mask artwork, and the canvas or
// picture box. It runs the effects-scale check, the light warnings, testing
// mode's off-canvas and text checks, the faint-mark sites and the
// placement-scale and picture-paper hints, lays `keepInside` text out under
// its transform, gives brushed strokes and effects the paper of their scope,
// and replaces each paper scope with its children. A node comes back as it was
// unless one of these changed it; a container whose children changed comes
// back as a copy. Warnings name the line each node's
// call kept (testing mode); an error names the node path too.
import { SketchUsageError } from "../../core/errors.js";
import type { TextBounds, TextBox, TextOptions, TextRun } from "../../core/paint.js";
import type { TextMeasurer } from "../../core/text/measure.js";
import type { CallSite } from "../call-site.js";
import { UnsupportedCallError } from "../errors.js";
import { axisMap, axisScales, mul, roundBlur } from "../mat.js";
import type { Effects } from "../../core/tea.js";
import type { Mat, PaperSettings, SceneNode, ShapeNode, TextNode } from "../nodes.js";
import { holdsName, nameOf } from "../hit/walk.js";
import { nodeName, versionName } from "../outline/describe.js";
import type { Audit } from "./audit.js";
import type { HtmlCollector } from "./html.js";
import { hasOpenLight, lightWarning, noLightWarning } from "./light.js";
import type { RecorderNotes } from "./notes/record.js";
import { recordText } from "./text.js";
import { sameData } from "./pictures.js";

/** Where the walk is: the transform to canvas (or body) coordinates, the box text keeps inside, the picture body's name for messages, lit groups open around it, and mask artwork. */
export interface ResolveContext {
  readonly matrix: Mat;
  /** Undefined inside a self-sizing picture's body. */
  readonly size: { readonly width: number; readonly height: number } | undefined;
  readonly picture: string | undefined;
  readonly lit: number;
  readonly inMask: boolean;
  /** The paper of the nearest `v.paper` scope, or the picture's own. */
  readonly paper: PaperSettings;
  /** Inside a `v.paper` scope (in this frame or body). */
  readonly scoped?: boolean;
}

/** What a text call kept for the walk: its bounds as laid out at the call, whether it is unboxed or an `overlay`, and for `keepInside` its inputs, copied. */
export interface TextFacts {
  readonly bounds: TextBounds;
  readonly unboxed: boolean;
  readonly overlay: boolean;
  readonly keep: { readonly content: string | readonly TextRun[]; readonly box: TextBox; readonly options: TextOptions } | undefined;
}

/** What the recorder lends the walk. `sites` and `audit` are present in testing mode only. */
export interface ResolveDeps {
  readonly notes: RecorderNotes;
  readonly audit: Audit | undefined;
  readonly text: TextMeasurer | undefined;
  readonly texts: WeakMap<TextNode, TextFacts>;
  /** Each paper scope's paper; the scope is an identity `at` node, replaced by its children. */
  readonly papers: WeakMap<SceneNode, PaperSettings>;
  readonly sites: () => WeakMap<SceneNode, CallSite> | undefined;
  /** HTML nodes (`v.popup`, `v.buttons`): gathered with their canvas anchor and left out of the scene (html.ts). */
  readonly html: HtmlCollector;
}

const NO_SITE: CallSite = { line: undefined };

/** Whether resolved nodes hold a brushed stroke, a shape with effects or a group with effects that draws on `paper`. */
function readsPaper(nodes: readonly SceneNode[], paper: PaperSettings): boolean {
  return nodes.some((n) => {
    switch (n.kind) {
      case "shape": {
        const { brush, effectsPaper } = n.style;
        return (brush !== undefined && sameData(brush.paper, paper)) || (effectsPaper !== undefined && sameData(effectsPaper, paper));
      }
      case "group":
        return (n.effects !== undefined && sameData(n.paper, paper)) || readsPaper(n.children, paper);
      case "at":
      case "clip":
        return readsPaper(n.children, paper);
      case "mask":
        return readsPaper(n.mask, paper) || readsPaper(n.body, paper);
      case "place":
      case "text":
      case "light":
      case "background":
      case "debug":
        return false;
    }
  });
}

/** `n` with `paper` for its brushed stroke and its effects, or `n` when it reads no paper or has it already. */
function withPaper(n: ShapeNode, paper: PaperSettings): ShapeNode {
  const { brush, effectsPaper } = n.style;
  const brushOld = brush !== undefined && !sameData(brush.paper, paper);
  const effectsOld = effectsPaper !== undefined && !sameData(effectsPaper, paper);
  if (!brushOld && !effectsOld) return n;
  return { ...n, style: { ...n.style, brush: brushOld ? { ...brush, paper } : brush, effectsPaper: effectsOld ? paper : effectsPaper } };
}

export class Resolver {
  readonly #d: ResolveDeps;
  /** The containers open around the current node, for an error's node path. */
  readonly #open: { readonly n: SceneNode; readonly index: number; readonly name?: string }[] = [];

  constructor(deps: ResolveDeps) {
    this.#d = deps;
  }

  /** `nodes` resolved under `ctx`: the same array when no node changed. */
  resolve(nodes: readonly SceneNode[], ctx: ResolveContext): readonly SceneNode[] {
    let out: SceneNode[] | undefined;
    for (let i = 0; i < nodes.length; i++) {
      const n = nodes[i];
      if (n === undefined) continue;
      if (this.#d.html.collect(n, ctx)) {
        // An HTML node sits over the canvas: gathered, not drawn.
        out ??= nodes.slice(0, i);
        continue;
      }
      const paper = this.#d.papers.get(n);
      if (paper !== undefined && n.kind === "at") {
        // A paper scope has no layer and no transform: its children take its place.
        out ??= nodes.slice(0, i);
        out.push(...this.#inside(n, { index: i + 1, nodes: n.children, ctx: { ...ctx, paper, scoped: true }, name: "paper" }));
        continue;
      }
      const r = this.#node(n, { index: i + 1, ctx });
      if (r !== n) this.#d.sites()?.set(r, this.#site(n) ?? NO_SITE);
      if (r !== n && out === undefined) out = nodes.slice(0, i);
      out?.push(r);
    }
    return out ?? nodes;
  }

  #site(n: SceneNode): CallSite | undefined {
    return this.#d.sites()?.get(n);
  }

  /** The children of container `n` (sibling `index`) resolved under `ctx`, with `n` on the node path. */
  #inside(n: SceneNode, a: { index: number; nodes: readonly SceneNode[]; ctx: ResolveContext; name?: string }): readonly SceneNode[] {
    this.#open.push(a.name === undefined ? { n, index: a.index } : { n, index: a.index, name: a.name });
    try {
      return this.resolve(a.nodes, a.ctx);
    } finally {
      this.#open.pop();
    }
  }

  /**
   * The effects-scale check for `n`'s effects under `matrix`. Its error names
   * the node path; in testing mode it carries the stack of the call that made
   * `n`, so the transcript lists the sketch's lines as for an error at the call.
   */
  #axes(n: SceneNode, a: { index: number; matrix: Mat; call: string; picture: string | undefined; effects: Effects }): void {
    const names = (): string => {
      const all = [...this.#open, { n, index: a.index, name: undefined }].map((o) => (o.name === undefined ? nodeName(o.n, o.index) : `${o.name} #${o.index}`));
      // In a picture body the path starts at the picture: two pictures can hold the same nodes.
      return (a.picture === undefined ? all : [a.picture, ...all]).join(" > ");
    };
    const stack = this.#site(n)?.stack;
    // Two radii in a picture body: a turned placement draws the body's blur on the canonical path and lowers it under the turn on the exact one.
    const twoRadii = a.effects.blur !== undefined && roundBlur(a.effects.blur) === undefined;
    if (twoRadii && a.picture !== undefined) {
      const refused = new SketchUsageError({ detail: `${a.call}: a blur with two radii cannot be inside a picture (${names()}): a placement may turn it; blur the placed picture with a group instead` });
      if (stack !== undefined) refused.stack = [`${refused.name}: ${refused.message}`, ...stack.split("\n").slice(1)].join("\n");
      throw refused;
    }
    try {
      axisScales(a.matrix, a.call);
      if (twoRadii) axisMap(a.matrix, a.call);
    } catch (error: unknown) {
      if (!(error instanceof UnsupportedCallError)) throw error;
      const pathed = new UnsupportedCallError({ call: error.call, ...(error.detail === undefined ? {} : { detail: error.detail }), at: names() });
      if (stack !== undefined) pathed.stack = [`${pathed.name}: ${pathed.message}`, ...stack.split("\n").slice(1)].join("\n");
      throw pathed;
    }
  }

  /** A `hitPad` with no name on, around or inside its drawing takes no hits: warn once per call site. A picture body is skipped, since a placement may name it. */
  #unusedPad(n: SceneNode, ctx: ResolveContext): void {
    if (!("hitPad" in n) || n.hitPad === 0 || ctx.picture !== undefined || holdsName(n) || this.#open.some((o) => nameOf(o.n) !== undefined)) return;
    const line = this.#site(n)?.line;
    this.#d.notes.warnAt(`hitPad ${line ?? ""}`, { message: "hitPad on a drawing with no name around it takes no hits; give it or a scope around it a name", line });
  }

  /** Where a light here does nothing (R8): mask artwork, or outside any lit group outside a picture body (a body may be placed lit). */
  #unlit(ctx: ResolveContext): "mask" | "unlit" | undefined {
    return ctx.inMask ? "mask" : ctx.lit === 0 && ctx.picture === undefined ? "unlit" : undefined;
  }

  #node(n: SceneNode, a: { index: number; ctx: ResolveContext }): SceneNode {
    const { index, ctx } = a;
    this.#unusedPad(n, ctx);
    const audit = this.#d.audit;
    switch (n.kind) {
      case "shape": {
        if (n.style.effects !== undefined) this.#axes(n, { index, matrix: ctx.matrix, call: n.call, picture: ctx.picture, effects: n.style.effects });
        const r = withPaper(n, ctx.paper);
        if (audit !== undefined) {
          const site = this.#site(n);
          audit.shape(r, { seen: !ctx.inMask, site: site ?? NO_SITE, picture: ctx.picture, matrix: ctx.matrix });
          // Checked against the canvas, except in a picture body (placed anywhere) or a mask's artwork.
          if (ctx.picture === undefined && !ctx.inMask) audit.offCanvas.shape(n.call, { geom: n.geom, style: n.style, matrix: ctx.matrix, lit: ctx.lit > 0, site });
        }
        return r;
      }
      case "at": {
        const children = this.#inside(n, { index, nodes: n.children, ctx: { ...ctx, matrix: mul(ctx.matrix, n.matrix) } });
        return children === n.children ? n : { ...n, children };
      }
      case "group":
        return this.#group(n, a);
      case "clip": {
        const children = this.#inside(n, { index, nodes: n.children, ctx });
        return children === n.children ? n : { ...n, children };
      }
      case "mask": {
        const mask = this.#inside(n, { index, nodes: n.mask, ctx: { ...ctx, inMask: true } });
        const body = this.#inside(n, { index, nodes: n.body, ctx });
        return mask === n.mask && body === n.body ? n : { ...n, mask, body };
      }
      case "text":
        return this.#text(n, ctx);
      case "place":
        this.#place(n, ctx);
        return n;
      case "light": {
        const unlit = this.#unlit(ctx);
        const rec = n.light;
        if (unlit !== undefined) this.#d.notes.warnAt(`${unlit} light`, { message: lightWarning(unlit, `light ${rec.kind} at (${rec.at.join(",")})`), line: this.#site(n)?.line });
        return n;
      }
      case "background":
      case "debug":
        return n;
    }
  }

  #group(n: Extract<SceneNode, { kind: "group" }>, a: { index: number; ctx: ResolveContext }): SceneNode {
    const { index, ctx } = a;
    if (n.effects !== undefined) this.#axes(n, { index, matrix: ctx.matrix, call: "group", picture: ctx.picture, effects: n.effects });
    const offCanvas = this.#d.audit?.offCanvas;
    const outer = offCanvas?.enter(n.effects, ctx.matrix) ?? 0;
    try {
      const children = this.#inside(n, { index, nodes: n.children, ctx: n.lighting === undefined ? ctx : { ...ctx, lit: ctx.lit + 1 } });
      if (n.lighting !== undefined && !hasOpenLight(children)) this.#d.notes.warnAt(`unlit ${n.name ?? ""}`, { message: noLightWarning(n.name, n.lighting), line: this.#site(n)?.line });
      // A group's wash and paper effects use the paper of the scope around it.
      const paper = sameData(n.paper, ctx.paper) ? n.paper : ctx.paper;
      return children === n.children && paper === n.paper ? n : { ...n, paper, children };
    } finally {
      offCanvas?.leave(outer);
    }
  }

  /** Text: a `keepInside` node is laid out again under its transform and box; testing mode checks it where it lands. */
  #text(n: TextNode, ctx: ResolveContext): TextNode {
    const facts = this.#d.texts.get(n);
    if (facts === undefined) return n;
    let node = n;
    let bounds = facts.bounds;
    const keep = facts.keep;
    if (keep !== undefined && this.#d.text !== undefined) {
      if (ctx.size === undefined) throw new SketchUsageError({ detail: `text with keepInside in the body of ${ctx.picture ?? "a picture"}, which sizes itself from its drawing: there is no box to keep inside; give the picture a width and height` });
      const laid = recordText(keep.content, { box: keep.box, options: keep.options, measurer: this.#d.text, matrix: ctx.matrix, canvas: ctx.size });
      ({ node, bounds } = laid);
    }
    const audit = this.#d.audit;
    if (audit !== undefined) {
      const site = this.#site(n) ?? NO_SITE;
      if (ctx.picture === undefined && !ctx.inMask) audit.offCanvas.text(`text ${JSON.stringify(n.content.slice(0, 24))}`, { bounds, matrix: ctx.matrix, unboxed: facts.unboxed, site });
      audit.text.text(node, { bounds, matrix: ctx.matrix, seen: !ctx.inMask && !facts.overlay, site });
    }
    return node;
  }

  #place(n: Extract<SceneNode, { kind: "place" }>, ctx: ResolveContext): void {
    const v = n.picture;
    const unlit = this.#unlit(ctx);
    const site = this.#site(n);
    if (unlit !== undefined && v.kind === "picture" && hasOpenLight(v.children)) this.#d.notes.warnAt(`${unlit} place ${v.key}`, { message: lightWarning(unlit, `place ${versionName(v)}: its light`), line: site?.line });
    const audit = this.#d.audit;
    if (audit === undefined) return;
    const matrix = mul(ctx.matrix, [1, 0, 0, 1, n.x, n.y]);
    if (v.kind === "picture" && !ctx.inMask) audit.text.placed(v.children, matrix);
    if (ctx.picture === undefined && !ctx.inMask && !(ctx.lit > 0 && (n.material?.castsShadow ?? false) !== false)) audit.offCanvas.place(`place ${versionName(v)}`, { version: v, matrix, site });
    if (ctx.picture === undefined && v.kind === "picture") this.#d.notes.placed(v, { matrix: ctx.matrix, line: site?.line });
    // Only nodes drawn on the picture's own paper: one in a paper scope of the body has the paper its sketch chose.
    if (ctx.scoped === true && v.kind === "picture" && !sameData(v.paper, ctx.paper) && readsPaper(v.children, v.paper)) {
      this.#d.notes.hintAt(`paper ${v.key}`, { message: `picture "${v.key}" keeps its own paper (its paper option, default the default paper) but is placed inside a v.paper scope with other paper; to draw it on that paper, pass the same settings as the picture's paper option`, line: site?.line });
    }
  }
}
