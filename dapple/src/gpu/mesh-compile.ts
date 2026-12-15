// The mesh path's compiled form (plan dapple-zoom-and-tile-cost, Track
// 4). A symbol is meshable when every node is a kind the path keeps: a flat
// shape (solid or gradient paint, plain stroke, normal blend), `background`,
// `at`, a `clip` whose shapes flatten to simple rings, an opaque normal group
// without effects (it composites as its children would), a `pixels`
// placement, a nested meshable symbol placed opaque and normal, text (glyph
// quads in the batch when its paints are solid), and text or a fill a mesh
// cannot hold (left over: lowered every frame). Its child
// list becomes a program of runs of up to 128 consecutive nodes and
// scopes for containers too big to bake into one chunk. Wide runs split
// again by extent at the flattening step (visitRuns). Each chunk compiles
// once per step in its list's own coordinates: triangles, a paint table,
// and commands in paint order. Chunks draw in order in the same batches.
import { pad, type Box } from "../scene/box.js";
import { inkBox } from "../scene/bounds.js";
import type { ColorParser } from "../scene/colors.js";
import { IDENTITY, det, maxScale, mul, transformPoints } from "../scene/mat.js";
import { childLists, needsShapeLayer } from "../scene/nodes.js";
import type { Geom, Mat, SymbolVersion, UseNode, SceneNode, ShapeNode } from "../scene/nodes.js";
import type { ClipMemo } from "./mesh-geometry.js";
import type { Chunk, Cmd } from "./mesh-builder.js";
import { Builder } from "./mesh-builder.js";
import { clipTris, fillTris, strokeTris } from "./mesh-geometry.js";

/** The coarsest flattening step, in device px per unit. */
export const MIN_STEP = 8;
/** The flattening step for a device scale: the octave at or above it, at least `MIN_STEP`. */
export const stepOf = (scale: number): number => (scale <= MIN_STEP || !Number.isFinite(scale) ? MIN_STEP : 2 ** Math.ceil(Math.log2(scale)));

/** Descendants past which a container is a scope of its own rather than baked into a chunk. */
const BAKE = 512;
/** Maximum siblings per run before spatial subdivision. */
const CHUNK_MAX = 128;

interface Run {
  readonly k: "chunk";
  readonly nodes: readonly SceneNode[];
  readonly box: Box | undefined;
}

export type Entry =
  | Run
  | { readonly k: "scope"; readonly m: Mat; readonly clip: readonly Geom[] | undefined; readonly wrap: (nodes: SceneNode[]) => SceneNode; readonly body: Program; readonly box: Box | undefined };

export interface Program {
  readonly entries: readonly Entry[];
}

const sizes = new WeakMap<SceneNode, number>();
function sizeOf(n: SceneNode): number {
  const hit = sizes.get(n);
  if (hit !== undefined) return hit;
  const [kids = []] = childLists(n, { mask: "skip", symbols: false });
  const size = 1 + kids.reduce((a, c) => a + sizeOf(c), 0);
  sizes.set(n, size);
  return size;
}

const plainNormal = (n: { blend: string; erase: boolean }): boolean => n.blend === "normal" && !n.erase;
/** Why a shape keeps its symbol on the tile path; undefined when the mesh path keeps it (any paint: solid or gradient). */
function shapeRefusal(n: ShapeNode): string | undefined {
  const s = n.style;
  if (s.brush !== undefined) return "brush";
  if (s.effects !== undefined) return "effects";
  if (needsShapeLayer(s)) return "translucent fill and stroke";
  return plainNormal(s) ? undefined : "blend or erase";
}

/** Why a placement inside a symbol keeps the symbol on the tile path: an image at any opacity draws as one quad; a symbol only opaque and normal. */
function placeRefusal(n: UseNode): string | undefined {
  if (n.tint !== undefined || n.multiply !== undefined || !plainNormal(n)) return "blended placement";
  return n.symbol.kind === "symbol" && n.opacity !== 1 ? "translucent placement" : undefined;
}

/** Why a node keeps its symbol on the tile path; undefined when the node is kept by the mesh path. */
function refusal(n: SceneNode): string | undefined {
  switch (n.kind) {
    case "shape":
      return shapeRefusal(n);
    case "group":
      return n.opacity !== 1 || n.blend !== "normal" || n.effects !== undefined || n.lighting !== undefined || n.clip !== undefined ? "isolating group" : undefined;
    case "text":
      return plainNormal(n) ? undefined : "blended text";
    case "use":
      return placeRefusal(n);
    case "mask":
    case "light":
      return n.kind;
    case "at":
    case "clip":
    case "background":
    case "debug":
      return undefined;
  }
}

