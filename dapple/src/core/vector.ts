// Vector arithmetic on `Vec2` points, for the hit and collision maths a figure
// does in `update` (the "./geometry" export). Every function is total: a zero
// vector has a stated answer instead of a NaN.
import { radians } from "./angles.js";
import type { Vec2 } from "./paint.js";

/** `a + b`. */
export function add(a: Vec2, b: Vec2): Vec2 {
  return [a[0] + b[0], a[1] + b[1]];
}

/** `a − b`: the vector from `b` to `a`. */
export function sub(a: Vec2, b: Vec2): Vec2 {
  return [a[0] - b[0], a[1] - b[1]];
}

/** `a` times the number `k`. */
export function scale(a: Vec2, k: number): Vec2 {
  return [a[0] * k, a[1] * k];
}

/** The dot product: `|a|·|b|·cos` of the angle between them; 0 when they are square to each other. */
export function dot(a: Vec2, b: Vec2): number {
  return a[0] * b[0] + a[1] * b[1];
}

/** The z of the 3D cross product: positive when `b` turns clockwise on screen from `a` (y points down, as `angle` counts). */
export function cross(a: Vec2, b: Vec2): number {
  return a[0] * b[1] - a[1] * b[0];
}

/** The length of `a`. */
export function length(a: Vec2): number {
  return Math.hypot(a[0], a[1]);
}

/** `a` scaled to length 1; `[0, 0]` stays `[0, 0]`. */
export function normalize(a: Vec2): Vec2 {
  const n = length(a);
  return n === 0 ? [0, 0] : [a[0] / n, a[1] / n];
}

/** `a` turned by `degrees` (positive is clockwise on screen) about `about` (default `[0, 0]`). */
export function rotate(...args: [a: Vec2, degrees: number, about?: Vec2]): Vec2 {
  const [a, degrees, about] = args;
  const [ox, oy] = about ?? [0, 0];
  const aRad = radians(degrees);
  const c = Math.cos(aRad);
  const s = Math.sin(aRad);
  const [x, y] = [a[0] - ox, a[1] - oy];
  return [ox + x * c - y * s, oy + x * s + y * c];
}

/** The part of `a` along `onto`; `[0, 0]` when `onto` is `[0, 0]`. */
export function project(a: Vec2, onto: Vec2): Vec2 {
  const d = dot(onto, onto);
  return d === 0 ? [0, 0] : scale(onto, dot(a, onto) / d);
}

/** `a` bounced off a surface with normal `normal` (any length; it is normalized); a zero `normal` returns `a` unchanged. */
export function reflect(a: Vec2, normal: Vec2): Vec2 {
  const n = normalize(normal);
  return sub(a, scale(n, 2 * dot(a, n)));
}
