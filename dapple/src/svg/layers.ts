// A live SVG's body split into stacked <svg> layers (history/2026-12-12-svg-plan.md, stage 4).
// Chrome rasterizes one <svg> as one symbol: anything that changes in it
// makes Chrome raster again every tile it touches, replaying all that is drawn
// there, and a clipped map tile (drawn as one layer, svg/lower.ts) is replayed
// whole. With the parts that move in their own <svg>, stacked between the
// parts that hold still, a moving car rasters only its own layer.
//
// The split is made in one list of elements: the body, or the children of a
// <g> that holds most of the drawing, followed down while each such <g> can be
// repeated in every layer without changing the symbol (a transform, a clip
// drawn as one layer, a name). Ordinary compositing is associative, so the
// stack draws what the one <svg> drew; a blend reads only its own <svg>, so a
// list where anything blends is not split. A clipped layer starts with its
// cover (el.ts, `coverEl`): every copy of the layer keeps one, and the cover
// goes with the item after it, never into a layer by itself.
import type { El } from "./el.js";
import { countEls, isCover, LAYER } from "./el.js";

/** Layers of moving and still items at most (with one under and one over them): each is a texture the size of the figure. */
export const MAX_LAYERS = 5;

type Node = El | string;

/** Attributes a <g> may have and still be repeated in each layer. */
const SPLITTABLE = new Set(["transform", "clip-path", "opacity", "data-name"]);

function splittable(e: El): boolean {
  if (e.tag !== "g") return false;
  for (const [k, v] of Object.entries(e.attrs)) {
    if (!SPLITTABLE.has(k)) return false;
    if (k === "opacity" && v !== LAYER) return false;
  }
  // The clip's layer opacity goes with the clip: a clip without it would clip each layer's children on their own.
  return !("clip-path" in e.attrs) || e.attrs["opacity"] === LAYER;
}

const size = (n: Node): number => (typeof n === "string" ? 0 : countEls(n));

/**
 * Where to split: the indices of the <g>s from the body down to the list to split, each holding more than half of
 * its level's elements. Empty: split the body itself.
 */
export function splitPath(body: readonly Node[]): number[] {
  const path: number[] = [];
  let level = body;
  for (;;) {
    const total = level.reduce((n, c) => n + size(c), 0);
    const i = level.findIndex((c) => typeof c !== "string" && splittable(c) && size(c) * 2 > total);
    const g = level[i];
    if (g === undefined || typeof g === "string") return path;
    path.push(i);
    level = g.children;
  }
}

/** The list at the end of `path`. */
export function listAt(...[body, path]: [readonly Node[], readonly number[]]): readonly Node[] {
  let level = body;
  for (const i of path) {
    const g = level[i];
    if (g === undefined || typeof g === "string") return [];
    level = g.children;
  }
  return level;
}

/** Whether anything in `n` blends with what is below it, outside an isolated group. */
export function blends(n: Node): boolean {
  if (typeof n === "string") return false;
  const s = n.attrs["style"] ?? "";
  if (s.includes("mix-blend-mode")) return true;
  if (s.includes("isolation:isolate")) return false;
  return n.children.some(blends);
}

/** `hot` with a clipped layer's cover (el.ts, `coverEl`; first in `list`) counted as the item after it is, so it makes no run of its own. */
export function coverFollows(...[list, hot]: [list: readonly Node[], hot: readonly boolean[]]): readonly boolean[] {
  const next = hot[1];
  return isCover(list[0]) && next !== undefined ? [next, ...hot.slice(1)] : hot;
}

/** Runs of the list, as [start, end) pairs covering it in order: a run of moving items, or of still ones. */
export function runsOf(hot: readonly boolean[]): [number, number][] {
  const runs: [number, number][] = [];
  for (const [i, h] of hot.entries()) {
    const last = runs.at(-1);
    if (last !== undefined && hot[last[0]] === h) last[1] = i + 1;
    else runs.push([i, i + 1]);
  }
  // Too many: the shortest still run between two moving ones moves with them, until few enough.
  while (runs.length > MAX_LAYERS) {
    let pick = -1;
    for (let r = 1; r < runs.length - 1; r++) {
      const run = runs[r];
      if (run === undefined || hot[run[0]] === true) continue;
      const best = runs[pick];
      if (best === undefined || run[1] - run[0] < best[1] - best[0]) pick = r;
    }
    const before = runs[pick - 1];
    const after = runs[pick + 1];
    if (before === undefined || after === undefined) break;
    runs.splice(pick - 1, 3, [before[0], after[1]]);
  }
  return runs;
}

/** `part` of a clipped layer's children, led by the layer's cover (el.ts, `coverEl`) as the whole list is: each copy of the layer needs its own. */
function covered(...[g, part]: [g: El, part: Node[]]): Node[] {
  const cover = g.children[0];
  return cover !== undefined && isCover(cover) && g.attrs["opacity"] === LAYER && part[0] !== cover ? [cover, ...part] : part;
}

/** The body as layers, bottom first; `moves` marks those inside the first <g> on the path (the camera, for a map). */
export interface Layers {
  readonly layers: Node[][];
  readonly moves: boolean[];
}

/**
 * The body as layers, bottom first. Every layer repeats the <g>s on `path`; what lies before a <g> on the path goes
 * in the first layer and what lies after it in the last, except beside the first <g>: that has layers of its own,
 * under and over the rest, so the layers inside it can be moved as one (a pan) without them.
 */
