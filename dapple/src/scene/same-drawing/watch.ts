// The same-drawing warnings: `draw` rebuilt a drawing it had already made. A
// browser calls `draw` only when the model or params changed (docs/start.md), so a
// model that changes while the drawing does not (time kept in the model while
// nothing moves) costs a whole `draw` and render each tick for nothing; and
// static art drawn outside a symbol is rebuilt every tick the rest moves.
// Development and headless runs only: each drawing is compared with the one a
// run of repeats began at (`sameData`, symbol versions by identity), about as
// costly as walking the scene once or twice.
import { sameData } from "../recorder/view.js";
import { FieldTally, modelDiff } from "./model-diff.js";
import { childLists } from "../nodes.js";
import type { Scene, SceneNode } from "../nodes.js";

/**
 * When the watch warns: after `idleRedraws` idle redraws in a row, and after static parts weighing `staticWeight` (in
 * nodes, glyphs and outline points) were rebuilt for `staticRedraws` redraws in a row.
 */
export interface SameDrawingLimits {
  readonly idleRedraws: number;
  readonly staticRedraws: number;
  readonly staticWeight: number;
}

/** A development page runs without end: one second at 60 ticks/s, and large static art. */
export const PAGE_LIMITS: SameDrawingLimits = { idleRedraws: 60, staticRedraws: 60, staticWeight: 400 };

/** A headless run is short and scripted: a sixth of a second idle, half a second of static art the size of a dial. */
export const RUN_LIMITS: SameDrawingLimits = { idleRedraws: 10, staticRedraws: 30, staticWeight: 100 };

/**
 * How far a number may move and still count as the same drawing. An ease that never arrives (`x += (to - x) * k`)
 * changes its numbers for thousands of ticks; this one is far below a pixel even under a scale of a million.
 */
export const STILL_EPSILON = 1e-9;

/** A node's own share of `weight`: 1, plus its glyphs or outline points; a placed symbol is kept, so it weighs nothing. */
function ownWeight(node: SceneNode): number {
  if (node.kind === "use") return 0;
  if (node.kind === "text") return node.lines.reduce((n, line) => n + line.glyphs.length, 1);
  if (node.kind === "shape") return 1 + (node.geom.kind === "poly" ? node.geom.points.length : node.geom.kind === "path" ? node.geom.commands.length : 0);
  return 1;
}

/** Nodes plus glyphs plus outline points: a rough size of what `draw` built and the recorder checked. */
function weight(nodes: readonly SceneNode[]): number {
  let n = 0;
  for (const node of nodes) n += ownWeight(node) + childLists(node, { mask: "both", symbols: false }).reduce((m, inner) => m + weight(inner), 0);
  return n;
}

function quoted(text: string): string {
  const s = text.replace(/\s+/gu, " ").trim();
  return JSON.stringify(s.length > 32 ? `${s.slice(0, 31)}…` : s);
}

/** The first text in `nodes`, depth first: what an author can search the figure for. */
function firstText(nodes: readonly SceneNode[]): string | undefined {
  for (const node of nodes) {
    if (node.kind === "text") return node.content;
    for (const list of childLists(node, { mask: "body", symbols: false })) {
      const inner = firstText(list);
      if (inner !== undefined) return inner;
    }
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
      const label = node.kind === "at" ? "a group" : `a ${node.kind}`;
      const name = "name" in node && node.name !== undefined ? ` "${node.name}"` : "";
      const text = firstText([node]);
      return `${label}${name} (${weight([node]) - 1} nodes and glyphs${text === undefined ? "" : `, with text ${quoted(text)}`})`;
    }
    case "background":
    case "use":
    case "debug":
    case "light":
      return `a ${node.kind}`;
  }
}