/** Outcomes of `programOf` per child list: a program, or why the list keeps the tile path. */
const programs = new WeakMap<readonly SceneNode[], Program | string>();
const versionPrograms = new WeakMap<SymbolVersion, Program | string>();

/** `v`'s program, or why it stays on the tile path (the first reason met). A nested symbol placed in place must leave nothing over. */
export function versionProgram(v: SymbolVersion): Program | string {
  const hit = versionPrograms.get(v);
  if (hit !== undefined) return hit;
  const p = clipDepth(v.children) > MAX_CLIPS ? `more than ${String(MAX_CLIPS)} nested clips` : programOf(v.children);
  versionPrograms.set(v, p);
  return p;
}

/** Nested clips a mesh batch can hold: stencil levels are 8 bits, and a placement may sit inside a few. */
const MAX_CLIPS = 250;
const depths = new WeakMap<SceneNode, number>();

/** The deepest nesting of clips under `nodes`, nested symbols included. */
function clipDepth(nodes: readonly SceneNode[]): number {
  let most = 0;
  for (const n of nodes) {
    let d = depths.get(n);
    if (d === undefined) {
      const [list] = childLists(n, { mask: "skip", symbols: true });
      d = list === undefined ? 0 : clipDepth(list) + (n.kind === "clip" ? 1 : 0);
      depths.set(n, d);
    }
    most = Math.max(most, d);
  }
  return most;
}

function programOf(list: readonly SceneNode[]): Program | string {
  const hit = programs.get(list);
  if (hit !== undefined) return hit;
  const out = build(list);
  programs.set(list, out);
  return out;
}

/** Why some node under `nodes` keeps the symbol on the tile path (the first met), or undefined. */
function check(nodes: readonly SceneNode[]): string | undefined {
  for (const n of nodes) {
    const [list] = childLists(n, { mask: "skip", symbols: false });
    const why = refusal(n) ?? (list === undefined ? undefined : check(list));
    if (why !== undefined) return why;
    if (n.kind === "use" && n.symbol.kind === "symbol") {
      const p = versionProgram(n.symbol);
      if (typeof p === "string") return `nested symbol "${n.symbol.key}": ${p}`;
    }
  }
  return undefined;
}

/** Whether `inkBox` can miss ink in this node: a background (fills the placed symbol's box), text (bearings) or a placement (its translation snaps on the device). */
const unbounded = (n: SceneNode): boolean => n.kind === "background" || n.kind === "text" || n.kind === "use" || childLists(n, { mask: "skip", symbols: false }).some((list) => list.some(unbounded));

const boxOfNodes = (nodes: readonly SceneNode[]): Box | undefined => (nodes.some(unbounded) ? undefined : (inkBox(nodes) ?? undefined));

// Query a lazy tree of contiguous halves before compiling. The split depends
// only on the run and step, never the camera position. A node with unknown
// reach stays in order and cannot make either sibling unbounded. At most
// 2n-1 ranges per run, shared across all steps. Never cut inside a node.
const halves = new WeakMap<Run, readonly Run[] | null>();

function subruns(...[run, step]: [Run, number]): readonly Run[] | undefined {
  if (run.nodes.length < 2) return undefined;
  const b = run.box;
  // The minimum step includes zoomed-out views. Allow twice the span
  // there to avoid a buffer upload per small subject at fit.
  const limit = step === MIN_STEP ? 4096 : 2048;
  if (b !== undefined && Math.max(b.x1 - b.x0, b.y1 - b.y0) * step <= limit) return undefined;
  const hit = halves.get(run);
  if (hit !== undefined) return hit ?? undefined;
  if (b === undefined && run.nodes.every(unbounded)) {
    halves.set(run, null);
    return undefined;
  }
  const mid = Math.floor(run.nodes.length / 2);
  const pair = [run.nodes.slice(0, mid), run.nodes.slice(mid)].map((nodes): Run => ({ k: "chunk", nodes, box: boxOfNodes(nodes) }));
  halves.set(run, pair);
  return pair;
}

/** Visit in paint order until a visitor returns true. Omit visible for
 * decisions (nested left-overs) that must inspect even hidden ranges. */
