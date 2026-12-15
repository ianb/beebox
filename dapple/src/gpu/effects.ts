// Effects as a plan in device pixels. Lengths follow the transform where the
// group (or shape) is called (draft 2.2 section 4, decision 1): under an
// axis-aligned scale a blur stretches with each axis (σx, σy); under rotation
// with a uniform scale it stays round; a shadow's offset turns with the
// transform. A rotated non-uniform scale or a skew would need a blur along
// rotated axes, which the renderer does not build: it throws.
// Glow and shadow are made from the layer before the other effects (R5).
import type { Effects } from "../core/tea.js";
import type { ColorParser, Rgba } from "../scene/colors.js";
import { applyLinear, axisMap, axisScales, invert, maxScale, roundBlur } from "../scene/mat.js";
import type { Mat, PaperSettings } from "../scene/nodes.js";
import { premultiply } from "./paint.js";
import type { PainterlyPlan } from "./painterly.js";
import { painterlyPlanOf } from "./painterly.js";
import type { ShaderPlan } from "./shader-user.js";
import { shaderUnit } from "./shader-user.js";

const ADJUSTMENTS = ["hue", "saturation", "brightness", "contrast", "grayscale", "sepia", "invert"] as const;

/** A blur size in device pixels along each device axis (0 for none). */
export interface Sigma {
  readonly x: number;
  readonly y: number;
}

export interface FxPlan {
  /** Color adjustments in CSS filter order: [index into ADJUSTMENTS, value]. */
  readonly adjust: readonly (readonly [number, number])[];
  readonly blur: Sigma;
  /** `strength` builds the halo as `1 − (1 − blurred alpha)^strength`; any value 1..6, not only whole ones. */
  readonly glow: { readonly sigma: Sigma; readonly color: Rgba; readonly strength: number } | undefined;
  readonly shadow: { readonly dx: number; readonly dy: number; readonly sigma: Sigma; readonly color: Rgba } | undefined;
  /** Wash, hatching and paper, after the blur. */
  readonly painterly: PainterlyPlan | undefined;
  /** An author's shader, after the painterly effects. */
  readonly shader: ShaderPlan | undefined;
}

/**
 * The widest blur, glow or shadow σ the renderer draws, in device pixels, and the farthest a shadow's offset and blur
 * reach together. The recorder caps a blur at 100 in the call's coordinates; under a scale-up a device σ can still
 * pass this (blur 100 under scale 4 at ratio 2 is 800), and a layer grown three σ each side would be several thousand
 * pixels. Ratio 2 at scale 1 stays under it (200); the demos' widest is 92.
 */
export const MAX_DEVICE_SIGMA = 256;
export const MAX_DEVICE_REACH = 1024;

const times = (s: Sigma, k: number): Sigma => ({ x: s.x * k, y: s.y * k });
const widest = (s: Sigma): number => Math.max(s.x, s.y);
const capped = (s: Sigma): Sigma => ({ x: Math.min(s.x, MAX_DEVICE_SIGMA), y: Math.min(s.y, MAX_DEVICE_SIGMA) });
const offsetCap = (d: number, room: number): number => Math.max(-room, Math.min(room, d));

/**
 * The plan for `effects` called under device transform `matrix` (by `where`), how far it reaches past the layer's
 * content (device px), and whether a σ or a shadow's reach was cut to the device-space ceiling. `paper` is the
 * scope's (R9), `ratio` the pixel ratio.
 */
export function fxPlanOf(effects: Effects | undefined, a: { matrix: Mat; colors: ColorParser; where: string; ratio: number; paper: PaperSettings | undefined }): { plan: FxPlan | undefined; reach: number; clamped: boolean } {
  if (effects === undefined) return { plan: undefined, reach: 0, clamped: false };
  const planned = uncappedPlan(effects, a);
  const { plan } = planned;
  if (plan === undefined) return { ...planned, clamped: false };
  const blur = capped(plan.blur);
  const glow = plan.glow === undefined ? undefined : { ...plan.glow, sigma: capped(plan.glow.sigma) };
  const s = plan.shadow;
  const sSigma = s === undefined ? undefined : capped(s.sigma);
  const room = sSigma === undefined ? 0 : MAX_DEVICE_REACH - 3 * widest(sSigma);
  const shadow = s === undefined || sSigma === undefined ? undefined : { ...s, sigma: sSigma, dx: offsetCap(s.dx, room), dy: offsetCap(s.dy, room) };
  const clamped = widest(blur) < widest(plan.blur) || (glow !== undefined && widest(glow.sigma) < widest(plan.glow?.sigma ?? glow.sigma)) || (shadow !== undefined && s !== undefined && (widest(shadow.sigma) < widest(s.sigma) || shadow.dx !== s.dx || shadow.dy !== s.dy));
  if (!clamped) return { ...planned, clamped };
  const reach = Math.max(3 * widest(blur), glow === undefined ? 0 : 3 * widest(glow.sigma), shadow === undefined ? 0 : Math.max(Math.abs(shadow.dx), Math.abs(shadow.dy)) + 3 * widest(shadow.sigma), planned.bleed);
  return { plan: { ...plan, blur, glow, shadow }, reach: Math.ceil(reach) + 1, clamped };
}

/** A blur's σ per device axis: a round one by the scope's scale, two standard deviations each along its own axis. */
function blurSigma(blur: Effects["blur"], a: { matrix: Mat; where: string; scale: Sigma }): Sigma {
  const round = roundBlur(blur ?? 0);
  if (round !== undefined || blur === undefined || typeof blur === "number") return times(a.scale, round ?? 0);
  const map = axisMap(a.matrix, a.where);
  return map.swapped ? { x: map.x * blur[1], y: map.y * blur[0] } : { x: map.x * blur[0], y: map.y * blur[1] };
}

