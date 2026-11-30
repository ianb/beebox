// Checking and copying what a call receives: styles, paints, effects, group
// options and clip shapes. Everything is copied, so a sketch that changes an
// array after the call does not change the recorded scene (draft 2.2 section 6).
import { compositeOp } from "../../core/compose.js";
import { SketchUsageError, assertUnit } from "../../core/errors.js";
import type { BlendMode, ClipShape, Paint, PathCommand, Vec2 } from "../../core/paint.js";
import { isPathShape } from "../../core/paint.js";
import type { Effects, GroupOptions, Material, PlaceOptions, Style } from "../../core/tea.js";
import { UnsupportedCallError } from "../errors.js";
import type { BrushStroke, Geom, LightingRec, PaperSettings, ShapeStyle } from "../nodes.js";
import { resolveBrushStroke } from "./brush-style.js";
import { checkPainterly, copyMaterial, resolveLighting } from "./light.js";
import { checkHitPad, checkKeys, checkName } from "./options.js";
import { checkNumbers } from "./checks.js";
import { checkShaderEffect } from "../shader-source.js";

const STYLE_KEYS = ["fill", "stroke", "weight", "brush", "gesture", "blend", "erase", "dash", "dashOffset", "cap", "join", "miterLimit", "material", "effects", "name", "hitPad"];
const GROUP_KEYS = ["name", "hitPad", "opacity", "blend", "effects", "lighting", "clip"];
const PLACE_KEYS = ["name", "hitPad", "material", "opacity", "blend", "erase", "tint", "multiply", "under"];

export function copyPoints(points: readonly Vec2[]): Vec2[] {
  return points.map((p): Vec2 => [p[0], p[1]]);
}

const ARITY: Record<PathCommand[0], number> = { move: 3, line: 3, quad: 5, bezier: 7, close: 1 };

/** One command, element by element (a command is a flat tuple, and structuredClone per command was most of a recording's copying cost). */
function copyCommand(c: PathCommand): PathCommand {
  // A command of the wrong length is kept whole, so `checkCommands` reports it.
  if (c.length !== ARITY[c[0]]) return structuredClone(c);
  switch (c[0]) {
    case "move":
    case "line":
      return [c[0], c[1], c[2]];
    case "quad":
      return [c[0], c[1], c[2], c[3], c[4]];
    case "bezier":
      return [c[0], c[1], c[2], c[3], c[4], c[5], c[6]];
    case "close":
      return [c[0]];
  }
}

export function copyCommands(commands: readonly PathCommand[]): PathCommand[] {
  return commands.map(copyCommand);
}

/** A paint, checked and copied. Gradients the renderer cannot draw yet are errors here, at the call. */
export function copyPaint(paint: Paint, where: string): Paint {
  if (typeof paint === "string") return paint;
  if (paint.kind === "radial-gradient" && (paint.x1 !== paint.x2 || paint.y1 !== paint.y2)) {
    throw new UnsupportedCallError({ call: `${where} radial gradient with two centers`, detail: "concentric radial gradients only" });
  }
  return structuredClone(paint);
}

/**
 * The widest blur, glow or shadow blur, in the coordinates of the call: a layer grows by three times its blur on each
 * side, so a wider one costs a canvas-sized pass or more for a haze too thin to see (docs/effect-glow.md).
 */
export const MAX_BLUR = 100;
const TOO_WIDE = "; for a wide soft haze, fill a shape with a radial gradient";

// The group effect ranges (the Canvas2D painter's, kept; blurs capped): [key, min, max].
const RANGES: readonly (readonly [string, number, number])[] = [
  ["hue", -Infinity, Infinity], ["saturation", 0, Infinity], ["brightness", 0, Infinity], ["contrast", 0, Infinity],
  ["grayscale", 0, 1], ["sepia", 0, 1], ["invert", 0, 1], ["blur", 0, MAX_BLUR],
];
const EFFECT_KEYS = new Set([...RANGES.map(([k]) => k), "glow", "shadow", "wash", "hatching", "paper", "shader"]);

function effectError(detail: string): SketchUsageError {
  return new SketchUsageError({ detail: `group effects: ${detail}` });
}