export function visitRuns(...[run, a]: [Run, { step: number; visible?: (box: Box) => boolean; visit: (nodes: readonly SceneNode[]) => boolean | void }]): boolean {
  if (run.box !== undefined && a.visible?.(run.box) === false) return false;
  const pair = subruns(run, a.step);
  return pair === undefined ? a.visit(run.nodes) === true : pair.some((part) => visitRuns(part, a));
}

function build(list: readonly SceneNode[]): Program | string {
  const why = check(list);
  if (why !== undefined) return why;
  const entries: Entry[] = [];
  let run: SceneNode[] = [];
  const flush = (): void => {
    if (run.length > 0) entries.push({ k: "chunk", nodes: run, box: boxOfNodes(run) });
    run = [];
  };
  for (const n of list) {
    if ((n.kind === "at" || n.kind === "group" || n.kind === "clip") && sizeOf(n) > BAKE) {
      flush();
      const body = programOf(n.children);
      if (typeof body === "string") return body;
      const m = n.kind === "at" ? n.matrix : IDENTITY;
      const clip = n.kind === "clip" ? n.shapes : undefined;
      const wrap = (ns: SceneNode[]): SceneNode => (n.kind === "at" ? { kind: "at", name: undefined, hitPad: 0, matrix: n.matrix, children: ns } : n.kind === "clip" ? { kind: "clip", shapes: n.shapes, children: ns } : { ...n, children: ns });
      entries.push({ k: "scope", m, clip, wrap, body, box: boxOfNodes([n]) });
      continue;
    }
    if (run.length === CHUNK_MAX) flush();
    run.push(n);
  }
  flush();
  return { entries };
}

const fits = new WeakMap<readonly SceneNode[], Map<number, boolean>>();

/**
 * Whether every clip in a chunk's `nodes` (not inside nested symbols, which are their own programs) flattens at
 * `step` (under the `at` scales around it, as `compileChunk` flattens it) to simple rings the stencil can fill.
 */
export function chunkClipsFit(...[nodes, step, clips]: [readonly SceneNode[], number, (ClipMemo | undefined)?]): boolean {
  const memo = fits.get(nodes) ?? new Map<number, boolean>();
  fits.set(nodes, memo);
  const hit = memo.get(step);
  if (hit !== undefined) return hit;
  const walk = (ns: readonly SceneNode[], m: Mat): boolean => ns.every((n) => {
    if (n.kind === "clip") return n.shapes.every((g) => clipTris(g, { m, step, clips }) !== undefined) && walk(n.children, m);
    if (n.kind === "at") return walk(n.children, mul(m, n.matrix));
    return n.kind === "group" ? walk(n.children, m) : true;
  });
  const ok = walk(nodes, IDENTITY);
  memo.set(step, ok);
  return ok;
}

interface CompileOptions {
  readonly step: number;
  readonly colors: ColorParser;
  readonly clips?: ClipMemo | undefined;
}

/** A scope's clip members as stencil triangles in its list's coordinates at `step`; undefined if a member cannot be triangulated. */
export function clipChunk(...[shapes, a]: [readonly Geom[], CompileOptions]): Chunk | undefined {
  const tris = shapes.map((g) => clipTris(g, { m: IDENTITY, step: a.step, clips: a.clips }));
  if (!tris.every((t) => t !== undefined)) return undefined;
  const b = new Builder(a.colors, a.step);
  b.stencil(tris.flat());
  return b.finish();
}

interface Ctx {
  /** List coordinates ← this node's coordinates. */
  readonly m: Mat;
  readonly wrap: (nodes: SceneNode[]) => SceneNode[];
}

/** Left-over nodes and a box round their ink in list coordinates (text grown by half its size for bearings and halos); none for a background. */
function left(nodes: readonly SceneNode[]): Extract<Cmd, { k: "left" }> {
  const ink = inkBox(nodes);
  const grow = Math.max(4, ...textSizes(nodes).map((s) => s / 2));
  return { k: "left", nodes, box: ink === null ? undefined : pad(ink, grow) };
}

const textSizes = (nodes: readonly SceneNode[]): number[] => nodes.flatMap((n) => (n.kind === "text" ? [n.fontSize + (n.halo?.width ?? 0)] : n.kind === "at" || n.kind === "clip" || n.kind === "group" ? textSizes(n.children).map((s) => s * (n.kind === "at" ? maxScale(n.matrix) : 1)) : []));

/** One chunk's nodes at `step`: triangles, paints and commands in paint order. */
export function compileChunk(...[nodes, a]: [readonly SceneNode[], CompileOptions]): Chunk {
  const b = new Builder(a.colors, a.step);
  emit(nodes, { b, clips: a.clips, ctx: { m: IDENTITY, wrap: (ns) => ns } });
  return b.finish();
}

