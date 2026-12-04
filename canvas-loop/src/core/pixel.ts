// Pixel art (docs/pixel-art.md): hue-shifted color ramps, one per material, and
// the WGSL for two shader effects. A material layer's shader maps the gray drawn
// inside its group to steps of its ramp, with speckle and a fine dither between
// neighboring steps. A snap shader maps every pixel of its group to the nearest
// palette color. Both are plain strings for `effects: { shader: { code } }`;
// changing values go in `inputs`, never in the code.
import { type Oklch, toSrgb } from "./color.js";
import { SketchUsageError } from "./errors.js";

/** The most colors `snapShader` takes: its loop runs once per color, and a shader's loops stop at 256 iterations per pixel (`ITERATION_LIMIT`). */
export const MAX_PALETTE = 240;
/** The longest shader code the engine accepts (`MAX_SHADER_CHARS`). */
export const SHADER_CHAR_LIMIT = 16_384;

/** A ramp: lightness from `dark` to `light` in `steps` (default 10), one `chroma` and `hue` for the material. */
export interface RampSpec {
  readonly dark: number;
  readonly light: number;
  readonly chroma: number;
  readonly hue: number;
  readonly steps?: number;
  /** The hue the darks lean toward (default 275, blue-violet). */
  readonly coolHue?: number;
  /** The hue the lights lean toward (default 85, yellow). */
  readonly warmHue?: number;
}

/** A material layer's shader options. */
export interface RampShaderOptions {
  /** The share of pixels moved one step up or down, fixed to their position (default 0). */
  readonly speckle?: number;
  /** How much of each step's width, centered on its edge, is dithered between the two steps, 0..1 (default 1: the whole step, a soft ordered blend; 0: hard bands). */
  readonly dither?: number;
  /** A WGSL f32 expression in `p` (the pixel's floored position) added to the drawn gray: light, waves (default none). It may read `inputs`. */
  readonly light?: string;
  /** WGSL functions the `light` expression calls. */
  readonly helpers?: string;
}

function finite(name: string, ...values: readonly number[]): void {
  if (values.some((v) => !Number.isFinite(v))) throw new SketchUsageError({ detail: `${name}: every number must be finite` });
}

/** `h` turned `k` of the short way toward `to` (degrees). */
function turn(...args: [h: number, to: number, k: number]): number {
  const [h, to, k] = args;
  const wrap = (d: number): number => ((d % 360) + 360) % 360;
  return wrap(wrap(h) + (wrap(wrap(to) - wrap(h) + 180) - 180) * k);
}

/**
 * A ramp, dark to light. The darks lean toward `coolHue` and keep their chroma;
 * the lights lean toward `warmHue`; chroma peaks in the middle and eases off at
 * the very top. Lightness rises evenly from `dark` to `light`.
 */
export function ramp(spec: RampSpec): Oklch[] {
  const steps = spec.steps ?? 10;
  const cool = spec.coolHue ?? 275;
  const warm = spec.warmHue ?? 85;
  finite("ramp", spec.dark, spec.light, spec.chroma, spec.hue, steps, cool, warm);
  if (!Number.isInteger(steps) || steps < 2) throw new SketchUsageError({ detail: `ramp: steps must be a whole number of at least 2, got ${steps}` });
  if (!(spec.dark < spec.light)) throw new SketchUsageError({ detail: `ramp: dark (${spec.dark}) must be below light (${spec.light})` });
  return Array.from({ length: steps }, (_, i) => {
    const k = i / (steps - 1);
    const hue = turn(turn(spec.hue, cool, 0.28 * (1 - k)), warm, 0.22 * k);
    const chroma = spec.chroma * (0.8 + 0.45 * Math.sin(Math.PI * k)) * (k > 0.85 ? 0.8 : 1);
    return [spec.dark + (spec.light - spec.dark) * k, chroma, hue] as const;
  });
}

/** A CSS gray for drawing inside a material layer: `l` is the lighting, 0 (darkest step) to 1 (lightest). */
export function gray(...args: [l: number, alpha?: number]): string {
  const [l, alpha] = args;
  const v = Math.round(Math.min(1, Math.max(0, l)) * 255);
  return `rgba(${v},${v},${v},${alpha ?? 1})`;
}