function checkNumber(value: unknown, range: readonly [string, number, number]): void {
  const [name, min, max] = range;
  if (typeof value === "number" && Number.isFinite(value) && value >= min && value <= max) return;
  const want = max === Infinity ? (min === -Infinity ? "a finite number" : `a number ≥ ${min}`) : `a number in ${min}..${max}`;
  throw effectError(`${name} must be ${want}, got ${String(value)}${max === MAX_BLUR && typeof value === "number" && value > max ? TOO_WIDE : ""}`);
}

function checkPart(part: object, a: { name: string; keys: readonly string[] }): void {
  for (const key of Object.keys(part)) if (!a.keys.includes(key)) throw effectError(`${a.name} has no "${key}" (${a.keys.join(", ")})`);
  const color: unknown = Reflect.get(part, "color");
  if (typeof color !== "string" || color.trim() === "") throw effectError(`${a.name}.color must be a CSS color string`);
}

function checkEffects(effects: Effects): void {
  for (const key of Object.keys(effects)) if (!EFFECT_KEYS.has(key)) throw effectError(`unknown effect "${key}" (${[...EFFECT_KEYS].join(", ")})`);
  for (const range of RANGES) {
    const value: unknown = Reflect.get(effects, range[0]);
    if (value === undefined) continue;
    if (range[0] !== "blur" || !Array.isArray(value)) checkNumber(value, range);
    else if (value.length !== 2) throw effectError(`blur must be a number or [x, y], two numbers in 0..${MAX_BLUR}, got [${value.map(String).join(", ")}]`);
    else for (const [i, v] of value.entries()) checkNumber(v, [`blur[${i}]`, 0, MAX_BLUR]);
  }
  const { glow, shadow } = effects;
  if (glow !== undefined) {
    checkPart(glow, { name: "glow", keys: ["blur", "color", "strength"] });
    checkNumber(glow.blur, ["glow.blur", 0, MAX_BLUR]);
    checkNumber(glow.strength ?? 2, ["glow.strength", 1, 6]);
  }
  if (shadow !== undefined) {
    checkPart(shadow, { name: "shadow", keys: ["x", "y", "blur", "color"] });
    checkNumber(shadow.x ?? 0, ["shadow.x", -Infinity, Infinity]);
    checkNumber(shadow.y ?? 0, ["shadow.y", -Infinity, Infinity]);
    checkNumber(shadow.blur ?? 0, ["shadow.blur", 0, MAX_BLUR]);
  }
}

/** Effects, checked (as today's group effects, plus the draft's new ones) and copied. */
export function copyEffects(effects: Effects | undefined, where: string): Effects | undefined {
  if (effects === undefined) return undefined;
  if (typeof effects !== "object") throw effectError(`${where}: effects must be an object`);
  checkEffects(effects);
  checkPainterly(effects);
  if (effects.shader !== undefined) checkShaderEffect(effects.shader);
  return structuredClone(effects);
}

/** `style.dash`, checked as the Canvas2D painter checked it, and copied; a brushed stroke cannot be dashed. */
function copyDash(style: Style, call: string): readonly number[] | undefined {
  const { dash } = style;
  if (dash === undefined) return undefined;
  const ok = Array.isArray(dash) && dash.length > 0 && dash.every((n) => Number.isFinite(n) && n >= 0) && dash.some((n) => n > 0);
  if (!ok) throw new SketchUsageError({ detail: `${call}: style.dash must be lengths ≥ 0, at least one over 0 (got ${JSON.stringify(dash)})` });
  if (style.brush !== undefined) throw new SketchUsageError({ detail: `${call}: style.dash works on plain strokes; a brushed stroke cannot be dashed, so draw each dash as its own line or curve with the brush` });
  return [...dash];
}

/** A fading ink stroke is a union of round capsules: `cap`, `join` and `miterLimit` are refused on it. */
function checkFadingInk(style: Style, at: { brush: BrushStroke | undefined; call: string }): void {
  const b = at.brush?.brush;
  if (b?.kind !== "ink" || !((b.opacityByPressure ?? 0) > 0)) return;
  const given = (["cap", "join", "miterLimit"] as const).filter((k) => style[k] !== undefined);
  if (given.length > 0) throw new SketchUsageError({ detail: `${at.call}: a fading ink stroke has round ends and corners; drop ${given.join("/")}` });
}

