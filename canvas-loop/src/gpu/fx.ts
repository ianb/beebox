// Effect passes over one finished layer (R5 step 2): colour adjustments, blur,
// wash, hatching and paper (painterly.ts), an author's shader (shader-user.ts), then glow and shadow drawn beneath,
// both made from the layer as it was before the effects. One texture per pass; the compositing probe's shared pages are
// not built yet. A large glow, shadow or blur is drawn on a coarser grid (`blurFx`); bevel, lighting, wash and
// hatching blur at full resolution.
import { blurKernel, blurVariance, gaussKernel } from "./effects.js";
import type { FxPlan, Sigma } from "./effects.js";
import type { Frame } from "./frame.js";
import { beginPass, effectPass, storage } from "./frame.js";
import type { Job, R } from "./jobs.js";
import { heightOf, widthOf } from "./jobs.js";
import type { FxPipe } from "./pipelines.js";

interface Stage {
  /** One of the fixed effect pipelines, or a shader effect's (shader-user.ts), on the same bind group layouts. */
  readonly pipe: FxPipe | GPURenderPipeline;
  /** v[1] onward of the effect record (v[0] is the layer's region, v[9] its texture size). */
  readonly fields: readonly number[];
  readonly inputs: readonly GPUTexture[];
  readonly kernel?: ArrayLike<number>;
  /** Bound at group 2: testing mode's shader flags. */
  readonly extra?: GPUBindGroup;
  /** Texels each output pixel reads, for the work counters. */
  readonly taps: number;
}

export function runStage(s: Stage, a: { f: Frame; w: number; h: number }): GPUTexture {
  const { f, w, h } = a;
  const out = f.pool.acquire({ w, h, format: "rgba8unorm" });
  const rec = new Float32Array(40);
  rec.set([0, 0, w, h], 0);
  rec.set(s.fields, 4);
  rec.set([out.width, out.height], 36);
  const g0 = f.device.createBindGroup({ layout: f.pipes.f0, entries: [
    { binding: 0, resource: { buffer: storage(f, rec.buffer) } },
    { binding: 1, resource: { buffer: storage(f, new Float32Array(s.kernel ?? [1]).buffer) } },
  ] });
  const views = [0, 1, 2].map((i) => (s.inputs[i] ?? f.pipes.dummy).createView());
  const g1 = f.device.createBindGroup({ layout: f.pipes.f1, entries: views.map((resource, binding) => ({ binding, resource })) });
  const pass = beginPass(f, { tex: out, clear: true, kind: "effect" });
  pass.setPipeline(typeof s.pipe === "string" ? f.pipes.fx[s.pipe] : s.pipe);
  pass.setBindGroup(0, g0);
  pass.setBindGroup(1, g1);
  if (s.extra !== undefined) pass.setBindGroup(2, s.extra);
  pass.draw(6, 1, 0, 0);
  pass.end();
  effectPass(f, { w, h, taps: s.taps });
  return out;
}

/**
 * A separable blur: horizontal (σx) into a temporary layer, then vertical (σy). With `hold` (texels), reads
 * past it take the nearest texel inside it: the layer continues past the edge of what can be seen.
 */
export function blur2(src: GPUTexture, a: { sigma: Sigma; f: Frame; w: number; h: number; hold?: R | undefined; kernels?: { x: number[]; y: number[] } }): GPUTexture {
  const kx = a.kernels?.x ?? blurKernel(a.sigma.x);
  const ky = a.kernels?.y ?? blurKernel(a.sigma.y);
  const hold = a.hold === undefined ? [0, 0, 0, 0] : [a.hold.x0, a.hold.y0, a.hold.x1, a.hold.y1];
  const across = runStage({ pipe: "fxBlur", fields: [1, 0, 0, kx.length - 1, ...hold], inputs: [src], kernel: kx, taps: 2 * kx.length - 1 }, a);
  const down = runStage({ pipe: "fxBlur", fields: [0, 1, 0, ky.length - 1, ...hold], inputs: [across], kernel: ky, taps: 2 * ky.length - 1 }, a);
  a.f.pool.release(across);
  return down;
}

/** Above this σ (device px) a glow, shadow or blur is drawn on a grid of half the resolution along that axis. */
export const HALF_ABOVE = 4;
/** Above this σ, a quarter. */
export const QUARTER_ABOVE = 16;

const factorOf = (sigma: number): number => (sigma > QUARTER_ABOVE ? 4 : sigma > HALF_ABOVE ? 2 : 1);

/**
 * The Gaussian σ to blur the coarse grid with so the whole (mean of f×f, blur, bilinear back) spreads as the
 * full-resolution kernel does: the mean adds (f² − 1)/12 of variance and the bilinear read about (f² + 2)/12 on
 * average over phases, f²/4 in all. A Gaussian, not Skia's boxes: whole-texel box widths on the coarse grid would
 * miss the full kernel's spread by up to half a coarse texel.
 */
const coarseSigma = (sigma: number, f: number): number => Math.sqrt(Math.max(blurVariance(sigma) - (f * f) / 4, 0)) / f;

/**
 * A glow's, shadow's or `blur`'s separable blur of layer `src` (device rectangle `rect`): at full resolution while σ
 * is small, else on a coarser grid, each axis its own factor f. The grid is the job's device space (inside a kept
 * picture, raster space before the placement's whole-pixel translation): `rect` extended so both ends are multiples
 * of f, padded with transparency; each coarse texel is the mean of its f×f texels; the coarse layer is blurred with
 * σ/f (less what the resampling spreads); the result is read back bilinearly, coarse texel k's centre at (k + 0.5)·f,
 * and cropped to `rect`. Premultiplied throughout.
 */
