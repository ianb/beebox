// Checks at the call that name the argument at fault: numbers that are not
// finite (a NaN from `undefined` in arithmetic, an Infinity from a division by
// zero) and negative radii, which would otherwise draw nothing or fail later in
// the renderer far from the sketch's line; and colours, parsed as the runtime
// parses them, so a bad colour fails at the call rather than at render.
import { SketchUsageError } from "../../core/errors.js";
import type { Paint, PathCommand, Vec2 } from "../../core/paint.js";
import type { AtOptions, Effects } from "../../core/tea.js";
import type { ColorParser } from "../colors.js";
import type { Geom, SceneNode } from "../nodes.js";
import { checkHitPad, checkKeys } from "./options.js";

const NAN_HINT = " (NaN usually comes from undefined in arithmetic: a model field or param that is not there)";
const NEGATIVE_HINT = " (a size computed from time or input can go below 0, as a shrinking ring does; clamp it with Math.max(0, …), or skip the drawing)";

function bad(call: string, what: { name: string; want: string; got: unknown }): SketchUsageError {
  const hint = typeof what.got === "number" && Number.isNaN(what.got) ? NAN_HINT : "";
  const got = Array.isArray(what.got) ? `[${what.got.map(String).join(", ")}]` : String(what.got);
  return new SketchUsageError({ detail: `${call}: ${what.name} must be ${what.want}, got ${got}${hint}` });
}

const fin = Number.isFinite;

/** Each named argument a finite number; those in `nonNegative` also ≥ 0. The slow path: callers test the numbers directly first. */
export function checkNumbers(call: string, args: { values: Readonly<Record<string, number>>; nonNegative?: readonly string[] }): void {
  for (const [name, v] of Object.entries(args.values)) {
    const positive = args.nonNegative?.includes(name) === true;
    if (typeof v !== "number" || !Number.isFinite(v)) throw bad(call, { name, want: positive ? "a finite number ≥ 0" : "a finite number", got: v });
    if (positive && v < 0) throw new SketchUsageError({ detail: `${call}: ${name} must be ≥ 0, got ${v}${NEGATIVE_HINT}` });
  }
}

/** Every point two finite numbers. */
export function checkPoints(call: string, points: readonly Vec2[]): void {
  let i = -1;
  for (const p of points) {
    i++;
    const parts: unknown = p;
    if (!Array.isArray(parts) || parts.length < 2 || !fin(p[0]) || !fin(p[1])) {
      const nan = Array.isArray(parts) && parts.some((v) => typeof v === "number" && Number.isNaN(v));
      throw new SketchUsageError({ detail: `${call}: points[${i}] must be [x, y] with finite numbers, got ${Array.isArray(parts) ? `[${parts.map(String).join(", ")}]` : String(parts)}${nan ? NAN_HINT : ""}` });
    }
  }
}

/** Every number in every path command finite. */
export function checkCommands(call: string, commands: readonly PathCommand[]): void {
  let i = -1;
  for (const c of commands) {
    i++;
    if (commandFinite(c)) continue;
    const nan = c.some((v) => typeof v === "number" && Number.isNaN(v));
    throw new SketchUsageError({ detail: `${call}: command ${i} (${c[0]}) must hold finite numbers, got [${c.map(String).join(", ")}]${nan ? NAN_HINT : ""}` });
  }
}

function commandFinite(c: PathCommand): boolean {
  let first = true;
  for (const v of c) {
    if (!first && !fin(v)) return false;
    first = false;
  }
  return true;
}

/** `line` and `triangle` points, named as their arguments (x1, y1, …). */
function checkNamedPoints(call: string, points: readonly Vec2[]): void {
  let i = 0;
  for (const p of points) {
    i++;
    if (!fin(p[0])) throw bad(call, { name: `x${i}`, want: "a finite number", got: p[0] });
    if (!fin(p[1])) throw bad(call, { name: `y${i}`, want: "a finite number", got: p[1] });
  }
}

/** A shape's geometry, by the names of its call's arguments. The numbers are tested directly; only a bad one builds a message. */
export function checkGeom(call: string, g: Geom): void {
  switch (g.kind) {
    case "rect":
      if (!(fin(g.x) && fin(g.y) && fin(g.w) && fin(g.h))) checkNumbers(call, { values: { x: g.x, y: g.y, w: g.w, h: g.h } });
      return;
    case "ellipse":
      if (fin(g.x) && fin(g.y) && fin(g.rx) && fin(g.ry) && g.rx >= 0 && g.ry >= 0) return;
      if (call === "circle") checkNumbers(call, { values: { x: g.x, y: g.y, radius: g.rx }, nonNegative: ["radius"] });
      else checkNumbers(call, { values: { x: g.x, y: g.y, rx: g.rx, ry: g.ry }, nonNegative: ["rx", "ry"] });
      return;
    case "arc":
      if (!(fin(g.x) && fin(g.y) && fin(g.r) && g.r >= 0 && fin(g.start) && fin(g.end))) checkNumbers(call, { values: { x: g.x, y: g.y, radius: g.r, startAngle: g.start, endAngle: g.end }, nonNegative: ["radius"] });
      return;
    case "poly":
      if (call === "line" || call === "triangle") checkNamedPoints(call, g.points);
      else checkPoints(call, g.points);
      return;
    case "path":
      checkCommands(call, g.commands);
      return;
  }
}

