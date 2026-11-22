// The same-drawing warnings: `draw` rebuilt a drawing it had already made. A
// browser calls `draw` only when the model or params changed (TEA.md), so a
// model that changes while the drawing does not (time kept in the model while
// nothing moves) costs a whole `draw` and render each frame for nothing; and
// static art drawn outside a picture is rebuilt every frame the rest moves.
// Development and headless runs only: each drawing is compared with the one a
// run of repeats began at (`sameData`, picture versions by identity), about as
// costly as walking the scene once or twice.
import { sameData } from "./recorder/view.js";
import type { Scene, SceneNode } from "./nodes.js";

/** Redraws in a row (one second at 60 frames/s) before either warning. */
export const SAME_DRAWING_FRAMES = 60;

/** The size of unchanged parts, in nodes, glyphs and outline points, that warns when rebuilt for `SAME_DRAWING_FRAMES` redraws. */
export const STATIC_WEIGHT = 400;

/**
 * How far a number may move and still count as the same drawing. An ease that never arrives (`x += (to - x) * k`)
 * changes its numbers for thousands of frames; this one is far below a pixel even under a scale of a million.
 */
export const STILL_EPSILON = 1e-9;

/** A node's own share of `weight`: 1, plus its glyphs or outline points; a placed picture is kept, so it weighs nothing. */
function ownWeight(node: SceneNode): number {
  if (node.kind === "place") return 0;
  if (node.kind === "text") return node.lines.reduce((n, line) => n + line.glyphs.length, 1);
  if (node.kind === "shape") return 1 + (node.geom.kind === "poly" ? node.geom.points.length : node.geom.kind === "path" ? node.geom.commands.length : 0);
  return 1;
}

/** Nodes plus glyphs plus outline points: a rough size of what `draw` built and the recorder checked. */
function weight(nodes: readonly SceneNode[]): number {
  let n = 0;
  for (const node of nodes) n += ownWeight(node) + nodeLists(node).reduce((m, [, inner]) => m + weight(inner), 0);
  return n;
}

function quoted(text: string): string {
  const s = text.replace(/\s+/gu, " ").trim();
  return JSON.stringify(s.length > 32 ? `${s.slice(0, 31)}…` : s);
}

/** The first text in `nodes`, depth first: what an author can search the sketch for. */
function firstText(nodes: readonly SceneNode[]): string | undefined {
  for (const node of nodes) {
    if (node.kind === "text") return node.content;
    const inner = node.kind === "mask" ? firstText(node.body) : "children" in node ? firstText(node.children) : undefined;
    if (inner !== undefined) return inner;
  }
  return undefined;
}

function describe(node: SceneNode): string {
  switch (node.kind) {
    case "text":
      return `text ${quoted(node.content)}`;
    case "shape":
      return node.name === undefined ? `a ${node.call}` : `${node.call} "${node.name}"`;
    case "group":
    case "at":
    case "clip":
    case "mask": {
      const label = node.kind === "at" ? "`v.at`" : `a ${node.kind}`;
      const name = "name" in node && node.name !== undefined ? ` "${node.name}"` : "";
      const text = firstText([node]);
      return `${label}${name} (${weight([node]) - 1} nodes and glyphs${text === undefined ? "" : `, with text ${quoted(text)}`})`;
    }
    case "background":
    case "place":
    case "debug":
    case "light":
      return `a ${node.kind}`;
  }
}

function isVersion(x: object): boolean {
  const kind: unknown = Reflect.get(x, "kind");
  return (kind === "picture" || kind === "pixels") && Object.hasOwn(x, "key") && Object.hasOwn(x, "deps");
}

/**
 * `sameData` with numbers equal within `STILL_EPSILON`: nothing on screen moved. Shader `inputs` compare exactly,
 * since a shader can scale an input by any amount.
 */
function nearData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= STILL_EPSILON || (Number.isNaN(a) && Number.isNaN(b));
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (a instanceof Uint8Array || b instanceof Uint8Array || isVersion(a) || isVersion(b)) return sameData(a, b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && (k === "inputs" ? sameData : nearData)(Reflect.get(a, k), Reflect.get(b, k)));
}