export function blurFx(src: GPUTexture, a: { sigma: Sigma; f: Frame; rect: R }): GPUTexture {
  const { f, rect } = a;
  const w = widthOf(rect);
  const h = heightOf(rect);
  const k = { x: factorOf(a.sigma.x), y: factorOf(a.sigma.y) };
  if (f.fullBlur || (k.x === 1 && k.y === 1)) return blur2(src, { f, w, h, sigma: a.sigma });
  const g = { x0: Math.floor(rect.x0 / k.x) * k.x, y0: Math.floor(rect.y0 / k.y) * k.y, x1: Math.ceil(rect.x1 / k.x) * k.x, y1: Math.ceil(rect.y1 / k.y) * k.y };
  const cw = (g.x1 - g.x0) / k.x;
  const ch = (g.y1 - g.y0) / k.y;
  const grid = [k.x, k.y, rect.x0 - g.x0, rect.y0 - g.y0];
  const coarse = runStage({ pipe: "fxDown", fields: [...grid, w, h, 0, 0], inputs: [src], taps: k.x * k.y }, { f, w: cw, h: ch });
  // An axis at full resolution keeps its own kernel; a coarse one takes the matched Gaussian.
  const kernelOf = (s: number, by: number): number[] => (by === 1 ? blurKernel(s) : gaussKernel(coarseSigma(s, by)));
  const blurred = blur2(coarse, { f, w: cw, h: ch, sigma: a.sigma, kernels: { x: kernelOf(a.sigma.x, k.x), y: kernelOf(a.sigma.y, k.y) } });
  f.pool.release(coarse);
  const out = runStage({ pipe: "fxUp", fields: [...grid, cw, ch, 0, 0], inputs: [blurred], taps: 4 }, { f, w, h });
  f.pool.release(blurred);
  if (Math.max(k.x, k.y) === 4) f.stats.downBlurs.f4++;
  else f.stats.downBlurs.f2++;
  return out;
}

/** v[1] = (has shadow, has glow, dx, dy), v[2] shadow colour, v[3] glow colour, v[4].x glow strength. */
function combineFields(plan: FxPlan): number[] {
  const { glow, shadow } = plan;
  const head = [shadow === undefined ? 0 : 1, glow === undefined ? 0 : 1, shadow?.dx ?? 0, shadow?.dy ?? 0];
  return [...head, ...(shadow?.color ?? [0, 0, 0, 0]), ...(glow?.color ?? [0, 0, 0, 0]), glow?.strength ?? 1];
}

/** Apply `job.fx` to its layer `tex`; returns the result and releases what it no longer needs. */
export function encodeFx(job: Job, a: { tex: GPUTexture; f: Frame }): GPUTexture {
  const plan: FxPlan | undefined = job.fx;
  if (plan === undefined) return a.tex;
  const { f, tex } = a;
  const size = { f, w: widthOf(job.rect), h: heightOf(job.rect) };
  const temps: GPUTexture[] = [];
  let effected = tex;
  if (plan.adjust.length > 0) {
    effected = runStage({ pipe: "fxMatrix", fields: [plan.adjust.length, 0, 0, 0, ...plan.adjust.flatMap(([k, v]) => [k, v, 0, 0])], inputs: [tex], taps: 1 }, size);
    temps.push(effected);
  }
  if (plan.blur.x > 0 || plan.blur.y > 0) {
    effected = blurFx(effected, { f, rect: job.rect, sigma: plan.blur });
    temps.push(effected);
  }
  if (plan.painterly !== undefined) {
    // The wash and hatching read their layer as continuous past the edge of what can be seen (the canvas edge), so a
    // layer cut there gets no drying edge along it; edges inside the canvas still dry.
    const hold = job.seen === undefined ? undefined : { x0: job.seen.x0 - job.rect.x0, y0: job.seen.y0 - job.rect.y0, x1: job.seen.x1 - job.rect.x0, y1: job.seen.y1 - job.rect.y0 };
    effected = f.painterly.encode(plan.painterly, { f, src: effected, rect: job.rect, hold, blur: (t, sigma) => blur2(t, { ...size, sigma, hold }) });
    temps.push(effected);
  }
  if (plan.shader !== undefined) {
    effected = f.shaders.encode(plan.shader, { f, src: effected, rect: job.rect, slot: f.shaderFlags?.slots.get(job) ?? 0 });
    temps.push(effected);
  }
  let result = effected;
  const { glow, shadow } = plan;
  if (glow !== undefined || shadow !== undefined) {
    const g = glow === undefined ? undefined : blurFx(tex, { f, rect: job.rect, sigma: glow.sigma });
    const s = shadow === undefined ? undefined : blurFx(tex, { f, rect: job.rect, sigma: shadow.sigma });
    result = runStage({ pipe: "fxCombine", fields: combineFields(plan), inputs: [effected, s ?? f.pipes.dummy, g ?? f.pipes.dummy], taps: 1 + (s === undefined ? 0 : 1) + (g === undefined ? 0 : 1) }, size);
    for (const t of [g, s]) if (t !== undefined) f.pool.release(t);
  }
  for (const t of temps) if (t !== result) f.pool.release(t);
  if (result !== tex) f.pool.release(tex);
  return result;
}
