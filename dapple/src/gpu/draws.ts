// Encode one job: its items in order into its own layer (its clips are on the
// frame's clip pages, clip-pages.ts).
// A draw whose blend reads what is below (every mode but normal, add, screen
// and erase) ends the pass, copies its box of the layer, and blends in the
// shader (W3C formulas); the others are fixed-function blends. A smudge or wet
// stroke ends the pass and runs as a compute dispatch on the layer (R1).
import { blur2, encodeFx } from "./fx.js";
import type { Frame } from "./frame.js";
import { beginPass, storage } from "./frame.js";
import { GpuRenderError } from "../scene/errors.js";
import type { Item, Job } from "./jobs.js";
import type { Source } from "./work.js";
import { heightOf, inter, isEmpty, widthOf } from "./jobs.js";
import { resolveSize } from "./mesh-pass.js";
import type { ItemPipe } from "./pipelines.js";
import type { Rec } from "./records.js";
import { itemRecs, pack } from "./records.js";

const FIXED: Readonly<Partial<Record<number, ItemPipe>>> = { 0: "normal", 10: "add", 2: "screen" };

interface Textures {
  src?: GPUTexture | undefined;
  mask?: GPUTexture | undefined;
  clip?: GPUTexture | undefined;
  bd?: GPUTexture | undefined;
  atlas?: GPUTexture | undefined;
  aux?: GPUTexture | undefined;
  image?: GPUTexture | undefined;
}

/** The draw shader's texture bind group for `t` (kept between frames, bind-groups.ts). */
export function textures(f: Frame, t: Textures): GPUBindGroup {
  const d = f.pipes.dummy;
  return f.groups.get(f.pipes.g1, [t.src ?? d, t.mask ?? d, t.clip ?? d, t.bd ?? d, t.atlas ?? d, t.aux ?? d, t.image ?? d]);
}

/**
 * The textures one item's draws read, by the page each record needs (glyph
 * items may span pages). Shapes and marks bind both their coverage page and
 * their mark page, so a run of them shares one draw.
 */
function itemTextures(it: Item, f: Frame): { page: number; t: Textures }[] {
  const clip = it.clip?.page;
  const image = (p: { image?: Parameters<Frame["image"]>[0] }): GPUTexture | undefined => (p.image === undefined ? undefined : f.image(p.image));
  const pages = (a: { atlas: number; marks: number }): Textures => ({ atlas: f.atlas[a.atlas]?.tex, aux: f.markPages[a.marks]?.tex });
  switch (it.k) {
    case "shape":
      return [{ page: 0, t: { clip, image: image(it.paint), ...pages({ atlas: it.piece.slot?.page ?? 0, marks: 0 }) } }];
    case "layer":
      return [{ page: 0, t: { src: it.job.tex, mask: it.mask?.tex, clip } }];
    case "mark": {
      return [{ page: 0, t: { clip, image: image(it.paint), ...pages({ atlas: 0, marks: it.mark.slot?.page ?? 0 }) } }];
    }
    case "glyphs": {
      const used = [...new Set(it.quads.map((q) => q.cell.slot?.page ?? 0))];
      return used.map((page) => ({ page, t: { clip, aux: f.glyphPages[page]?.tex, image: image(it.paint) } }));
    }
    case "smear":
      return [];
  }
}

const TEXTURE_KEYS = ["src", "mask", "clip", "bd", "atlas", "aux", "image"] as const;
const sameTextures = (a: Textures, b: Textures): boolean => TEXTURE_KEYS.every((k) => a[k] === b[k]);

function pipeOf(it: Item): ItemPipe {
  return it.erase ? "erase" : (FIXED[it.mode] ?? "backdrop");
}

/** The pipeline for `pipe`: testing mode's peak-writing one when the frame measures peaks. */
function drawPipe(f: Frame, pipe: ItemPipe): GPURenderPipeline {
  return f.peaks === undefined ? f.pipes.draw[pipe] : f.peaks.pipes.draw[pipe];
}

