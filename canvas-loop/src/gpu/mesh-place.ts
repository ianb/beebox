// R7 through the mesh path (plan canvas-loop-zoom-and-tile-cost, Track 4):
// a meshable picture placed outside any picture's recording draws from kept
// chunks (mesh-cache.ts) under its exact device transform, as one composite.
// A plain placement (opacity 1, normal, no tint, multiply or erase, no
// enclosing clip) draws its chunks straight onto the target in order, which
// equals compositing its isolated layer (source-over is associative, and the
// stencil clips each sample in or out); consecutive plain placements share
// batches. Any other placement draws into a layer of its own that composites
// once with its options and enclosing clip. Text draws as glyph quads in the
// batch. Left-over nodes (gradient text, complex fills) end the batch and are
// lowered on the ordinary path in their place.
// Culling skips triangle ranges and clips whose device box misses what can be
// seen; chunks are compiled at the flattening step of their list's device
// scale. Whether a placement takes the path is decided before anything is
// drawn, from every chunk's clips at its step, so visibility never decides it.
import type { Box } from "../scene/bounds.js";
import { geomBox, transformed, versionRect } from "../scene/bounds.js";
import type { ColorParser } from "../scene/colors.js";
import { maxScale, mul } from "../scene/mat.js";
import { linearKey } from "../scene/hash.js";
import type { Mat, PictureVersion, PixelsVersion, PlaceNode, SceneNode } from "../scene/nodes.js";
import type { ClipMask, Job, R } from "./jobs.js";
import { EMPTY, inter, isEmpty, union } from "./jobs.js";
import { Builder } from "./mesh-builder.js";
import type { Cmd } from "./mesh-builder.js";
import type { GlyphCache, GlyphCell } from "./glyphs.js";
import { lineQuads } from "./text.js";
import type { Kept, MeshCache } from "./mesh-cache.js";
import type { Program } from "./mesh-compile.js";
import { chunkClipsFit, stepOf, versionProgram } from "./mesh-compile.js";
import type { MeshDraws, Op } from "./mesh-pass.js";
import { clipBox } from "./rings.js";
import { modeOf } from "./place-pictures.js";
import { IDS } from "./shader-mesh.js";
import { nestedOf, snap, snapped } from "./mesh-nested.js";
import type { RasterCache } from "./rasters.js";
import type { ImageCache } from "./images.js";
import type { PlacerMemo } from "./mesh-still.js";
import { isLarge, remember, stillKey } from "./mesh-still.js";

export interface MeshTarget {
  readonly job: Job;
  readonly clip: ClipMask | null;
  readonly visible: R;
}

/** How left-over nodes are lowered: onto `job`, under `m` (the placed version's coordinates → device px). */
export type LowerLeft = (...a: [readonly SceneNode[], { job: Job; m: Mat; version: PictureVersion; visible: R }]) => void;

/** A batch being filled: its job, the next free shape id, and the item that composites it. */
interface Batch {
  readonly job: Job & { mesh: MeshDraws };
  next: number;
}

interface Walk {
  readonly target: Job;
  /** What can be seen: the target's visible region inside every open clip's device box. */
  cull: R;
  readonly lower: LowerLeft;
  /** The placed (top) version and its device transform, for left-overs. */
  readonly top: { readonly version: PictureVersion; readonly m: Mat };
  /** Open clips, outermost first: replayed when a new batch starts; each keeps the cull region outside it. */
  readonly clips: { kept: Kept; first: number; count: number; m: Mat; outside: R }[];
  /** The chunks and clips drawn from, and the images. */
  readonly used: Kept[];
  readonly images: PixelsVersion[];
}

export class MeshPlacer {
  readonly #cache: MeshCache;
  readonly #colors: ColorParser;
  /** The open batch per target job: the target's last item while it is. */
  readonly #open = new WeakMap<Job, Batch>();
  /** Placements drawn from meshes this frame, and why others were not (by picture key). */
  readonly stats = { placements: 0, still: 0, refused: new Map<string, string>() };