/** Check a draft 2.2 Style at the call and fill in its defaults. Its `name` goes on the node, not in the resolved style. */
export function resolveStyle(style: Style, at: { call: string; paper: PaperSettings }): ShapeStyle {
  const { call } = at;
  checkKeys(call, { options: style, keys: STYLE_KEYS, what: "style key" });
  const { weight, cap, join } = style;
  if (weight !== undefined && !(Number.isFinite(weight) && weight >= 0)) throw new SketchUsageError({ detail: `${call}: style.weight must be a number ≥ 0 (got ${String(weight)})` });
  compositeOp(style.blend ?? "normal");
  const effects = copyEffects(style.effects, call);
  const dash = copyDash(style, call);
  const { dashOffset, miterLimit } = style;
  if (dashOffset !== undefined && !Number.isFinite(dashOffset)) throw new SketchUsageError({ detail: `${call}: style.dashOffset must be a finite number (got ${String(dashOffset)})` });
  if (dashOffset !== undefined && dash === undefined) throw new SketchUsageError({ detail: `${call}: style.dashOffset needs dash: it says where the dash pattern starts` });
  if (miterLimit !== undefined && !(Number.isFinite(miterLimit) && miterLimit > 0)) throw new SketchUsageError({ detail: `${call}: style.miterLimit must be a number > 0 (got ${String(miterLimit)})` });
  const brush = resolveBrushStroke(style, at);
  checkFadingInk(style, { brush, call });
  return {
    fill: style.fill === undefined ? undefined : copyPaint(style.fill, call),
    stroke: style.stroke === undefined ? undefined : copyPaint(style.stroke, call),
    weight: weight ?? 1,
    cap: cap ?? "butt",
    join: join ?? "miter",
    dash,
    dashOffset: dashOffset ?? 0,
    miterLimit: miterLimit ?? 10,
    blend: style.blend ?? "normal",
    erase: style.erase ?? false,
    effects,
    brush,
    material: copyMaterial(style.material, call),
    effectsPaper: effects === undefined ? undefined : at.paper,
  };
}

function clipGeom(shape: ClipShape): Geom {
  return isPathShape(shape) ? { kind: "path", commands: copyCommands(shape) } : { kind: "poly", points: copyPoints(shape), closed: true };
}

/** A list of shapes, as opposed to one shape: its first element's first element is itself an array. */
function isShapeList(shape: ClipShape | readonly ClipShape[]): shape is readonly ClipShape[] {
  return Array.isArray(shape[0]?.[0]);
}

/** A clip shape or a list of them (their union), as geometry. */
export function clipGeoms(shape: ClipShape | readonly ClipShape[]): Geom[] {
  return (isShapeList(shape) ? shape : [shape]).map((s) => clipGeom(s));
}

/** Group options, checked and copied. */
export function resolveGroup(options: GroupOptions): { name: string | undefined; hitPad: number; opacity: number; blend: BlendMode; effects: Effects | undefined; lighting: LightingRec | undefined; clip: Geom[] | undefined } {
  checkKeys("group", { options, keys: GROUP_KEYS, what: "option" });
  const opacity = options.opacity ?? 1;
  assertUnit(opacity, "group opacity");
  const blend = options.blend ?? "normal";
  compositeOp(blend);
  return { name: checkName(options.name, "group"), hitPad: checkHitPad(options.hitPad, "group"), opacity, blend, effects: copyEffects(options.effects, "group"), lighting: resolveLighting(options.lighting), clip: options.clip === undefined ? undefined : clipGeoms(options.clip) };
}

/** Placement options (R7), checked and copied. */
export function resolvePlace(options: PlaceOptions | undefined): { name: string | undefined; hitPad: number; opacity: number; blend: BlendMode; erase: boolean; material: Material | undefined; tint: string | undefined; multiply: string | undefined } {
  const o = options ?? {};
  checkKeys("place", { options: o, keys: PLACE_KEYS, what: "option" });
  const opacity = o.opacity ?? 1;
  assertUnit(opacity, "place opacity");
  const blend = o.blend ?? "normal";
  compositeOp(blend);
  for (const key of ["tint", "multiply"] as const) {
    if (o[key] !== undefined && typeof o[key] !== "string") throw new SketchUsageError({ detail: `place ${key} must be a CSS color string, got ${typeof o[key]}` });
  }
  return { name: checkName(o.name, "place"), hitPad: checkHitPad(o.hitPad, "place"), opacity, blend, erase: o.erase ?? false, material: copyMaterial(o.material, "place"), tint: o.tint, multiply: o.multiply };
}