interface Part {
  readonly node: SceneNode;
  readonly weight: number;
}

/** A node's own fields, without the nodes inside it. */
function own(node: SceneNode): object {
  if (node.kind === "mask") return { ...node, mask: undefined, body: undefined };
  return "children" in node ? { ...node, children: undefined } : node;
}

/** The node lists inside a node, each with its path suffix. */
function nodeLists(node: SceneNode): [string, readonly SceneNode[]][] {
  if (node.kind === "mask") return [["/m", node.mask], ["/b", node.body]];
  return "children" in node ? [["", node.children]] : [];
}

/**
 * `now`'s weight when it equals `before` exactly, else undefined; meanwhile, its largest subtrees equal to the one at
 * the same path (child indexes) in `before` are pushed onto `out`. One pass, bottom up: each node is compared and
 * weighed once, and a node that matches whole replaces its children's entries. Parts that weigh nothing are left out.
 */
function unchanged(pair: { before: SceneNode; now: SceneNode; path: string }, out: [string, Part][]): number | undefined {
  const { before, now, path } = pair;
  if (before.kind !== now.kind) return undefined;
  const lists = nodeLists(now);
  const was = nodeLists(before);
  const start = out.length;
  let same = sameData(own(before), own(now));
  let w = ownWeight(now);
  for (const [i, [suffix, nodes]] of lists.entries()) {
    const old = was[i]?.[1] ?? [];
    if (old.length !== nodes.length) same = false;
    for (let k = 0; k < Math.min(old.length, nodes.length); k++) {
      const b = old[k];
      const n = nodes[k];
      const inner = b === undefined || n === undefined ? undefined : unchanged({ before: b, now: n, path: `${path}${suffix}/${k}` }, out);
      if (inner === undefined) same = false;
      else w += inner;
    }
  }
  if (!same) return undefined;
  out.length = start;
  if (w > 0) out.push([path, { node: now, weight: w }]);
  return w;
}

/** The paths around `p`, nearest first, `p` included. */
function* around(p: string): Generator<string> {
  for (let at = p; at !== ""; at = at.slice(0, at.lastIndexOf("/"))) yield at;
}

/**
 * The parts of `found` that were also unchanged at every earlier redraw of the run (`kept`): a part at or inside a
 * kept part; for a part around kept parts (it matched again after something in it changed), those kept parts. Kept
 * parts never nest, so neither case counts a part twice.
 */
function persisted(found: Map<string, Part>, kept: Map<string, Part>): Map<string, Part> {
  const out = new Map<string, Part>();
  for (const [p, part] of found) if ([...around(p)].some((at) => kept.has(at))) out.set(p, part);
  for (const [q, part] of kept) if ([...around(q)].slice(1).some((at) => found.has(at))) out.set(q, part);
  return out;
}

/** The parts a message names: the largest three, and how many more. */
function named(parts: readonly Part[]): string {
  const sorted = parts.toSorted((x, y) => y.weight - x.weight);
  const top = sorted.slice(0, 3).map((p) => describe(p.node));
  const rest = sorted.length - top.length;
  return rest > 0 ? `${top.join(", ")} and ${rest} more` : top.join(", ");
}

const total = (parts: Iterable<Part>): number => {
  let n = 0;
  for (const p of parts) n += p.weight;
  return n;
};

/** What a redraw shows: the scene's nodes and where its controls are. */
interface Shown {
  readonly children: readonly SceneNode[];
  readonly controls: readonly unknown[];
}

/**
 * Watches each drawing against earlier ones. A redraw counts only when its model or params differ from the last
 * drawn frame's (a browser would call `draw`); others are skipped. Two warnings, each said once a run (a frame
 * number that goes back, a restart, starts a new run):
 * - idle: every redraw for `SAME_DRAWING_FRAMES` in a row stayed within `STILL_EPSILON` of the drawing before them,
 *   controls included;
 * - static parts: parts weighing `STATIC_WEIGHT` or more stayed exactly as they were for that many redraws in a row
 *   while the rest changed. Only parts unchanged at every redraw of the run count.
 */