/** A mark's records, carrying its peak slot when the frame measures peaks. */
function withPeak(recs: Rec[], peak: number | undefined): Rec[] {
  return peak === undefined ? recs : recs.map((r) => ({ ...r, peak }));
}

/** Release what `job`'s items held once the job is encoded; a drawn symbol tile is kept (another placement may read it). */
function releaseSources(job: Job, f: Frame): void {
  for (const it of job.items) {
    if (it.k !== "layer") continue;
    for (const src of [it.job, it.mask]) {
      if (src?.tex === undefined || src.keep !== undefined) continue;
      f.pool.release(src.tex);
      src.tex = undefined;
    }
  }
}

/** Who a composited layer is charged to: the group or shape it draws, else the symbol whose tile or turned layer it is. */
function layerSource(job: Job): Source | undefined {
  if (job.src !== undefined) return job.src;
  const symbol = job.symbol ?? job.keep?.version.key;
  // Its own key, apart from the symbol's drawing: laying a symbol down is judged even on the frame it is first drawn.
  return symbol === undefined ? undefined : { key: JSON.stringify(["placed", symbol]), label: `symbol ${JSON.stringify(symbol)} placed` };
}

const isBatch = (it: Item): boolean => it.k === "layer" && it.job.mesh !== undefined;

/** Work that runs between the layer's draw passes: a smudge or wet stroke (a compute dispatch), or a mesh batch (its own passes). */
function interruptOf(...[it, a]: [Item, { f: Frame; tex: GPUTexture; rect: Job["rect"] }]): (() => void) | undefined {
  if (it.k === "smear") return () => a.f.smear.encode(it.smear, { opacity: it.opacity ?? 1, f: a.f, tex: a.tex, rect: a.rect, clip: it.clip ?? undefined });
  if (it.k === "layer" && it.job.mesh !== undefined) return () => a.f.mesh(it.job, { tex: a.tex, rect: a.rect });
  return undefined;
}

function resolvePlacement(job: Job, f: Frame): boolean {
  const w = widthOf(job.rect);
  const h = heightOf(job.rect);
  // An isolated placement consisting solely of one mesh batch has no
  // backdrop, effects or other sources. Its resolve covers the entire layer.
  // Keep the final placement composite (clip, opacity, tint, blend) intact.
  const only = job.items.length === 1 ? job.items[0] : undefined;
  if (job.symbol !== undefined && only?.k === "layer" && only.job.mesh !== undefined && job.fx === undefined && job.light === undefined && job.bevel === undefined) {
    const size = resolveSize(w, h);
    const tex = f.pool.acquire({ ...(size ?? { w, h }), format: "rgba8unorm", exact: size !== undefined });
    f.mesh(only.job, { tex, rect: job.rect, replace: true });
    job.tex = tex;
    return true;
  }
  return false;
}