function isVersion(x: object): boolean {
  const kind: unknown = Reflect.get(x, "kind");
  return (kind === "symbol" || kind === "pixels") && Object.hasOwn(x, "key") && Object.hasOwn(x, "deps");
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

/**
 * `now`'s weight when it equals `before` exactly, else undefined; meanwhile, its largest subtrees equal to the one at
 * the same path (child indexes) in `before` are pushed onto `out`. One pass, bottom up: each node is compared and
 * weighed once, and a node that matches whole replaces its children's entries. Parts that weigh nothing are left out.
 */
function unchanged(pair: { before: SceneNode; now: SceneNode; path: string }, out: [string, Part][]): number | undefined {
  const { before, now, path } = pair;
  if (before.kind !== now.kind) return undefined;
  const lists = childLists(now, { mask: "both", symbols: false });
  const was = childLists(before, { mask: "both", symbols: false });
  const start = out.length;
  let same = sameData(own(before), own(now));
  let w = ownWeight(now);
  for (const [i, nodes] of lists.entries()) {
    const suffix = now.kind === "mask" ? (i === 0 ? "/m" : "/b") : "";
    const old = was[i] ?? [];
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

/** One run of idle redraws: the drawing they are compared with (the one drawn before the first), and their fields. */
interface IdleRun {
  from: number;
  readonly shown: Shown;
  count: number;
  /** Idle redraws for a new model (the rest were for new params only). */
  models: number;
  readonly tally: FieldTally;
}

/** A run of static parts: the drawing compared with, and the parts unchanged at every redraw of the run so far. */
interface StaticRun {
  readonly from: number;
  readonly children: readonly SceneNode[];
  readonly count: number;
  readonly parts: Map<string, Part>;
}

/** What a whole run saw, for `summary()`. */
interface RunTally {
  redraws: number;
  idle: number;
  longest: { count: number; from: number; to: number } | undefined;
  readonly tally: FieldTally;
  /** The longest run of static parts that did not warn. */
  still: { weight: number; count: number; from: number; to: number; named: string } | undefined;
}

const newIdle = (from: number, shown: Shown): IdleRun => ({ from, shown, count: 0, models: 0, tally: new FieldTally() });
const newStatic = (from: number, children: readonly SceneNode[]): StaticRun => ({ from, children, count: 0, parts: new Map() });
const newTally = (): RunTally => ({ redraws: 0, idle: 0, longest: undefined, tally: new FieldTally(), still: undefined });

/** The idle warning's sentence on the model fields that changed, for a run with idle redraws from a new model. */
function fieldText(run: IdleRun): string {
  const fields = run.tally.named(run.models);
  if (fields === undefined) return run.tally.equal > 0 ? " `update` returned a new model equal to the last one; return `model` itself." : "";
  const time = run.tally.countsTime() ? " To keep when something started, set a flag in the click and stamp `msg.tick` in the next `tick`." : "";
  return ` Changing: ${fields}.${time}`;
}

/**
 * Watches each drawing against earlier ones. A redraw counts only when its model or params differ from the last
 * drawn tick's (a browser would call `draw`); others are skipped. Two warnings, each said once a run (a tick
 * number that goes back, a restart, starts a new run):
 * - idle: every redraw for `limits.idleRedraws` in a row stayed within `STILL_EPSILON` of the drawing before them,
 *   controls included; a redraw that started a sound does not count;
 * - static parts: parts weighing `limits.staticWeight` or more stayed exactly as they were for `limits.staticRedraws`
 *   redraws in a row while the rest changed. Only parts unchanged at every redraw of the run count.
 * With `summary`, the watch keeps counting after both warnings, for `summary()` at the end of a run.
 */
export class SameDrawingWatch {
  readonly #limits: SameDrawingLimits;
  readonly #summary: boolean;
  #last: { tick: number; model: unknown; params: unknown } | undefined;
  #idle: IdleRun | undefined;
  #static: StaticRun | undefined;
  #saidIdle = false;
  #saidStatic = false;
  #run = newTally();

  constructor(limits: SameDrawingLimits, options?: { summary?: boolean }) {
    this.#limits = limits;
    this.#summary = options?.summary === true;
  }

  /** Warnings after tick `tick` drew `scene` (and placed `controls`) from `model` and `params`; `sounded` when that tick's model started a sound. */
  drew(a: { tick: number; scene: Scene; controls: readonly unknown[]; model: unknown; params: unknown; sounded: boolean }): string[] {
    const last = this.#last;
    const shown: Shown = { children: a.scene.children, controls: a.controls };
    this.#last = { tick: a.tick, model: a.model, params: a.params };
    if (last === undefined || a.tick < last.tick) {
      this.#saidIdle = false;
      this.#saidStatic = false;
      this.#idle = newIdle(a.tick, shown);
      this.#static = newStatic(a.tick, shown.children);
      this.#run = newTally();
      return [];
    }
    if (last.model === a.model && last.params === a.params) return [];
    if (!this.#summary && this.#saidIdle && this.#saidStatic) return [];
    this.#run.redraws++;
    const idle = this.#idle ?? newIdle(a.tick, shown);
    this.#idle = idle;
    if (nearData(idle.shown, shown)) {
      // The whole drawing repeating is the idle warning's: static parts start again after it.
      this.#static = newStatic(a.tick, shown.children);
      // A redraw that started a sound had an effect a person hears: it is not idle, and it ends a run of idle ones.
      if (!a.sounded) return this.#idleRedraw(idle, { tick: a.tick, before: last.model, after: a.model });
      this.#idle = newIdle(a.tick, shown);
      return [];
    }
    this.#idle = newIdle(a.tick, shown);
    return this.#saidStatic ? [] : this.#staticParts({ tick: a.tick, children: shown.children });
  }

  #idleRedraw(idle: IdleRun, a: { tick: number; before: unknown; after: unknown }): string[] {
    idle.count++;
    this.#run.idle++;
    if (a.before !== a.after) {
      idle.models++;
      // Fields feed the warning, then the summary; a page (no summary) stops diffing once it has warned.
      if (this.#summary || !this.#saidIdle) {
        const diff = modelDiff(a.before, a.after);
        idle.tally.add(diff);
        if (this.#summary) this.#run.tally.add(diff);
      }
    }
    if (idle.count > (this.#run.longest?.count ?? 0)) this.#run.longest = { count: idle.count, from: idle.from, to: a.tick };
    if (this.#saidIdle || idle.count < this.#limits.idleRedraws) return [];
    this.#saidIdle = true;
    const advice =
      idle.models > 0
        ? `${fieldText(idle)} When nothing on screen moves, return the same model from \`update\` on \`tick\`: snap an ease to its target once it is close, and keep the tick something started at instead of counting ticks. If the model must keep changing, keep`
        : " Keep";
    return [
      `ticks ${idle.from}–${a.tick}: \`draw\` ran ${idle.count} times in a row for a new model or params and returned the same drawing each time. In a browser each new model or params calls \`draw\` and renders again.${advice} the drawing in a \`d.symbol\` (docs/perf.md#cost-warnings).`,
    ];
  }

  #staticParts(a: { tick: number; children: readonly SceneNode[] }): string[] {
    const run = this.#static ?? newStatic(a.tick, a.children);
    const entries: [string, Part][] = [];
    const n = Math.min(run.children.length, a.children.length);
    for (let k = 0; k < n; k++) {
      const b = run.children[k];
      const c = a.children[k];
      if (b !== undefined && c !== undefined) unchanged({ before: b, now: c, path: `/${k}` }, entries);
    }
    const found = new Map(entries);
    const parts = run.count === 0 ? found : persisted(found, run.parts);
    const kept = total(parts.values());
    if (kept < this.#limits.staticWeight) {
      this.#static = newStatic(a.tick, a.children);
      return [];
    }
    const count = run.count + 1;
    this.#static = { ...run, count, parts };
    if (count < this.#limits.staticRedraws) {
      if (this.#summary && count >= 2 && count > (this.#run.still?.count ?? 0)) this.#run.still = { weight: kept, count, from: run.from, to: a.tick, named: named([...parts.values()]) };
      return [];
    }
    this.#saidStatic = true;
    this.#run.still = undefined;
    return [
      `ticks ${run.from}–${a.tick}: \`draw\` rebuilt the same ${kept} nodes, glyphs and points at each of ${count} redraws while other parts changed. Most in ${named([...parts.values()])}. Keep art that does not change in a \`d.symbol\`: reuse the recording each tick (docs/perf.md#cost-warnings). A symbol is not pixel-identical to the same art inline: its place rounds to whole pixels and slanted edges are sampled differently (docs/draw-symbols.md#the-same-art-inline).`,
    ];
  }

  /** End-of-run lines: the idle redraws and their changing fields, and static parts that stayed for a while without warning. */
  summary(): string[] {
    const r = this.#run;
    const out: string[] = [];
    if (r.idle > 0 && r.longest !== undefined) {
      const fields = r.tally.named(undefined);
      const what = fields === undefined ? (r.tally.equal > 0 ? `; \`update\` returned a new model equal to the last one (${r.tally.equal})` : "") : `; changing: ${fields}`;
      out.push(`idle: ${r.idle} of ${r.redraws} redraws drew the same drawing (longest run ${r.longest.count}, ticks ${r.longest.from}–${r.longest.to})${what}.`);
    }
    if (r.still !== undefined) {
      out.push(`static: ${r.still.weight} nodes, glyphs and points stayed the same for ${r.still.count} redraws (ticks ${r.still.from}–${r.still.to}), most in ${r.still.named}; a \`d.symbol\` keeps them.`);
    }
    return out;
  }
}