export class SameDrawingWatch {
  #last: { frame: number; model: unknown; params: unknown } | undefined;
  /** The drawing a run of idle redraws is compared with: the one drawn before its first. */
  #idle: { from: number; shown: Shown; count: number; models: number } | undefined;
  /** The drawing a run of static parts is compared with, and the parts unchanged at every redraw of the run so far. */
  #static: { from: number; children: readonly SceneNode[]; count: number; parts: Map<string, Part> } | undefined;
  #saidIdle = false;
  #saidStatic = false;

  /** Warnings after frame `frame` drew `scene` (and placed `controls`) from `model` and `params`. */
  drew(a: { frame: number; scene: Scene; controls: readonly unknown[]; model: unknown; params: unknown }): string[] {
    const last = this.#last;
    const shown: Shown = { children: a.scene.children, controls: a.controls };
    this.#last = { frame: a.frame, model: a.model, params: a.params };
    if (last === undefined || a.frame < last.frame) {
      this.#saidIdle = false;
      this.#saidStatic = false;
      this.#idle = { from: a.frame, shown, count: 0, models: 0 };
      this.#static = { from: a.frame, children: shown.children, count: 0, parts: new Map() };
      return [];
    }
    if (last.model === a.model && last.params === a.params) return [];
    if (this.#saidIdle && this.#saidStatic) return [];
    const out: string[] = [];
    const idle = this.#idle ?? { from: a.frame, shown, count: 0, models: 0 };
    if (nearData(idle.shown, shown)) {
      idle.count++;
      if (last.model !== a.model) idle.models++;
      if (!this.#saidIdle && idle.count >= SAME_DRAWING_FRAMES) {
        this.#saidIdle = true;
        out.push(
          `frames ${idle.from}–${a.frame}: \`draw\` ran ${idle.count} times in a row for a new model or params and returned the same drawing each time. In a browser each new model or params calls \`draw\` and renders again. ${idle.models > 0 ? "When nothing on screen moves, return the same model from `update` on `tick`: snap an ease to its target once it is close, and keep the frame something started at instead of counting frames. If the model must keep changing, keep" : "Keep"} the drawing in a \`v.picture\` (TEA.md, Performance).`,
        );
      }
      // The whole drawing repeating is the idle warning's: static parts start again after it.
      this.#static = { from: a.frame, children: shown.children, count: 0, parts: new Map() };
      return out;
    }
    this.#idle = { from: a.frame, shown, count: 0, models: 0 };
    if (this.#saidStatic) return out;
    const run = this.#static ?? { from: a.frame, children: shown.children, count: 0, parts: new Map<string, Part>() };
    const entries: [string, Part][] = [];
    const n = Math.min(run.children.length, shown.children.length);
    for (let k = 0; k < n; k++) {
      const b = run.children[k];
      const c = shown.children[k];
      if (b !== undefined && c !== undefined) unchanged({ before: b, now: c, path: `/${k}` }, entries);
    }
    const found = new Map(entries);
    const parts = run.count === 0 ? found : persisted(found, run.parts);
    if (total(parts.values()) < STATIC_WEIGHT) {
      this.#static = { from: a.frame, children: shown.children, count: 0, parts: new Map() };
      return out;
    }
    this.#static = { ...run, count: run.count + 1, parts };
    if (run.count + 1 < SAME_DRAWING_FRAMES) return out;
    this.#saidStatic = true;
    out.push(
      `frames ${run.from}–${a.frame}: \`draw\` rebuilt the same ${total(parts.values())} nodes, glyphs and points at each of ${run.count + 1} redraws while other parts changed. Most in ${named([...parts.values()])}. Keep art that does not change in a \`v.picture\`: its body is recorded once and placed each frame (TEA.md, Pictures).`,
    );
    return out;
  }
}