interface Emit {
  readonly b: Builder;
  readonly ctx: Ctx;
  readonly clips: ClipMemo | undefined;
}

function emit(...[nodes, a]: [readonly SceneNode[], Emit]): void {
  for (const n of nodes) node(n, a);
}

function node(...[n, a]: [SceneNode, Emit]): void {
  const { b, ctx } = a;
  switch (n.kind) {
    case "shape":
      shape(n, a);
      return;
    case "background":
      b.cmd({ k: "background", paint: n.paint, id: b.reserve() });
      return;
    case "at":
      emit(n.children, { b, clips: a.clips, ctx: { m: mul(ctx.m, n.matrix), wrap: (ns) => ctx.wrap([{ kind: "at", name: undefined, hitPad: 0, matrix: n.matrix, children: ns }]) } });
      return;
    case "group":
      emit(n.children, a);
      return;
    case "clip": {
      // chunkClipsFit proved every member can be tessellated at this step.
      const tris = n.shapes.flatMap((g) => clipTris(g, { m: ctx.m, step: b.step, clips: a.clips }) ?? []);
      const s = b.stencil(tris);
      const enter = b.cmd({ k: "enter", first: s.first, count: s.count, box: s.box, leave: -1 });
      emit(n.children, { b, clips: a.clips, ctx: { m: ctx.m, wrap: (ns) => ctx.wrap([{ kind: "clip", shapes: n.shapes, children: ns }]) } });
      const leave = b.cmd({ k: "leave", first: s.first, count: s.count });
      const e = b.cmds[enter];
      if (e?.k === "enter") b.cmds[enter] = { ...e, leave };
      return;
    }
    case "text": {
      // Solid text draws as glyph quads in the batch (a gradient fill or halo is left over to the ordinary path).
      if (typeof n.fill !== "string" || (n.halo !== undefined && typeof n.halo.paint !== "string")) {
        b.cmd(left(ctx.wrap([n])));
        return;
      }
      const glyphs = n.lines.reduce((s, l) => s + l.glyphs.length, 0);
      b.cmd({ k: "text", node: n, m: ctx.m, id: b.reserve(2 * glyphs), box: left(ctx.wrap([n])).box });
      return;
    }
    case "use": {
      const m = mul(ctx.m, [1, 0, 0, 1, n.x, n.y]);
      const v = n.symbol;
      if (v.kind === "symbol") {
        b.cmd({ k: "use", version: v, m, left: ctx.wrap([n]) });
        return;
      }
      const paint = b.imagePaint(m, n.opacity);
      if (paint === undefined) return;
      const quad = { pts: transformPoints(m, [0, 0, v.width, 0, v.width, v.height, 0, v.height]), off: undefined, idx: [0, 1, 2, 0, 2, 3] };
      const r = b.alone([quad], paint);
      b.cmd({ k: "image", first: r.first, count: r.count, box: r.box, image: v, m: n.fitted === true ? undefined : m });
      return;
    }
    case "debug":
    case "light":
    case "mask":
      return;
  }
}

function shape(...[n, a]: [ShapeNode, { b: Builder; ctx: Ctx }]): void {
  const { b, ctx } = a;
  const s = n.style;
  const scale = b.step * maxScale(ctx.m);
  const stroke = s.strokeWidth > 0 ? s.stroke : undefined;
  const outline = stroke !== undefined ? strokeTris(n.geom, { style: s, m: ctx.m, scale }) : [];
  const tris = s.fill === undefined ? null : fillTris(n.geom, { m: ctx.m, scale });
  if (tris === undefined || outline === undefined) {
    // Rings that cross or touch at this step, or stroke offsets a half float cannot hold: the whole shape (fill and
    // stroke, in order) is left over.
    b.cmd(left(ctx.wrap([n])));
    return;
  }
  if (s.fill !== undefined) {
    const paint = b.paintOf(s.fill, { opacity: s.opacity, m: ctx.m, hw: 0 });
    if (tris !== null && paint !== undefined) b.shape(tris, paint);
  }
  if (stroke === undefined) return;
  // The half-width in list units (the minimum drawn width's fade at anchors, where a piece has no offset).
  const paint = b.paintOf(stroke, { opacity: s.opacity, m: ctx.m, hw: (s.strokeWidth / 2) * Math.sqrt(Math.abs(det(ctx.m))) });
  if (paint !== undefined) b.shape(outline, paint);
}