const AT_KEYS = ["name", "hitPad", "translate", "rotate", "scale", "skew", "matrix", "pivot"];

/** The `at` keys that take a list: its length, and the form a message names. */
const AT_LISTS = [["translate", 2, "[x, y], two"], ["skew", 2, "[x, y], two"], ["pivot", 2, "[x, y], two"], ["scale", 2, "a number or [x, y], two"], ["matrix", 6, "[a, b, c, d, e, f], six"]] as const;

/** `at` options: known keys, each list exactly its length, and every number finite (a NaN transform hides everything inside it). */
export function checkAt(at: AtOptions): void {
  checkKeys("at", { options: at, keys: AT_KEYS, what: "option" });
  checkHitPad(at.hitPad, "at");
  const values: Record<string, number> = {};
  if (at.rotate !== undefined) values.rotate = at.rotate;
  for (const [key, n, want] of AT_LISTS) {
    const v: unknown = at[key];
    if (v === undefined) continue;
    if (typeof v === "number" && key === "scale") {
      values[key] = v;
      continue;
    }
    if (!Array.isArray(v) || v.length !== n || !v.every((x) => typeof x === "number")) {
      throw new SketchUsageError({ detail: `at: ${key} must be ${want} finite numbers (got ${Array.isArray(v) ? `[${v.map(String).join(", ")}]` : String(v)})` });
    }
    for (const [i, x] of v.entries()) values[`${key}[${i}]`] = x;
  }
  if (Object.values(values).every(fin)) return;
  checkNumbers("at", { values });
}

type Parse = (where: string, css: string) => void;

function paintColours(paint: Paint | undefined, a: { where: string; parse: Parse }): void {
  if (paint === undefined) return;
  if (typeof paint === "string") a.parse(a.where, paint);
  else for (const [i, [, css]] of paint.stops.entries()) a.parse(`${a.where} stop ${i}`, css);
}

function effectColours(effects: Effects | undefined, a: { where: string; parse: Parse }): void {
  if (effects?.glow !== undefined) a.parse(`${a.where} effects.glow.color`, effects.glow.color);
  if (effects?.shadow !== undefined) a.parse(`${a.where} effects.shadow.color`, effects.shadow.color);
  if (effects?.hatching?.color !== undefined) a.parse(`${a.where} effects.hatching.color`, effects.hatching.color);
}

/** Every colour a node holds (not its children), parsed; the first that does not parse is an error naming the call and the field. */
export function checkColours(node: SceneNode, colors: ColorParser): void {
  const parse: Parse = (where, css) => {
    try {
      colors(css);
    } catch (error) {
      if (!(error instanceof SketchUsageError)) throw error;
      const perceptual = /^\s*(oklch|oklab|color-mix)\(/i.test(css) ? "; canvas-loop reads oklch(L C H [/ A]), oklab(L a b [/ A]) and color-mix(in oklab|oklch|srgb, colour [p%], colour [q%])" : "";
      throw new SketchUsageError({ detail: `${where} "${css}" is not a CSS colour (for example "#2a9d8f", "rgba(42,157,143,0.5)", "teal" or "oklch(0.7 0.12 160)")${perceptual}` });
    }
  };
  switch (node.kind) {
    case "shape":
      paintColours(node.style.fill, { where: `${node.call} fill`, parse });
      paintColours(node.style.stroke, { where: `${node.call} stroke`, parse });
      effectColours(node.style.effects, { where: node.call, parse });
      return;
    case "background":
      paintColours(node.paint, { where: "background", parse });
      return;
    case "text":
      paintColours(node.fill, { where: "text fill", parse });
      paintColours(node.halo?.paint, { where: "text halo", parse });
      return;
    case "light":
      parse("light color", node.light.color);
      return;
    case "group": {
      const where = node.name === undefined ? "group" : `group "${node.name}"`;
      effectColours(node.effects, { where, parse });
      if (node.lighting !== undefined) parse(`${where} lighting.ambient`, node.lighting.ambient);
      return;
    }
    case "place":
      if (node.tint !== undefined) parse("place tint", node.tint);
      if (node.multiply !== undefined) parse("place multiply", node.multiply);
      return;
    case "at":
    case "clip":
    case "mask":
    case "debug":
      return;
  }
}