/** A rounded rectangle as path commands (corner arcs as quadratic curves), as today's `roundRect`: one radius, or one per corner clockwise from the top left. */
export function roundedRect(b: { x: number; y: number; w: number; h: number; r: number | readonly [number, number, number, number] }): PathCommand[] {
  const { x, y, w, h } = b;
  const [tl, tr, br, bl] = typeof b.r === "number" ? [b.r, b.r, b.r, b.r] : b.r;
  return [
    ["move", x + tl, y], ["line", x + w - tr, y], ["quad", x + w, y, x + w, y + tr],
    ["line", x + w, y + h - br], ["quad", x + w, y + h, x + w - br, y + h],
    ["line", x + bl, y + h], ["quad", x, y + h, x, y + h - bl],
    ["line", x, y + tl], ["quad", x, y, x + tl, y], ["close"],
  ];
}

/**
 * `roundRect` with a radius per corner, by the Canvas2D rules: 1 to 4 entries (`[a]` all, `[a, b]` top-left and
 * bottom-right `a`, `[a, b, c]` top-right and bottom-left `b`, `[a, b, c, d]` clockwise from the top left); a negative
 * width mirrors left and right, a negative height top and bottom; radii that overlap on a side all scale down by the
 * smallest such ratio.
 */
export function roundedCorners(b: { x: number; y: number; w: number; h: number; radii: readonly number[] }): PathCommand[] {
  const { radii } = b;
  if (!Array.isArray(radii) || radii.length === 0 || radii.length > 4 || !radii.every((r) => typeof r === "number" && Number.isFinite(r) && r >= 0)) {
    throw new SketchUsageError({ detail: `roundRect: radius must be a number or a list of 1 to 4 radii ≥ 0, Canvas2D order (got ${Array.isArray(radii) ? `[${radii.map(String).join(", ")}]` : String(radii)})` });
  }
  const [a = 0, c1 = a, c2 = a, c3 = c1] = radii;
  const [tl, tr, br, bl] = radii.length === 3 ? [a, c1, c2, c1] : [a, c1, radii.length === 2 ? a : c2, c3];
  const w = Math.abs(b.w);
  const h = Math.abs(b.h);
  const ratio = (side: number, sum: number): number => (sum > side ? side / sum : 1);
  const k = Math.min(ratio(w, tl + tr), ratio(w, bl + br), ratio(h, tl + bl), ratio(h, tr + br));
  // Drawn as if w and h were positive from (x, y), then mirrored across x (and y) for a negative size: the corners swap
  // and the path starts at (x, y) and runs the other way round, as Canvas2D's does, so dashes start where it starts them.
  const fx = b.w < 0 ? -1 : 1;
  const fy = b.h < 0 ? -1 : 1;
  const flip = (px: number, py: number): [number, number] => [b.x + (px - b.x) * fx, b.y + (py - b.y) * fy];
  return roundedRect({ x: b.x, y: b.y, w, h, r: [tl * k, tr * k, br * k, bl * k] }).map((c): PathCommand => {
    switch (c[0]) {
      case "move":
      case "line":
        return [c[0], ...flip(c[1], c[2])];
      case "quad":
        return ["quad", ...flip(c[1], c[2]), ...flip(c[3], c[4])];
      case "bezier":
        return ["bezier", ...flip(c[1], c[2]), ...flip(c[3], c[4]), ...flip(c[5], c[6])];
      case "close":
        return c;
    }
  });
}

/** `roundRect`'s path: one radius (clamped to half the shorter side) or one per corner (`roundedCorners`); the numbers checked. */
export function roundRectCommands(b: { x: number; y: number; w: number; h: number }, radius: number | readonly number[]): PathCommand[] {
  const { x, y, w, h } = b;
  if (typeof radius !== "number") {
    if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(w) && Number.isFinite(h))) checkNumbers("roundRect", { values: { x, y, w, h } });
    return roundedCorners({ x, y, w, h, radii: radius });
  }
  if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(w) && Number.isFinite(h) && Number.isFinite(radius))) checkNumbers("roundRect", { values: { x, y, w, h, radius } });
  return roundedRect({ x, y, w, h, r: Math.max(0, Math.min(radius, Math.abs(w) / 2, Math.abs(h) / 2)) });
}
