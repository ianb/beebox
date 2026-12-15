// `run --detail`: where a snapshot's drawing is spent, for deciding
// what to simplify at a zoom. Every shape and text drawn, a symbol's body
// counted once for each use, is put under the figure line that drew
// it, with its size on screen in device pixels: how many are off the
// canvas, how many under 1 and under 3 pixels across. A line drawing
// thousands of shapes that are mostly under 3 pixels is a candidate for
// drawing less at that zoom. A second table lists the symbols by key:
// uses, versions, and the shapes per use draws.
import { readFileSync } from "node:fs";
import { shapeBoxUnder, transformed } from "../../scene/bounds.js";
import type { CallSite } from "../../scene/call-site.js";
import { IDENTITY, mul } from "../../scene/mat.js";
import { childLists } from "../../scene/nodes.js";
import type { Mat, Scene, SceneNode } from "../../scene/nodes.js";

interface Tally {
  drawn: number;
  off: number;
  under1: number;
  under3: number;
  sizes: number[];
}

interface SymbolTally {
  uses: number;
  versions: Set<unknown>;
  shapes: number;
}

const empty = (): Tally => ({ drawn: 0, off: 0, under1: 0, under3: 0, sizes: [] });

/** Shapes (and texts) in a symbol body or node list, uses followed. */
function shapesIn(nodes: readonly SceneNode[]): number {
  let n = 0;
  for (const c of nodes) {
    if (c.kind === "shape" || c.kind === "text") n++;
    else if (c.kind === "use" && c.symbol.kind === "pixels") n++;
    for (const list of childLists(c, { mask: "both", symbols: true })) n += shapesIn(list);
  }
  return n;
}

class Walk {
  readonly byLine = new Map<string, Tally>();
  readonly byKey = new Map<string, SymbolTally>();
  readonly #a: { sites: WeakMap<SceneNode, CallSite> | undefined; ratio: number; width: number; height: number };

  constructor(a: { sites: WeakMap<SceneNode, CallSite> | undefined; ratio: number; width: number; height: number }) {
    this.#a = a;
  }

  #lineOf(n: SceneNode): string {
    const line = this.#a.sites?.get(n)?.line;
    return line === undefined ? "(no site)" : line.replace(/:\d+$/, "");
  }

  #count(n: SceneNode, box: { x0: number; y0: number; x1: number; y1: number }): void {
    const key = this.#lineOf(n);
    let t = this.byLine.get(key);
    if (t === undefined) {
      t = empty();
      this.byLine.set(key, t);
    }
    t.drawn++;
    const { ratio, width, height } = this.#a;
    if (box.x1 < 0 || box.y1 < 0 || box.x0 > width || box.y0 > height) {
      t.off++;
      return;
    }
    const size = Math.max(box.x1 - box.x0, box.y1 - box.y0) * ratio;
    t.sizes.push(size);
    if (size < 1) t.under1++;
    if (size < 3) t.under3++;
  }

  nodes(list: readonly SceneNode[], m: Mat): void {
    for (const n of list) this.#node(n, m);
  }

  #node(n: SceneNode, m: Mat): void {
    switch (n.kind) {
      case "shape":
        this.#count(n, shapeBoxUnder(m, n));
        return;
      case "text": {
        const b = n.box;
        this.#count(n, transformed(m, { x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.h }));
        return;
      }
      case "at":
        this.nodes(n.children, mul(m, n.matrix));
        return;
      case "group":
      case "clip":
        this.nodes(n.children, m);
        return;
      case "mask":
        this.nodes(n.mask, m);
        this.nodes(n.body, m);
        return;
      case "use": {
        const v = n.symbol;
        let p = this.byKey.get(v.key);
        if (p === undefined) {
          p = { uses: 0, versions: new Set(), shapes: 0 };
          this.byKey.set(v.key, p);
        }
        p.uses++;
        p.versions.add(v);
        if (v.kind === "symbol") {
          p.shapes += shapesIn(v.children);
          this.nodes(v.children, mul(m, [1, 0, 0, 1, n.x, n.y]));
        }
        return;
      }
      case "background":
      case "light":
      case "debug":
        return;
    }
  }
}

const pct = (a: number, b: number): string => (b === 0 ? "-" : `${String(Math.round((100 * a) / b))}%`);

function median(xs: readonly number[]): number {
  return xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0;
}

/** The source text of `file:line`, trimmed, or "" when unreadable. */
function sourceOf(fileLine: string, cache: Map<string, readonly string[]>): string {
  const m = /^(.*):(\d+)$/.exec(fileLine);
  if (m?.[1] === undefined || m[2] === undefined) return "";
  let lines = cache.get(m[1]);
  if (lines === undefined) {
    try {
      lines = readFileSync(m[1], "utf8").split("\n");
    } catch (e) {
      void e; // an unreadable source shows no text
      lines = [];
    }
    cache.set(m[1], lines);
  }
  const text = (lines[Number(m[2]) - 1] ?? "").trim();
  return text.length > 70 ? `${text.slice(0, 69)}…` : text;
}

/** The `--detail` block for one tick: the lines drawing the most, then the symbols. `rows` caps each table. */
export function detailReport(...[scene, a]: [Scene, { sites: WeakMap<SceneNode, CallSite> | undefined; ratio: number; rows?: number }]): string {
  const w = new Walk({ sites: a.sites, ratio: a.ratio, width: scene.width, height: scene.height });
  w.nodes(scene.children, IDENTITY);
  const rows = a.rows ?? 25;
  const lines = [...w.byLine.entries()].toSorted((x, y) => y[1].drawn - x[1].drawn);
  const total = lines.reduce((s, [, t]) => s + t.drawn, 0);
  const off = lines.reduce((s, [, t]) => s + t.off, 0);
  const u1 = lines.reduce((s, [, t]) => s + t.under1, 0);
  const u3 = lines.reduce((s, [, t]) => s + t.under3, 0);
  const shown = total - off;
  const cache = new Map<string, readonly string[]>();
  const out = [
    `detail: ${String(total)} shapes drawn (symbols counted per use); ${pct(off, total)} off the canvas; of those on it, ${pct(u1, shown)} under 1 device px, ${pct(u3, shown)} under 3`,
    "",
    "   drawn   share   off  <1px  <3px  median px  line",
  ];
  for (const [line, t] of lines.slice(0, rows)) {
    const on = t.drawn - t.off;
    const cols = [String(t.drawn).padStart(8), pct(t.drawn, total).padStart(7), pct(t.off, t.drawn).padStart(5), pct(t.under1, on).padStart(5), pct(t.under3, on).padStart(5), median(t.sizes).toFixed(1).padStart(10)];
    out.push(`${cols.join(" ")}  ${line}`, `${" ".repeat(50)}${sourceOf(line, cache)}`);
  }
  if (lines.length > rows) out.push(`   … ${String(lines.length - rows)} more lines`);
  const keys = [...w.byKey.entries()].toSorted((x, y) => y[1].shapes - x[1].shapes);
  out.push("", "symbols: total shapes, uses, versions, shapes per use", "");
  for (const [key, p] of keys.slice(0, rows)) {
    out.push(`${String(p.shapes).padStart(8)} ${String(p.uses).padStart(6)} ${String(p.versions.size).padStart(6)} ${(p.shapes / p.uses).toFixed(0).padStart(7)}  ${key}`);
  }
  if (keys.length > rows) out.push(`   … ${String(keys.length - rows)} more keys`);
  return out.join("\n");
}
