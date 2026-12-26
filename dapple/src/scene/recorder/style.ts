// Checking and copying what a call receives: styles, paints, effects, group
// options and clip shapes. Everything is copied, so a figure that changes an
// array after the call does not change the recorded scene (draft 2.2 section 6).
import { compositeOp } from "../../core/compose.js";
import { SketchUsageError, assertUnit } from "../../core/errors.js";
import type { BlendMode, ClipShape, FillRule, Paint, PathCommand, Vec2 } from "../../core/paint.js";
import { parsePath } from "../../core/svg-path.js";
import { isPathShape } from "../../core/paint.js";
import type { Effects, GroupOptions, Material, UseOptions, Style } from "../../core/tea.js";
import { UnsupportedCallError } from "../errors.js";
import type { BrushStroke, Geom, LightingRec, PaperSettings, ShapeStyle } from "../nodes.js";
import { resolveBrushStroke } from "./brush-style.js";
import { checkPainterly, copyMaterial, resolveLighting } from "./light.js";
import { checkHitPad, checkKeys, checkName } from "./options.js";
import { checkGeom, checkGroupTransform, checkNumbers } from "./checks.js";
import { checkShaderEffect } from "../shader-source.js";

const STYLE_KEYS = ["opacity", "fill", "fillRule", "stroke", "strokeWidth", "brush", "gesture", "blend", "erase", "strokeDasharray", "strokeDashoffset", "strokeLinecap", "strokeLinejoin", "strokeMiterlimit", "material", "effects", "name", "hitPad"];
const USE_KEYS = ["name", "hitPad", "material", "opacity", "blend", "erase", "tint", "multiply"];

function copyPoints(points: readonly Vec2[]): Vec2[] {
  return points.map((p): Vec2 => [p[0], p[1]]);
}

/** Fast copy after validation, without a structuredClone per command. */
function copyCommand(c: PathCommand): PathCommand {
  switch (c[0]) {
    case "M":
    case "L":
      return [c[0], c[1], c[2]];
    case "Q":
      return [c[0], c[1], c[2], c[3], c[4]];
    case "C":
      return [c[0], c[1], c[2], c[3], c[4], c[5], c[6]];
    case "Z":
      return [c[0]];
  }
}

function copyCommands(commands: readonly PathCommand[]): PathCommand[] {
  return commands.map(copyCommand);
}

