// A live SVG on the page: each frame's scene lowered into <svg> elements that
// are kept, not rebuilt: a stack of layers, the parts that move apart from the
// parts that hold still (svg/layers.ts). Definitions (symbols, gradients, clips, masks,
// filters) are found again by key across frames (svg/defs.ts), so a symbol
// version is built into the DOM once and every later frame refers to it. The
// body (the scene outside symbol definitions: for a map, its placements and
// what moves) is lowered each frame and patched into the DOM element by
// element against the last frame's, so a moving car changes one transform.
// Drop definitions no frame has used for a while (KEEP_FRAMES).
//
// Hit testing and the HTML layer stay dapple's (the runtime's own walk of the
// scene); the <svg> takes no pointer events. history/2026-12-12-svg-plan.md, stage 3; the lowering is svg/lower.ts.
import type { SymbolVersion, PixelsVersion, Scene } from "../../scene/nodes.js";
import { Lowering, type SvgDeps } from "../../svg/lower.js";
import { type El, countEls, num, refsInto } from "../../svg/el.js";
import { blends, coverFollows, Heat, keysOf, layered, listAt, runsOf, sharedLayer, splitPath, type Layers } from "../../svg/layers.js";
import { oversize, Pan, type FigureBox } from "./live-pan.js";

const SVG_NS = "http://www.w3.org/2000/svg";
/** Frames a definition stays in the DOM after the last frame that used it (a toggled layer comes back at once). */
const KEEP_FRAMES = 600;
/** About two seasons of the whole Powderhorn map. A live frame always fits. */
/** How often (in frames) unused definitions are looked for. */
const SWEEP_EVERY = 60;

/** One frame's work. */
export interface LiveFrame {
  /** Lowering the body and the new definitions, in ms. */
  readonly lowerMs: number;
  /** Building new definitions and patching the body in the DOM, in ms. */
  readonly patchMs: number;
  /** Definitions made this frame, and removed this frame. */
  readonly made: number;
  readonly dropped: number;
  /** DOM elements changed in the body: attributes set or removed, text changed, elements added, replaced or removed. */
  readonly changes: number;
  /** The <svg> layers the body is split into (svg/layers.ts). */
  readonly layers: number;
}

/** What the live SVG holds. */
export interface LiveHeld {
  readonly defs: number;
  /** Elements in the body (outside definitions), and in all. */
  readonly bodyElements: number;
  readonly elements: number;
  readonly layers: number;
}

interface Kept {
  readonly node: Element;
  readonly elements: number;
  /** Definitions this one refers to. */
  readonly refs: readonly string[];
  used: number;
}

/** A layer inside the camera with the camera's <g> (its one top-level element) at `transform`. */
function withCamera(...[layer, transform]: [layer: readonly (El | string)[], transform: string]): (El | string)[] {
  return layer.map((e) => (typeof e === "string" ? e : { ...e, attrs: { ...e.attrs, transform } }));
}

function build(e: El | string): Node {
  if (typeof e === "string") return document.createTextNode(e);
  const node = document.createElementNS(SVG_NS, e.tag);
  for (const [k, v] of Object.entries(e.attrs)) if (k !== "xmlns") node.setAttribute(k, v);
  for (const c of e.children) node.append(build(c));
  return node;
}

export class LiveSvg {
  /** The element the layers are stacked in. */
  readonly host: Element;
  readonly #lowering: Lowering;
  readonly #defs: SVGDefsElement;
  /** The stacked <svg>s, bottom first; the first holds the definitions. */
  readonly #layers: SVGSVGElement[] = [];
  /** Each layer's top-level elements last frame. */
  #prev: (El | string)[][] = [];
  readonly #heat = new Heat();
  readonly #kept = new Map<string, Kept>();
  #elements = 0;
  #frame = 0;
  #changes = 0;
  #size = "";
  #bodyElements = 0;
  /** The scene's size and the figure's on the page, for the layers' margin and the pan. */
  #box: FigureBox = { sceneW: 0, sceneH: 0, cssW: 0, cssH: 0 };
  readonly #pan = new Pan(() => this.#settle());
  /** Which layers are inside the camera (moved by the pan), and their CSS transform now. */
  #moves: boolean[] = [];
  #css: string | undefined;