export function layered(...[body, path, runs]: [readonly Node[], readonly number[], readonly (readonly [number, number])[]]): Layers {
  const n = runs.length;
  const build = (...[level, depth, layer]: [readonly Node[], number, number]): Node[] => {
    if (depth === path.length) {
      const run = runs[layer];
      return run === undefined ? [] : level.slice(run[0], run[1]);
    }
    const i = path[depth] ?? 0;
    const g = level[i];
    if (g === undefined || typeof g === "string") return [];
    const inner = { ...g, children: covered(g, build(g.children, depth + 1, layer)) };
    if (depth === 0) return [inner];
    return [...(layer === 0 ? level.slice(0, i) : []), inner, ...(layer === n - 1 ? level.slice(i + 1) : [])];
  };
  const inside = runs.map((_, layer) => build(body, 0, layer));
  if (path.length === 0) return { layers: inside, moves: inside.map(() => false) };
  const first = path[0] ?? 0;
  const under = body.slice(0, first);
  const over = body.slice(first + 1);
  return {
    layers: [...(under.length > 0 ? [under] : []), ...inside, ...(over.length > 0 ? [over] : [])],
    moves: [...(under.length > 0 ? [false] : []), ...inside.map(() => true), ...(over.length > 0 ? [false] : [])],
  };
}

/** Deep equality of two lowered nodes. */
export function same(...[a, b]: [Node | undefined, Node | undefined]): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined || typeof a === "string" || typeof b === "string") return false;
  if (a.tag !== b.tag || a.children.length !== b.children.length) return false;
  const ka = Object.keys(a.attrs);
  if (ka.length !== Object.keys(b.attrs).length) return false;
  for (const k of ka) if (a.attrs[k] !== b.attrs[k]) return false;
  return a.children.every((c, i) => same(c, b.children[i]));
}

/**
 * Keys that follow items across frames when others come and go before them: a name, or the symbol a <use> places;
 * a key that comes again in the list is counted (`car#2`). Undefined for an item with neither.
 */
export function keysOf(list: readonly Node[]): (string | undefined)[] {
  const seen = new Map<string, number>();
  return list.map((n) => {
    const base = typeof n === "string" ? undefined : (n.attrs["data-name"] ?? (n.tag === "use" ? n.attrs["href"] : undefined));
    if (base === undefined) return base;
    const k = seen.get(base) ?? 0;
    seen.set(base, k + 1);
    return k === 0 ? base : `${base}#${String(k)}`;
  });
}

/** A heat above this makes an item moving; below `COOL`, still again. Heat decays by `DECAY` a frame and gains 1 on a change. */
const HOT = 1.5;
const COOL = 0.2;
const DECAY = 0.9;

/**
 * Which items of the split list move: an item that changed in two frames running moves; one that has not changed
 * for about 20 frames holds still. Items are followed by key (`keysOf`), else by index.
 */
export class Heat {
  #path: readonly number[] = [];
  #prev = new Map<string, Node>();
  #heat = new Map<string, number>();
  #hot = new Map<string, boolean>();

  /** This frame's list, at `path`: which items move. */
  update(...[path, list]: [readonly number[], readonly Node[]]): readonly boolean[] {
    const fresh = path.length !== this.#path.length || path.some((p, i) => p !== this.#path[i]);
    if (fresh) {
      this.#heat.clear();
      this.#hot.clear();
      this.#prev.clear();
    }
    const keys = keysOf(list).map((k, i) => k ?? `@${String(i)}`);
    const next = new Map<string, Node>();
    const heat = new Map<string, number>();
    const hot = new Map<string, boolean>();
    const out = list.map((n, i) => {
      const key = keys[i] ?? "";
      // An item seen for the first time has not changed.
      const before = this.#prev.get(key);
      const changed = before !== undefined && !same(n, before);
      const h = (this.#heat.get(key) ?? 0) * DECAY + (changed ? 1 : 0);
      const was = this.#hot.get(key) ?? false;
      const is = was ? h >= COOL : h > HOT;
      next.set(key, n);
      heat.set(key, h);
      hot.set(key, is);
      return is;
    });
    this.#path = path;
    this.#prev = next;
    this.#heat = heat;
    this.#hot = hot;
    return out;
  }
}

/** A layer with more shared symbols than all the others combined. Only
 * used when the layer count changes. A hint for matching, never paint order. */
export function sharedLayer(prev: Layers["layers"], next: Layers["layers"]): { from: number; to: number } | undefined {
  const uses = (layers: Layers["layers"]): Map<string, number> => {
    const at = new Map<string, number>();
    const visit = (node: Node, i: number): void => {
      if (typeof node === "string") return;
      const href = node.attrs["href"];
      if (node.tag === "use" && href !== undefined) at.set(href, i);
      for (const child of node.children) visit(child, i);
    };
    for (const [i, layer] of layers.entries()) for (const node of layer) visit(node, i);
    return at;
  };
  const before = uses(prev), after = uses(next);
  const counts = prev.map(() => next.map(() => 0));
  const half = Math.max(before.size, after.size) / 2;
  for (const [href, to] of after) {
    const from = before.get(href);
    if (from === undefined || from === 0 || to === 0 || from === to) continue;
    const row = counts[from];
    if (row === undefined) continue;
    row[to] = (row[to] ?? 0) + 1;
    if (row[to] > half) return { from, to };
  }
  return undefined;
}