/** Resolve SVG gradient rules once, before any renderer or symbol cache sees the paint. */
export function copyPaint(paint: Paint | undefined, where: string): Paint | undefined {
  if (paint === "none") return undefined;
  if (paint === undefined || typeof paint === "string") return paint;
  const { x1, y1, x2, y2 } = paint;
  checkNumbers(where, { values: { x1, y1, x2, y2 } });
  let flat = x1 === x2 && y1 === y2;
  if (paint.kind === "radial-gradient") {
    if (!flat) throw new UnsupportedCallError({ call: `${where} radial gradient with two centers`, detail: "concentric radial gradients only" });
    const { r1, r2, scaleY = 1 } = paint;
    checkNumbers(where, { values: { innerRadius: r1, radius: r2, scaleY }, nonNegative: ["innerRadius", "radius", "scaleY"] });
    flat = r2 === 0 || scaleY === 0 || r1 >= r2;
  }
  let previous = 0;
  const stops = paint.stops.map(([offset, color], i) => {
    if (!Number.isFinite(offset)) throw new SketchUsageError({ detail: `${where}: gradient stop ${i} offset must be a finite number` });
    previous = Math.max(previous, Math.min(1, offset));
    return [previous, color] as const;
  });
  if (flat || stops.length <= 1) return stops.at(-1)?.[1];
  return { ...paint, stops };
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

/** Copy a nonzero dash pattern. SVG treats an all-zero list as solid. */
function copyDash(style: Style, call: string): readonly number[] | undefined {
  const { strokeDasharray } = style;
  if (strokeDasharray === undefined) return undefined;
  const ok = Array.isArray(strokeDasharray) && strokeDasharray.length > 0 && strokeDasharray.every((n) => Number.isFinite(n) && n >= 0);
  if (!ok) throw new SketchUsageError({ detail: `${call}: style.strokeDasharray must be a nonempty list of lengths ≥ 0 (got ${JSON.stringify(strokeDasharray)})` });
  if (strokeDasharray.every((n) => n === 0)) return undefined;
  if (style.brush !== undefined) throw new SketchUsageError({ detail: `${call}: style.strokeDasharray works on plain strokes; a brushed stroke cannot be dashed, so draw each dash as its own line or curve with the brush` });
  return [...strokeDasharray];
}

const ENDS = ["strokeLinecap", "strokeLinejoin", "strokeMiterlimit"] as const;

/** The line-end and corner keys `style` sets on a stroke its brush draws, where they do nothing, and the brush by the name the figure gave it. */
export function brushedEnds(style: Style, resolved: ShapeStyle): { keys: string; brush: string } | undefined {
  const keys = ENDS.filter((k) => style[k] !== undefined).join("/");
  if (resolved.brush === undefined || resolved.stroke === undefined || keys === "") return undefined;
  const { brush } = style;
  return { keys, brush: typeof brush === "string" ? brush : brush !== undefined && "preset" in brush ? brush.preset : resolved.brush.brush.kind };
}

/** A fading ink stroke is a union of round capsules: `strokeLinecap`, `strokeLinejoin` and `strokeMiterlimit` are refused on it. */
function checkFadingInk(style: Style, at: { brush: BrushStroke | undefined; call: string }): void {
  const b = at.brush?.brush;
  if (b?.kind !== "ink" || !((b.opacityByPressure ?? 0) > 0)) return;
  const given = ENDS.filter((k) => style[k] !== undefined);
  if (given.length > 0) throw new SketchUsageError({ detail: `${at.call}: a fading ink stroke has round ends and corners; drop ${given.join("/")}` });
}

/** Check a draft 2.2 Style at the call and fill in its defaults. Its `name` goes on the node, not in the resolved style. */
export function resolveStyle(style: Style, at: { call: string; paper: PaperSettings }): ShapeStyle {
  const { call } = at;
  checkKeys(call, { options: style, keys: STYLE_KEYS, what: "style key" });
  const { opacity = 1, strokeWidth, strokeLinecap, strokeLinejoin } = style;
  assertUnit(opacity, `${call}: style.opacity`);
  if (strokeWidth !== undefined && !(Number.isFinite(strokeWidth) && strokeWidth >= 0)) throw new SketchUsageError({ detail: `${call}: style.strokeWidth must be a number ≥ 0 (got ${String(strokeWidth)})` });
  compositeOp(style.blend ?? "normal");
  const effects = copyEffects(style.effects, call);
  const strokeDasharray = copyDash(style, call);
  const { strokeDashoffset, strokeMiterlimit } = style;
  if (strokeDashoffset !== undefined && !Number.isFinite(strokeDashoffset)) throw new SketchUsageError({ detail: `${call}: style.strokeDashoffset must be a finite number (got ${String(strokeDashoffset)})` });
  if (strokeDashoffset !== undefined && style.strokeDasharray === undefined) throw new SketchUsageError({ detail: `${call}: style.strokeDashoffset needs strokeDasharray: it says where the dash pattern starts` });
  if (strokeMiterlimit !== undefined && !(Number.isFinite(strokeMiterlimit) && strokeMiterlimit > 0)) throw new SketchUsageError({ detail: `${call}: style.strokeMiterlimit must be a number > 0 (got ${String(strokeMiterlimit)})` });
  const brush = style.stroke === "none" ? undefined : resolveBrushStroke(style, at);
  checkFadingInk(style, { brush, call });
  return {
    opacity,
    fill: copyPaint(style.fill, call),
    stroke: copyPaint(style.stroke, call),
    strokeWidth: strokeWidth ?? 1,
    strokeLinecap: strokeLinecap ?? "butt",
    strokeLinejoin: strokeLinejoin ?? "miter",
    strokeDasharray,
    strokeDashoffset: strokeDashoffset ?? 0,
    strokeMiterlimit: strokeMiterlimit ?? 4,
    blend: style.blend ?? "normal",
    erase: style.erase ?? false,
    effects,
    brush,
    material: copyMaterial(style.material, call),
    effectsPaper: effects === undefined ? undefined : at.paper,
  };
}

/** Validate the original tuples before taking ownership of caller-supplied arrays. */
export function captureGeom(call: string, g: Geom | string): Geom {
  if (typeof g === "string") return { kind: "path", commands: parsePath(g, call) };
  checkGeom(call, g);
  if (g.kind === "path" && (call === "path" || call === "clip")) return { ...g, commands: copyCommands(g.commands) };
  if (g.kind === "poly" && (call === "polygon" || call === "polyline" || call === "clip")) return { ...g, points: copyPoints(g.points) };
  return g;
}

/** Both SVG rules describe the interior of an outline. Keep the default implicit. */
export function withRule(...[g, rule, where]: [Geom, unknown, string]): Geom {
  if (rule === undefined || rule === "nonzero") return g;
  if (rule === "evenodd") return { ...g, rule };
  throw new SketchUsageError({ detail: `${where} must be "nonzero" or "evenodd", got ${String(rule)}` });
}

/** A list starts with a string or a nested array (possibly an empty shape). */
function isShapeList(shape: ClipShape | readonly ClipShape[]): shape is readonly ClipShape[] {
  if (typeof shape === "string") return false;
  const first = shape[0];
  return typeof first === "string" || first?.length === 0 || Array.isArray(first?.[0]);
}

/** A clip shape or a list of them (their union), as geometry. */
export function clipGeoms(shape: ClipShape | readonly ClipShape[], options: { where: string; rule: FillRule | undefined }): Geom[] {
  const geoms: Geom[] = [];
  // Keep the figure call within V8's first ten frames even for a missing coordinate in a group clip.
  for (const s of isShapeList(shape) ? shape : [shape]) {
    if (typeof s === "string") geoms.push({ kind: "path", commands: parsePath(s, options.where) });
    else geoms.push(captureGeom("clip", isPathShape(s) ? { kind: "path", commands: s } : { kind: "poly", points: s, closed: true }));
  }
  return options.rule === undefined ? geoms : geoms.map((g) => withRule(g, options.rule, `${options.where} clipRule`));
}

/** Group options, checked and copied. */
export function resolveGroup(options: GroupOptions): { name: string | undefined; hitPad: number; opacity: number; blend: BlendMode; effects: Effects | undefined; lighting: LightingRec | undefined; clip: Geom[] | undefined } {
  checkGroupTransform(options);
  if (options.isolate !== undefined && typeof options.isolate !== "boolean") throw new SketchUsageError({ detail: "group: isolate must be a boolean" });
  if (options.clipRule !== undefined && options.clip === undefined) throw new SketchUsageError({ detail: "group: clipRule needs clip" });
  const opacity = options.opacity ?? 1;
  assertUnit(opacity, "group opacity");
  const blend = options.blend ?? "normal";
  compositeOp(blend);
  return { name: checkName(options.name, "group"), hitPad: checkHitPad(options.hitPad, "group"), opacity, blend, effects: copyEffects(options.effects, "group"), lighting: resolveLighting(options.lighting), clip: options.clip === undefined ? undefined : clipGeoms(options.clip, { where: "group clip", rule: options.clipRule }) };
}

/** Options for d.use (R7), checked and copied. */
export function resolveUse(options: UseOptions | undefined): { name: string | undefined; hitPad: number; opacity: number; blend: BlendMode; erase: boolean; material: Material | undefined; tint: string | undefined; multiply: string | undefined } {
  const o = options ?? {};
  checkKeys("use", { options: o, keys: USE_KEYS, what: "option" });
  const opacity = o.opacity ?? 1;
  assertUnit(opacity, "use opacity");
  const blend = o.blend ?? "normal";
  compositeOp(blend);
  for (const key of ["tint", "multiply"] as const) {
    if (o[key] !== undefined && typeof o[key] !== "string") throw new SketchUsageError({ detail: `use ${key} must be a CSS color string, got ${typeof o[key]}` });
  }
  return { name: checkName(o.name, "use"), hitPad: checkHitPad(o.hitPad, "use"), opacity, blend, erase: o.erase ?? false, material: copyMaterial(o.material, "use"), tint: o.tint, multiply: o.multiply };
}

/**
 * `roundRect` with a radius per corner, by the Canvas2D rules: 1 to 4 entries (`[a]` all, `[a, b]` top-left and
 * bottom-right `a`, `[a, b, c]` top-right and bottom-left `b`, `[a, b, c, d]` clockwise from the top left); a negative
 * width mirrors left and right, a negative height top and bottom; radii that overlap on a side all scale down by the
 * smallest such ratio.
 */
function roundedCorners(b: { x: number; y: number; w: number; h: number; radii: readonly number[] }): PathCommand[] {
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
  // Signed offsets mirror the path including its dash origin.
  const sx = b.w < 0 ? -k : k;
  const sy = b.h < 0 ? -k : k;
  const { x, y } = b;
  const right = x + b.w;
  const bottom = y + b.h;
  return [
    ["M", x + tl * sx, y], ["L", right - tr * sx, y], ["Q", right, y, right, y + tr * sy],
    ["L", right, bottom - br * sy], ["Q", right, bottom, right - br * sx, bottom],
    ["L", x + bl * sx, bottom], ["Q", x, bottom, x, bottom - bl * sy],
    ["L", x, y + tl * sy], ["Q", x, y, x + tl * sx, y], ["Z"],
  ];
}

export function roundRectCommands(b: { x: number; y: number; w: number; h: number }, radius: number | readonly number[]): PathCommand[] {
  const { x, y, w, h } = b;
  if (!(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(w) && Number.isFinite(h))) checkNumbers("roundRect", { values: { x, y, w, h } });
  return roundedCorners({ ...b, radii: typeof radius === "number" ? [radius] : radius });
}