  constructor(...[host, d]: [host: Element, d: SvgDeps]) {
    this.host = host;
    this.#lowering = new Lowering(d);
    this.#defs = document.createElementNS(SVG_NS, "defs");
    host.replaceChildren();
  }

  /** The stacked <svg>s, bottom first. */
  get layers(): readonly SVGSVGElement[] {
    return this.#layers;
  }

  /** What was unsupported so far, one line per kind (with where the figure first made one). */
  get unsupported(): readonly string[] {
    return this.#lowering.unsupported;
  }

  /** Whether a symbol or pixels version's definition is kept: the recorder keeps such a version findable (scene/recorder/symbols.ts). */
  holds(v: SymbolVersion | PixelsVersion): boolean {
    return this.#lowering.defs.has(v);
  }

  get held(): LiveHeld {
    return { defs: this.#kept.size, bodyElements: this.#bodyElements, elements: this.#elements + this.#bodyElements, layers: this.#layers.length };
  }

  /** Show `scene`: new definitions added, the body split into layers and each patched to match, old definitions swept. */
  show(scene: Scene, ratio?: number): LiveFrame {
    if (ratio !== undefined && ratio !== this.#lowering.ratio) this.clear(ratio);
    this.#frame++;
    const size = `${num(scene.width)} ${num(scene.height)}`;
    const t0 = performance.now();
    const body = this.#lowering.body(scene);
    const made = this.#lowering.defs.take();
    const t1 = performance.now();
    for (const e of made) {
      const id = e.attrs["id"];
      if (id === undefined) continue;
      const node = build(e);
      if (!(node instanceof Element)) continue;
      this.#defs.append(node);
      const elements = countEls(e);
      this.#elements += elements;
      this.#kept.set(id, { node, elements, refs: [...refsInto(e, new Set())].filter((r) => r !== id), used: this.#frame });
    }
    const { layers: split, moves, camera } = this.#split(body);
    this.#changes = 0;
    this.#stack(split, size, scene);
    const pan = this.#pan.update(camera, this.#box);
    const keep = pan.keep;
    const layers = keep === undefined || keep === camera ? split : split.map((l, i) => (moves[i] === true ? withCamera(l, keep) : l));
    for (const [i, next] of layers.entries()) {
      const svg = this.#layers[i];
      if (svg === undefined) continue;
      // The first layer's first child is the definitions.
      this.#patchChildren(svg, i === 0 ? 1 : 0, this.#prev[i] ?? [], next);
    }
    this.#prev = layers;
    if (this.#css !== "" && (moves.length !== this.#moves.length || moves.some((m, i) => m !== this.#moves[i]))) this.#css = undefined;
    this.#moves = moves;
    this.#move(pan.css);
    this.#bodyElements = body.reduce((n, e) => n + (typeof e === "string" ? 0 : countEls(e)), 0);
    this.#mark(body);
    const dropped = this.#frame % SWEEP_EVERY === 0 ? this.#sweep() : 0;
    const t2 = performance.now();
    return { lowerMs: t1 - t0, patchMs: t2 - t1, made: made.length, dropped, changes: this.#changes, layers: layers.length };
  }

  /** The figure's size on the page, in CSS pixels: the layers are drawn larger than it, for the pan. */
  setBox(...[cssW, cssH]: [cssW: number, cssH: number]): void {
    if (cssW === this.#box.cssW && cssH === this.#box.cssH) return;
    this.#settle(); // Placing the resized layers clears any pending CSS transform.
    this.#box = { ...this.#box, cssW, cssH };
    this.#place();
  }

  /** The body as layers: still parts and moving parts of the split list in turn (svg/layers.ts), and the camera's transform. */
  #split(body: (El | string)[]): Layers & { camera: string | undefined } {
    const path = splitPath(body);
    const list = listAt(body, path);
    const hot = this.#heat.update(path, list);
    // Layering also separates siblings of every group on the split path.
    if (body.some(blends)) return { layers: [body], moves: [false], camera: undefined };
    const first = path[0] === undefined ? undefined : body[path[0]];
    const camera = first === undefined || typeof first === "string" ? undefined : first.attrs["transform"];
    return { ...layered(body, path, runsOf(coverFollows(list, hot))), camera };
  }

  /** When motion splits or joins layers, keep the largest run of symbols
   * in its SVG. Removing and reinserting a use rebuilds its instance tree. */
  #stack(...[split, size, scene]: [split: Layers["layers"], size: string, scene: Scene]): void {
    const n = split.length;
    const resized = size !== this.#size;
    this.#size = size;
    let added = false;
    // Leave the first SVG (the definitions) in place. Add/remove siblings
    // before the retained layer, then adjust the rest at the end as usual.
    const match = n === this.#layers.length ? undefined : sharedLayer(this.#prev, split);
    if (match !== undefined && match.from > match.to) {
      this.#prev.splice(match.to, match.from - match.to);
      for (const svg of this.#layers.splice(match.to, match.from - match.to)) {
        svg.remove();
        this.#changes++;
      }
    }
    let insert = match?.from ?? 0;
    while (this.#layers.length < n || (match !== undefined && insert < match.to)) {
      const svg = document.createElementNS(SVG_NS, "svg");
      svg.setAttribute("preserveAspectRatio", "none");
      if (this.#layers.length === 0) svg.append(this.#defs);
      const at = match !== undefined && insert < match.to ? insert++ : this.#layers.length;
      this.host.insertBefore(svg, this.#layers[at] ?? null);
      this.#layers.splice(at, 0, svg);
      this.#prev.splice(at, 0, []);
      added = true;
    }
    while (this.#layers.length > n && this.#layers.length > 1) {
      this.#layers.pop()?.remove();
      this.#prev.pop();
      this.#changes++;
    }
    if (resized) this.#box = { ...this.#box, sceneW: scene.width, sceneH: scene.height };
    if (resized || added) this.#place();
  }

  /** Each layer's place and viewBox: larger than the figure by the pan's margin. */
  #place(): void {
    const o = oversize(this.#box);
    for (const svg of this.#layers) {
      svg.setAttribute("viewBox", o.viewBox);
      // Its own composited layer: what changes in another layer does not make Chrome raster this one again.
      svg.setAttribute("style", `position:absolute;${o.style};will-change:transform`);
    }
    this.#css = "";
  }

  /** The layers inside the camera moved by `css` (a pan the DOM has not caught up with), the others not. */
  #move(css: string): void {
    if (css === this.#css) return;
    this.#css = css;
    for (const [i, svg] of this.#layers.entries()) svg.style.transform = this.#moves[i] === true ? css : "";
  }

  /** The camera held still: the DOM's camera follows it, and the layers stop being moved. */
  #settle(): void {
    const keep = this.#pan.settle();
    if (keep === undefined) return;
    this.#changes = 0;
    for (const [i, svg] of this.#layers.entries()) {
      const prev = this.#prev[i];
      if (this.#moves[i] !== true || prev === undefined) continue;
      const next = withCamera(prev, keep);
      this.#patchChildren(svg, i === 0 ? 1 : 0, prev, next);
      this.#prev[i] = next;
    }
    this.#move("");
  }

  /** Mark every definition the body uses, and those they use, as used this frame. */
  #mark(body: readonly El[]): void {
    const todo = [...body.reduce((s, e) => refsInto(e, s), new Set<string>())];
    const seen = new Set<string>();
    for (let id = todo.pop(); id !== undefined; id = todo.pop()) {
      if (seen.has(id)) continue;
      seen.add(id);
      const k = this.#kept.get(id);
      if (k === undefined) continue;
      k.used = this.#frame;
      todo.push(...k.refs);
    }
  }

  #sweep(): number {
    // Marking follows references, so a dependency was used at least as
    // recently as its parent: an age cutoff leaves every retained definition reusable.
    const cutoff = this.#frame - KEEP_FRAMES;
    let n = 0;
    for (const [id, k] of this.#kept) {
      if (k.used >= cutoff) continue;
      this.#elements -= k.elements;
      k.node.remove();
      this.#kept.delete(id);
      this.#lowering.defs.drop(id);
      n++;
    }
    return n;
  }

  /**
   * Make `parent`'s children after the first `skip` match `next`, given that they match `prev` now. Items with a key
   * (`keysOf`: a name, a placed symbol) are followed by it, so one that comes or goes does not shift those after it;
   * the others by their place among the unkeyed.
   */
  #patchChildren(...[parent, skip, prev, next]: [parent: Element, skip: number, prev: readonly (El | string)[], next: readonly (El | string)[]]): void {
    const nodes = [...parent.childNodes].slice(skip);
    const prevKeys = keysOf(prev);
    const nextKeys = keysOf(next);
    const at = new Map<string, number>();
    for (const [i, k] of prevKeys.entries()) if (k !== undefined) at.set(k, i);
    let j = 0;
    const drop = (to: number): void => {
      for (; j < to; j++) {
        nodes[j]?.remove();
        this.#changes++;
      }
    };
    for (const [i, n] of next.entries()) {
      const k = nextKeys[i];
      const found = k === undefined ? undefined : at.get(k);
      if (found !== undefined && found >= j) {
        drop(found);
      } else if (k !== undefined || j >= prev.length || prevKeys[j] !== undefined) {
        // New here: put it before what comes next.
        const node = build(n);
        const before = nodes[j];
        if (before === undefined) parent.append(node);
        else parent.insertBefore(node, before);
        this.#changes++;
        continue;
      }
      this.#update(nodes[j], prev[j], n);
      j++;
    }
    drop(prev.length);
  }

  /** Make `node`, which matches `p`, match `n`. */
  #update(...[node, p, n]: [node: ChildNode | undefined, p: El | string | undefined, n: El | string]): void {
    if (node === undefined || p === undefined) return;
    if (typeof n === "string" || typeof p === "string") {
      if (typeof n === "string" && typeof p === "string") {
        if (n === p) return;
        node.textContent = n;
      } else node.replaceWith(build(n));
      this.#changes++;
    } else if (n.tag !== p.tag || !(node instanceof Element)) {
      node.replaceWith(build(n));
      this.#changes++;
    } else {
      this.#patch(node, p, n);
    }
  }

  #patch(...[node, prev, next]: [node: Element, prev: El, next: El]): void {
    for (const [k, v] of Object.entries(next.attrs)) {
      if (prev.attrs[k] === v || k === "xmlns") continue;
      node.setAttribute(k, v);
      this.#changes++;
    }
    for (const k of Object.keys(prev.attrs)) {
      if (k in next.attrs) continue;
      node.removeAttribute(k);
      this.#changes++;
    }
    this.#patchChildren(node, 0, prev.children, next.children);
  }

  /** Empty the layers and forget every definition. */
  clear(ratio?: number): void {
    this.#pan.cancel();
    this.#moves = [];
    this.#css = "";
    for (const svg of this.#layers) svg.remove();
    this.#layers.length = 0;
    this.#prev = [];
    this.#defs.replaceChildren();
    this.#lowering.clear(ratio);
    this.#kept.clear();
    this.#elements = 0;
    this.#bodyElements = 0;
    this.#size = "";
  }
}
