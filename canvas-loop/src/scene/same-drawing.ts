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

/** Nodes plus glyphs plus outline points: a rough size of what `draw` built and the recorder checked. A placed picture is kept, so it weighs nothing. */
function weight(nodes: readonly SceneNode[]): number {
  let n = 0;
  for (const node of nodes) {
    if (node.kind === "place") continue;
    n += 1;
    if (node.kind === "text") for (const line of node.lines) n += line.glyphs.length;
    else if (node.kind === "shape") n += node.geom.kind === "poly" ? node.geom.points.length : node.geom.kind === "path" ? node.geom.commands.length : 0;
    else if (node.kind === "mask") n += weight(node.mask) + weight(node.body);
    else if ("children" in node) n += weight(node.children);
  }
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

/** `sameData` with numbers equal within `STILL_EPSILON`: nothing on screen moved. */
function nearData(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= STILL_EPSILON || (Number.isNaN(a) && Number.isNaN(b));
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return false;
  if (a instanceof Uint8Array || b instanceof Uint8Array || isVersion(a) || isVersion(b)) return sameData(a, b);
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  const kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && nearData(Reflect.get(a, k), Reflect.get(b, k)));
}

interface Part {
  readonly node: SceneNode;
  readonly weight: number;
}

/**
 * The subtrees of `now` exactly equal to the one at the same place in `before`, by path (child indexes), matching
 * children by index and descending into children whose kinds match. Parts that weigh nothing are left out.
 */
function unchanged(pair: { before: readonly SceneNode[]; now: readonly SceneNode[]; path: string }, out: Map<string, Part>): Map<string, Part> {
  const { before, now, path } = pair;
  const n = Math.min(before.length, now.length);
  for (let i = 0; i < n; i++) {
    const a = before[i];
    const b = now[i];
    if (a === undefined || b === undefined || a.kind !== b.kind) continue;
    const at = `${path}/${i}`;
    if (sameData(a, b)) {
      const w = weight([b]);
      if (w > 0) out.set(at, { node: b, weight: w });
    } else if (a.kind === "mask" && b.kind === "mask") {
      unchanged({ before: a.mask, now: b.mask, path: `${at}m` }, out);
      unchanged({ before: a.body, now: b.body, path: `${at}b` }, out);
    } else if ("children" in a && "children" in b) unchanged({ before: a.children, now: b.children, path: at }, out);
  }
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

/**
 * Watches each drawing against earlier ones. A redraw counts only when its model or params differ from the last
 * drawn frame's (a browser would call `draw`); others are skipped. Two warnings, each said once:
 * - idle: every redraw for `SAME_DRAWING_FRAMES` in a row stayed within `STILL_EPSILON` of the drawing before them;
 * - static parts: parts weighing `STATIC_WEIGHT` or more stayed exactly as they were for that many redraws in a row
 *   while the rest changed. Only parts unchanged at every redraw of the run count.
 */
export class SameDrawingWatch {
  #last: { model: unknown; params: unknown } | undefined;
  /** The drawing a run of idle redraws is compared with: the one drawn before its first. */
  #idle: { from: number; children: readonly SceneNode[]; count: number } | undefined;
  /** The drawing a run of static parts is compared with, and the parts unchanged at every redraw of the run so far. */
  #static: { from: number; children: readonly SceneNode[]; count: number; parts: Map<string, Part> } | undefined;
  #saidIdle = false;
  #saidStatic = false;

  /** Warnings after frame `frame` drew `scene` from `model` and `params`. */
  drew(a: { frame: number; scene: Scene; model: unknown; params: unknown }): string[] {
    const last = this.#last;
    const now = a.scene.children;
    this.#last = { model: a.model, params: a.params };
    if (last === undefined) {
      this.#idle = { from: a.frame, children: now, count: 0 };
      this.#static = { from: a.frame, children: now, count: 0, parts: new Map() };
      return [];
    }
    if (last.model === a.model && last.params === a.params) return [];
    if (this.#saidIdle && this.#saidStatic) return [];
    const out: string[] = [];
    const idle = this.#idle ?? { from: a.frame, children: now, count: 0 };
    if (nearData(idle.children, now)) {
      idle.count++;
      if (!this.#saidIdle && idle.count >= SAME_DRAWING_FRAMES) {
        this.#saidIdle = true;
        out.push(
          `frames ${idle.from}–${a.frame}: the model changed ${idle.count} times in a row, but \`draw\` returned the same drawing each time. In a browser each new model calls \`draw\` and renders again. When nothing on screen moves, return the same model from \`update\` on \`tick\`: snap an ease to its target once it is close, and keep the frame something started at instead of counting frames. If the model must keep changing, keep the drawing in a \`v.picture\` (TEA.md, Performance).`,
        );
      }
      // The whole drawing repeating is the idle warning's: static parts start again after it.
      this.#static = { from: a.frame, children: now, count: 0, parts: new Map() };
      return out;
    }
    this.#idle = { from: a.frame, children: now, count: 0 };
    if (this.#saidStatic) return out;
    const run = this.#static ?? { from: a.frame, children: now, count: 0, parts: new Map<string, Part>() };
    const found = unchanged({ before: run.children, now, path: "" }, new Map());
    // A part counts only while it has been unchanged at every redraw of the run.
    const parts = run.count === 0 ? found : new Map([...found].filter(([path]) => run.parts.has(path)));
    if (total(parts.values()) < STATIC_WEIGHT) {
      this.#static = { from: a.frame, children: now, count: 0, parts: new Map() };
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