function uncappedPlan(effects: Effects, a: { matrix: Mat; colors: ColorParser; where: string; ratio: number; paper: PaperSettings | undefined }): { plan: FxPlan | undefined; reach: number; bleed: number } {
  const scale = axisScales(a.matrix, a.where);
  const toLocal = invert(a.matrix);
  const painterly = toLocal === undefined ? undefined : painterlyPlanOf(effects, { ...a, scale, toLocal });
  const adjust: (readonly [number, number])[] = [];
  for (const [i, key] of ADJUSTMENTS.entries()) {
    const v = effects[key];
    if (v !== undefined) adjust.push([i, v]);
  }
  const blur = blurSigma(effects.blur, { ...a, scale });
  let reach = 3 * widest(blur);
  let glow: FxPlan["glow"];
  if (effects.glow !== undefined) {
    const sigma = times(scale, effects.glow.blur);
    glow = { sigma, color: premultiply(a.colors(effects.glow.color)), strength: effects.glow.strength ?? 2 };
    reach = Math.max(reach, 3 * widest(sigma));
  }
  let shadow: FxPlan["shadow"];
  if (effects.shadow !== undefined) {
    const s = effects.shadow;
    const [ox, oy] = applyLinear(a.matrix, [s.x ?? 0, s.y ?? 0]);
    // Offsets are whole device pixels; fractional offsets are not resampled yet.
    shadow = { dx: Math.round(ox), dy: Math.round(oy), sigma: times(scale, s.blur ?? 0), color: premultiply(a.colors(s.color)) };
    reach = Math.max(reach, Math.max(Math.abs(shadow.dx), Math.abs(shadow.dy)) + 3 * widest(shadow.sigma));
  }
  // A bleed displaces reads by up to `bleed` along each local axis.
  const bleed = (effects.wash?.bleed ?? 0) * Math.SQRT2 * maxScale(a.matrix);
  reach = Math.max(reach, bleed);
  const shader = effects.shader === undefined || toLocal === undefined ? undefined : { ...shaderUnit(effects.shader), toLocal };
  const plan = withoutShader({ adjust, blur, glow, shadow, painterly, shader }, shader === undefined);
  return { plan, reach: Math.ceil(reach) + 1, bleed };
}

/** `plan` with its shader dropped when `drop` (not compiled here, or shaders off), or undefined when nothing is left. */
export function withoutShader(plan: FxPlan, drop: boolean): FxPlan | undefined {
  const p = drop ? { ...plan, shader: undefined } : plan;
  const empty = p.adjust.length === 0 && widest(p.blur) === 0 && p.glow === undefined && p.shadow === undefined && p.painterly === undefined && p.shader === undefined;
  return empty ? undefined : p;
}

function boxOf(lo: number, hi: number): Map<number, number> {
  const m = new Map<number, number>();
  for (let i = lo; i <= hi; i++) m.set(i, 1 / (hi - lo + 1));
  return m;
}

function convolve(a: Map<number, number>, b: Map<number, number>): Map<number, number> {
  const m = new Map<number, number>();
  for (const [i, x] of a) for (const [j, y] of b) m.set(i + j, (m.get(i + j) ?? 0) + x * y);
  return m;
}

/** A sampled Gaussian kernel (weights from the center outward, summing to 1 over both sides). */
export function gaussKernel(sigma: number): number[] {
  if (sigma <= 0) return [1];
  const r = Math.ceil(3 * sigma);
  const w = Array.from({ length: r + 1 }, (_, i) => Math.exp(-(i * i) / (2 * sigma * sigma)));
  const sum = 2 * w.reduce((s, x) => s + x, 0) - (w[0] ?? 0);
  return w.map((x) => x / sum);
}

/** The variance (px²) of `blurKernel(sigma)`, in closed form: a box w texels wide adds (w² − 1)/12, whatever its offset. */
export function blurVariance(sigma: number): number {
  if (sigma <= 0) return 0;
  if (sigma < 2) {
    let v = 0;
    for (const [i, w] of gaussKernel(sigma).entries()) v += 2 * w * i * i;
    return v;
  }
  const d = Math.floor((sigma * (3 * Math.sqrt(2 * Math.PI))) / 4 + 0.5);
  const box = (w: number): number => (w * w - 1) / 12;
  // An odd width: three boxes d wide; even: two d wide (offset half a texel each way) and one d + 1 wide.
  return d % 2 === 1 ? 3 * box(d) : 2 * box(d) + box(d + 1);
}

/**
 * Skia's blur kernel (what @napi-rs/canvas draws for CSS `blur`): the SVG
 * three-box approximation, box width ⌊σ·3·√(2π)/4 + 0.5⌋, two offset boxes and
 * a centered one when the width is even; a Gaussian below σ 2. Returns weights
 * from the center outward.
 */
export function blurKernel(sigma: number): number[] {
  if (sigma <= 0) return [1];
  if (sigma < 2) return gaussKernel(sigma);
  const d = Math.floor((sigma * (3 * Math.sqrt(2 * Math.PI))) / 4 + 0.5);
  const h = Math.floor(d / 2);
  const k = d % 2 === 1 ? convolve(convolve(boxOf(-h, h), boxOf(-h, h)), boxOf(-h, h)) : convolve(convolve(boxOf(-h, h - 1), boxOf(-h + 1, h)), boxOf(-h, h));
  const r = Math.max(...[...k.keys()].map((i) => Math.abs(i)));
  return Array.from({ length: r + 1 }, (_, i) => k.get(i) ?? 0);
}