/** WGSL helpers every pixel shader here includes: `hash2(p)` 0..1 per point, `ign(p)` interleaved gradient noise, `bayer4(p)` the 4 × 4 ordered threshold, 0..1. */
export const WGSL_NOISE = `
fn hash2(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn ign(p: vec2f) -> f32 { return fract(52.9829189 * fract(0.06711056 * p.x + 0.00583715 * p.y)); }
const BAYER4 = array<f32, 16>(0., 8., 2., 10., 12., 4., 14., 6., 3., 11., 1., 9., 15., 7., 13., 5.);
fn bayer4(p: vec2f) -> f32 { let q = vec2u(p - 4.0 * floor(p / 4.0)); return (BAYER4[q.y * 4u + q.x] + 0.5) / 16.0; }`;

const vec3 = (c: Oklch): string => `vec3f(${toSrgb(c).map((x) => x.toFixed(4)).join(", ")})`;

function checkColors(name: string, colors: readonly Oklch[]): void {
  if (colors.length === 0) throw new SketchUsageError({ detail: `${name}: needs at least one color` });
  for (const c of colors) finite(name, ...c);
}

function sized(name: string, code: string): string {
  if (code.length > SHADER_CHAR_LIMIT) throw new SketchUsageError({ detail: `${name}: the shader code is ${code.length} characters; the engine takes at most ${SHADER_CHAR_LIMIT}` });
  return code;
}

/**
 * The shader for one material layer. Draw the material in grays inside the group
 * (`gray(l)`; shadows as translucent black, highlights as translucent white): the
 * shader adds `light`, maps the result to `r`'s steps, moves a `speckle` share of
 * pixels a step, and dithers near each step's edge. Pixels are fixed to their
 * position, so the texture does not crawl between frames.
 */
export function rampShader(...args: [r: readonly Oklch[], options?: RampShaderOptions]): string {
  const [r, options] = args;
  checkColors("rampShader", r);
  const speckle = options?.speckle ?? 0;
  const dither = options?.dither ?? 1;
  finite("rampShader", speckle, dither);
  if (speckle < 0 || speckle > 1 || dither < 0 || dither > 1) throw new SketchUsageError({ detail: "rampShader: speckle and dither are 0..1" });
  const n = r.length;
  return sized("rampShader", `${WGSL_NOISE}
${options?.helpers ?? ""}
const RAMP = array<vec3f, ${n}>(${r.map(vec3).join(", ")});
fn shade(px: Pixel) -> vec3f {
  let p = floor(px.pos);
  let l = px.color.r + (${options?.light ?? "0.0"});
  var t = clamp(l, 0.0, 0.999) * ${n}.0 - 0.5;
  if (hash2(p + vec2f(17.0, 3.0)) < ${speckle.toFixed(4)}) { t += select(-1.0, 1.0, hash2(p + vec2f(5.0, 9.0)) > 0.55); }
  let i = floor(t);
  let thr = 0.5 + (bayer4(p) - 0.5) * ${dither.toFixed(4)};
  return RAMP[u32(clamp(i + select(0.0, 1.0, t - i > thr), 0.0, ${n - 1}.0))];
}`);
}

/**
 * The shader for an outer group: every pixel to the nearest color of `palette`
 * (weighted RGB distance), so antialiased edges and translucent overlaps come out
 * as palette colors. It keeps alpha and reaches only what is inside the group.
 */
export function snapShader(palette: readonly Oklch[]): string {
  checkColors("snapShader", palette);
  if (palette.length > MAX_PALETTE) throw new SketchUsageError({ detail: `snapShader: ${palette.length} colors; the most is ${MAX_PALETTE} (a shader's loops stop at 256 iterations per pixel)` });
  const n = palette.length;
  return sized("snapShader", `
const PALETTE = array<vec3f, ${n}>(${palette.map(vec3).join(", ")});
fn shade(px: Pixel) -> vec3f {
  var best = PALETTE[0];
  var bestD = 9.0;
  for (var i = 0u; i < ${n}u; i++) {
    let d = px.color.rgb - PALETTE[i];
    let e = dot(d * d, vec3f(0.3, 0.59, 0.11));
    if (e < bestD) { bestD = e; best = PALETTE[i]; }
  }
  return best;
}`);
}