/** Encode `job` (its sources already encoded) and leave its finished layer in `job.tex`. */
export function encodeJob(job: Job, f: Frame): void {
  f.stats.jobs++;
  const w = widthOf(job.rect);
  const h = heightOf(job.rect);
  const most = f.device.limits.maxTextureDimension2D;
  if (w > most || h > most) throw new GpuRenderError({ detail: `the layer for ${job.name} is ${w}×${h} device px, larger than this GPU's largest texture (${most} px a side)` });
  if (resolvePlacement(job, f)) return;
  const tex = f.pool.acquire({ w, h, format: "rgba8unorm" });
  const peakOf = (it: Item): number | undefined => f.peaks?.slots.get(it);
  // A mesh batch has no records: it is drawn by its own passes in its place (`interruptOf`).
  const items = job.items.map((it) => ({ it, recs: isBatch(it) ? [] : withPeak(itemRecs(it, job.rect), peakOf(it)), box: inter(it.box, job.rect) })).filter((x) => !isEmpty(x.box));
  // Backdrop draws carry their copy's box.
  const itemRecsAll = items.map((x) => (pipeOf(x.it) === "backdrop" ? x.recs.map((r) => ({ ...r, bd: x.box })) : x.recs));
  const all: Rec[] = itemRecsAll.flat();
  const packed = pack(all, { rect: job.rect, tex });
  const g0 = f.groups.get(f.pipes.g0, [storage(f, packed.draws), storage(f, packed.stops), storage(f, packed.edges)]);
  let index = 0;
  const draw = (pass: GPURenderPassEncoder, a: { t: Textures; count: number }): void => {
    pass.setBindGroup(0, g0);
    pass.setBindGroup(1, textures(f, a.t));
    if (f.peaks !== undefined) pass.setBindGroup(2, f.peaks.group);
    pass.draw(6, a.count, 0, index);
    index += a.count;
    f.stats.draws++;
  };
  const held: GPUTexture[] = [];
  let pass = beginPass(f, { tex, clear: true, kind: "draw" });
  // Consecutive draws with one fixed-function pipeline and the same textures go out as one instanced draw.
  let pending: { pipe: ItemPipe; t: Textures; count: number } | undefined;
  const flush = (): void => {
    if (pending === undefined) return;
    pass.setPipeline(drawPipe(f, pending.pipe));
    draw(pass, pending);
    pending = undefined;
  };
  for (const [k, { it, box }] of items.entries()) {
    const recs = itemRecsAll[k] ?? [];
    const interrupt = interruptOf(it, { f, tex, rect: job.rect });
    if (interrupt !== undefined) {
      flush();
      pass.end();
      interrupt();
      pass = beginPass(f, { tex, clear: false, kind: "draw" });
      continue;
    }
    const pipe = pipeOf(it);
    if (it.k === "layer") f.work.charge("composited", widthOf(box) * heightOf(box) * (pipe === "backdrop" ? 2 : 1), layerSource(it.job));
    const groups = itemTextures(it, f);
    const only = groups.length === 1 ? groups[0] : undefined;
    if (pipe !== "backdrop" && only !== undefined) {
      if (pending?.pipe === pipe && sameTextures(pending.t, only.t)) pending.count += recs.length;
      else {
        flush();
        pending = { pipe, t: only.t, count: recs.length };
      }
      continue;
    }
    flush();
    let bd: GPUTexture | undefined;
    if (pipe === "backdrop") {
      pass.end();
      bd = f.pool.acquire({ w: widthOf(box), h: heightOf(box), format: "rgba8unorm" });
      f.enc.copyTextureToTexture({ texture: tex, origin: [box.x0 - job.rect.x0, box.y0 - job.rect.y0] }, { texture: bd }, [widthOf(box), heightOf(box)]);
      f.stats.copies++;
      held.push(bd);
      pass = beginPass(f, { tex, clear: false, kind: "draw" });
    }
    pass.setPipeline(drawPipe(f, pipe));
    if (only !== undefined || it.k !== "glyphs") {
      draw(pass, { t: { ...only?.t, bd }, count: recs.length });
      continue;
    }
    // Glyphs on several pages: one draw per glyph, with its page.
    for (const q of it.quads) {
      const g = groups.find((x) => x.page === (q.cell.slot?.page ?? 0));
      draw(pass, { t: { ...g?.t, bd }, count: 1 });
    }
  }
  flush();
  pass.end();
  for (const t of held) f.pool.release(t);
  releaseSources(job, f);
  const size = { f, w, h };
  // Effect passes from here on are this drawing's work.
  f.work.current = job.src;
  let out = tex;
  f.work.lighting = true;
  if (job.bevel !== undefined) out = f.light.bevel(job, { f, tex: out, plan: job.bevel, blur: (t, sigma) => blur2(t, { ...size, sigma }) });
  // R5: lighting first, then the group's effects.
  if (job.light !== undefined) out = f.light.light(job, { f, tex: out, plan: job.light.plan, mats: job.light.mats, blur: (t, a) => blur2(t, { f, ...a }) });
  f.work.lighting = false;
  job.tex = job.fx === undefined ? out : encodeFx(job, { tex: out, f });
  f.work.current = undefined;
}