  readonly #glyphs: GlyphCache;
  /** Glyph cells this frame's glyph ops use: packed on the glyph pages with the frame's own (renderer.ts). */
  readonly cells = new Set<GlyphCell>();

  readonly #memo: PlacerMemo;

  readonly #rasters: RasterCache;
  readonly #images: ImageCache;

  constructor(a: { cache: MeshCache; colors: ColorParser; glyphs: GlyphCache; memo: PlacerMemo; rasters: RasterCache; images: ImageCache }) {
    this.#memo = a.memo;
    this.#rasters = a.rasters;
    this.#images = a.images;
    this.#cache = a.cache;
    this.#colors = a.colors;
    this.#glyphs = a.glyphs;
  }

  /** Place `n` from meshes; false when it takes the tile path. */
  place(...[n, a]: [PlaceNode, { version: PictureVersion; m: Mat; here: MeshTarget; lower: LowerLeft }]): boolean {
    const p = versionProgram(a.version);
    if (typeof p === "string") {
      this.stats.refused.set(a.version.key, p);
      return false;
    }
    if (!this.#fits(p, a.m)) {
      this.stats.refused.set(a.version.key, "a clip that is not one simple ring at this scale");
      return false;
    }
    this.stats.placements++;
    // A large picture draws into a layer of its own, which a still frame keeps (mesh-still.ts).
    const still = isLarge(a.version) ? stillKey(a.m, a.here.visible) : undefined;
    const kept = still === undefined ? undefined : this.#rasters.kept(a.version, still);
    if (still !== undefined && kept !== undefined) {
      this.stats.still++;
      this.#memo.still.reused(a.version, still, { cache: this.#cache, images: this.#images });
      this.#composite(n, { here: a.here, job: { name: `kept layer of "${a.version.key}" (meshes)`, rect: kept.rect, items: [], clips: [], fx: undefined, tex: kept.tex, picture: a.version.key } });
      return true;
    }
    const keep = still !== undefined && this.#memo.still.again(a.version, still);
    const plain = still === undefined && n.opacity === 1 && n.blend === "normal" && !n.erase && n.tint === undefined && n.multiply === undefined && a.here.clip === null;
    const target: Job = plain ? a.here.job : { name: `place picture "${a.version.key}" (meshes)`, rect: EMPTY, items: [], clips: [], fx: undefined, picture: a.version.key };
    const walk: Walk = { target, cull: a.here.visible, lower: a.lower, top: { version: a.version, m: a.m }, clips: [], used: [], images: [] };
    this.#program(p, { walk, m: a.m, version: a.version, vm: a.m, wrap: (ns) => ns });
    if (still !== undefined) this.#memo.still.drawn(a.version, still, walk);
    if (target === a.here.job) return true;
    let rect = EMPTY;
    for (const it of target.items) if (!it.erase) rect = union(rect, it.box);
    target.rect = inter(rect, a.here.visible);
    if (keep) {
      this.#memo.still.kept(a.version, still);
      if (isEmpty(target.rect)) this.#rasters.store(a.version, { key: still, rect: EMPTY, tex: undefined });
      else target.keep = { version: a.version, key: still };
    }
    this.#composite(n, { here: a.here, job: target });
    return true;
  }

  /** Composite `job`, the placement's own layer, onto its target with the placement's options and enclosing clip. */
  #composite(...[n, a]: [PlaceNode, { here: MeshTarget; job: Job }]): void {
    if (isEmpty(a.job.rect)) return;
    const colour = (css: string | undefined): readonly [number, number, number, number] | undefined => (css === undefined ? undefined : this.#colors(css));
    const box = clipBox(a.here.clip, a.job.rect);
    if (!isEmpty(box)) a.here.job.items.push({ k: "layer", job: a.job, mask: undefined, opacity: n.opacity, mode: modeOf(n.blend), erase: n.erase, box, clip: a.here.clip, tint: colour(n.tint), multiply: colour(n.multiply) });
  }

  /** Whether every chunk's clips (nested pictures' included) are simple rings at the chunk's step under `m`. */
  #fits(...[p, m]: [Program, Mat]): boolean {
    return remember(this.#memo.fitting, { p, key: linearKey(m) }, () => p.entries.every((e) => {
      const step = stepOf(maxScale(m));
      if (e.k === "scope") return (e.clip === undefined || this.#cache.clip(e.clip, { step, colors: this.#colors }) !== undefined) && this.#fits(e.body, mul(m, e.m));
      if (!chunkClipsFit(e.nodes, step)) return false;
      return nestedOf(e.nodes, m).every(([v, vm]) => {
        const q = versionProgram(v);
        return typeof q !== "string" && this.#fits(q, vm);
      });
    }));
  }

  #batch(w: Walk): Batch {
    const last = w.target.items.at(-1);
    const open = this.#open.get(w.target);
    if (open !== undefined && last?.k === "layer" && last.job === open.job) return open;
    const job: Job & { mesh: MeshDraws } = { name: "mesh batch", rect: EMPTY, items: [], clips: [], fx: undefined, mesh: { ops: [] } };
    const b: Batch = { job, next: 0 };
    w.target.items.push({ k: "layer", job, mask: undefined, opacity: 1, mode: 0, erase: false, box: EMPTY, clip: null });
    this.#open.set(w.target, b);
    // A new batch starts with an empty stencil: enter the open clips again.
    for (const [i, c] of w.clips.entries()) job.mesh.ops.push({ k: "enter", kept: c.kept, first: c.first, count: c.count, m: c.m, level: i + 1 });
    return b;
  }

  /** Add `op` to the open batch, growing its layer by `box` (device px) when it draws. */
  #op(...[w, op, box]: [Walk, Op, R | undefined]): void {
    const b = this.#batch(w);
    const ops = b.job.mesh.ops;
    const prev = ops.at(-1);
    // A draw that continues the last one's index range in the same chunk, transform, ids and clip level joins it.
    if (op.k === "draw" && prev?.k === "draw" && prev.kept === op.kept && prev.m === op.m && prev.base === op.base && prev.level === op.level && prev.first + prev.count === op.first) ops[ops.length - 1] = { ...prev, count: prev.count + op.count, box: union(prev.box, op.box) };
    else ops.push(op);
    if (op.k === "image") w.images.push(op.image);
    if (box === undefined || isEmpty(box)) return;
    b.job.rect = union(b.job.rect, box);
    const items = w.target.items;
    const last = items.at(-1);
    if (last?.k === "layer" && last.job === b.job) items[items.length - 1] = { ...last, box: b.job.rect };
  }

  /** A fresh range of `n` shape ids in the open batch (a new batch when this one is full). */
  #ids(...[w, n]: [Walk, number]): number {
    let b = this.#batch(w);
    if (b.next + n > IDS) {
      this.#open.delete(w.target);
      b = this.#batch(w);
    }
    const base = b.next;
    b.next += n;
    return base;
  }

  #device(...[m, box, w]: [Mat, Box, Walk]): R {
    const d = transformed(m, box);
    return inter({ x0: Math.floor(d.x0) - 2, y0: Math.floor(d.y0) - 2, x1: Math.ceil(d.x1) + 2, y1: Math.ceil(d.y1) + 2 }, w.cull);
  }

  #program(...[p, a]: [Program, { walk: Walk; m: Mat; version: PictureVersion; vm: Mat; wrap: (ns: SceneNode[]) => SceneNode[] }]): void {
    const w = a.walk;
    const step = stepOf(maxScale(a.m));
    for (const e of p.entries) {
      if (e.box !== undefined && isEmpty(this.#device(a.m, e.box, w))) continue;
      if (e.k === "chunk") {
        const kept = this.#cache.chunk(e.nodes, { step, colors: this.#colors });
        w.used.push(kept);
        this.#chunk(kept, a);
        continue;
      }
      const clip = e.clip === undefined ? undefined : this.#cache.clip(e.clip, { step, colors: this.#colors });
      if (clip !== undefined) w.used.push(clip);
      const cbox = e.clip === undefined ? undefined : e.clip.map(geomBox).reduce((u, b) => ({ x0: Math.min(u.x0, b.x0), y0: Math.min(u.y0, b.y0), x1: Math.max(u.x1, b.x1), y1: Math.max(u.y1, b.y1) }));
      if (clip !== undefined && cbox !== undefined) this.#enter(w, { kept: clip, first: 0, count: clip.chunk.indices.length, m: a.m, box: this.#device(a.m, cbox, w) });
      this.#program(e.body, { ...a, m: mul(a.m, e.m), wrap: (ns) => a.wrap([e.wrap(ns)]) });
      if (clip !== undefined) this.#leave(w);
    }
  }

  /** Whether `p` under `m` holds left-over nodes at its steps (nested pictures' included); decided per step, whatever can be seen. */
  #leaves(...[p, m]: [Program, Mat]): boolean {
    const step = stepOf(maxScale(m));
    // Keyed by the whole linear part: nested pictures' steps follow their own scales under it.
    return remember(this.#memo.leaving, { p, key: linearKey(m) }, () => p.entries.some((e) => {
      if (e.k === "scope") return this.#leaves(e.body, mul(m, e.m));
      const cmds = this.#cache.chunk(e.nodes, { step, colors: this.#colors }).chunk.cmds;
      return cmds.some((c) => c.k === "left" || (c.k === "place" && ((q) => typeof q !== "string" && this.#leaves(q, mul(m, c.m)))(versionProgram(c.version))));
    }));
  }

  /** Enter a clip whose device box is `box`: what can be seen narrows to it until the matching leave. */
  #enter(...[w, c]: [Walk, { kept: Kept; first: number; count: number; m: Mat; box: R }]): void {
    const open = { kept: c.kept, first: c.first, count: c.count, m: c.m, outside: w.cull };
    w.clips.push(open);
    w.cull = c.box;
    this.#op(w, { k: "enter", kept: c.kept, first: c.first, count: c.count, m: c.m, level: w.clips.length }, undefined);
  }

  #leave(w: Walk): void {
    const c = w.clips.at(-1);
    if (c === undefined) return;
    this.#op(w, { k: "leave", kept: c.kept, first: c.first, count: c.count, m: c.m, level: w.clips.length }, undefined);
    w.clips.pop();
    w.cull = c.outside;
  }

  #chunk(...[kept, a]: [Kept, { walk: Walk; m: Mat; version: PictureVersion; vm: Mat; wrap: (ns: SceneNode[]) => SceneNode[] }]): void {
    const w = a.walk;
    const cmds = kept.chunk.cmds;
    // The chunk's shape ids take a fresh range in each batch it draws into.
    let base: { job: Job; at: number } | undefined;
    const idBase = (): number => {
      const open = this.#batch(w);
      if (base?.job === open.job) return base.at;
      const at = this.#ids(w, kept.chunk.shapes);
      base = { job: this.#batch(w).job, at };
      return at;
    };
    for (let i = 0; i < cmds.length; i++) {
      const c = cmds[i];
      if (c === undefined) continue;
      switch (c.k) {
        case "tris":
        case "image": {
          const box = this.#device(a.m, c.box, w);
          if (isEmpty(box)) break;
          const at = idBase();
          this.#op(w, c.k === "image" ? { k: "image", kept, first: c.first, count: c.count, m: snapped(a.m, c.m), base: at, level: w.clips.length, image: c.image, box } : { k: "draw", kept, first: c.first, count: c.count, m: a.m, base: at, level: w.clips.length, box }, box);
          break;
        }
        case "enter": {
          const box = this.#device(a.m, c.box, w);
          if (isEmpty(box)) i = c.leave;
          else this.#enter(w, { kept, first: c.first, count: c.count, m: a.m, box });
          break;
        }
        case "leave":
          this.#leave(w);
          break;
        case "left":
          // Left-over nodes out of sight draw nothing: they neither end the batch nor lower.
          if (c.box !== undefined && isEmpty(this.#device(a.m, c.box, w))) break;
          // Left-over nodes end the batch: the next draw starts a new one.
          this.#open.delete(w.target);
          base = undefined;
          w.lower(a.wrap([...c.nodes]), { job: w.target, m: w.top.m, version: w.top.version, visible: w.cull });
          break;
        case "text":
          if (c.box !== undefined && isEmpty(this.#device(a.m, c.box, w))) break;
          this.#text(c, { walk: w, m: mul(a.m, c.m), base: idBase() + c.id });
          break;
        case "background":
          // Its id is the chunk's, in paint order, so batches do not depend on where chunks were cut.
          this.#background(c.paint, { ...a, base: idBase() + c.id });
          break;
        case "place": {
          const q = versionProgram(c.version);
          if (typeof q === "string") break;
          const vm = snap(mul(a.m, c.m));
          if (this.#leaves(q, vm)) {
            // A nested picture with left-over nodes at this step is not drawn in place: the placement itself is
            // lowered on the ordinary path (as a tile), in this frame's place. Only the top picture's frame gets here,
            // since a picture holding such a placement has left-overs itself.
            this.#open.delete(w.target);
            base = undefined;
            w.lower(a.wrap([...c.left]), { job: w.target, m: w.top.m, version: w.top.version, visible: w.cull });
            break;
          }
          this.#program(q, { walk: w, m: vm, version: c.version, vm, wrap: a.wrap });
          base = undefined;
          break;
        }
      }
    }
  }

  /** Text as glyph quads under device transform `m`, in the ordinary path's order (each line's halo, then its fill), each glyph its own id. */
  #text(...[c, a]: [Extract<Cmd, { k: "text" }>, { walk: Walk; m: Mat; base: number }]): void {
    const n = c.node;
    const visible = { x0: a.walk.cull.x0 - 2, y0: a.walk.cull.y0 - 2, x1: a.walk.cull.x1 + 2, y1: a.walk.cull.y1 + 2 };
    const key = [...a.m, visible.x0, visible.y0, visible.x1, visible.y1].join(",");
    const kept = this.#memo.quads.get(c);
    const lines = kept?.key === key ? kept.lines : n.lines.flatMap((line) => (n.halo === undefined ? [false] : [true, false]).map((halo) => lineQuads(n, { line, halo, matrix: a.m, glyphs: this.#glyphs, visible })));
    if (kept?.key !== key) this.#memo.quads.set(c, { key, lines });
    let first = 0;
    let k = 0;
    for (const line of n.lines) {
      for (const halo of n.halo === undefined ? [false] : [true, false]) {
        const css = halo ? n.halo?.paint : n.fill;
        const quads = lines[k++] ?? [];
        if (typeof css === "string" && quads.length > 0) {
          const [r, g, b, al] = this.#colors(css);
          for (const q of quads) this.cells.add(q.cell);
          const box = quads.reduce((u, q) => union(u, q.box), EMPTY);
          this.#op(a.walk, { k: "glyphs", quads, color: [r * al, g * al, b * al, al], base: a.base + first, level: a.walk.clips.length, box }, box);
        }
        first += line.glyphs.length;
      }
    }
  }

  /** `background`: the placed version's box filled under its placement, drawn from a chunk made this frame. */
  #background(...[paint, a]: [Parameters<Builder["paintOf"]>[0], { walk: Walk; version: PictureVersion; vm: Mat; base: number }]): void {
    const w = a.walk;
    const r = versionRect(a.version);
    const b = new Builder(this.#colors, 1);
    const at = b.paintOf(paint, { m: [1, 0, 0, 1, 0, 0], hw: 0 });
    if (at === undefined) return;
    const tri = b.alone([{ pts: [r.x0, r.y0, r.x1, r.y0, r.x1, r.y1, r.x0, r.y1], off: undefined, idx: [0, 1, 2, 0, 2, 3] }], at);
    const kept: Kept = { chunk: b.finish(), gpu: undefined, frame: 0 };
    const box = this.#device(a.vm, tri.box, w);
    if (isEmpty(box)) return;
    this.#op(w, { k: "draw", kept, first: tri.first, count: tri.count, m: a.vm, base: a.base, level: w.clips.length, box }, box);
  }
}
