// Spans: stretches of time in seconds, made only by these helpers, so a
// schedule is typed data (`day.supper.start`) and not a list of frame
// numbers. A span is half-open: it holds `t` from its start up to, not
// including, its end, so where two spans meet the later one owns the instant
// (as `tween` gives a shared keyframe time to the later key).
import { type EaseName, ease } from "../ease.js";
import { SketchUsageError } from "../errors.js";
import { clamp } from "./math.js";

declare const spanBrand: unique symbol;

/** A stretch of time in seconds: `end` is always `start + dur`. Make one with `span`, `after` or `series`. */
export type Span = { readonly start: number; readonly dur: number; readonly end: number } & { readonly [spanBrand]: true };

/**
 * How far below a boundary `t` must be to count as before it. Times built
 * from frame counts and sums of decimals (`0.1 + 0.2`) miss their exact value
 * in the last bit; every boundary test uses this one tolerance, so a sample
 * is never inside a span by `within` and outside it by `progress`.
 */
export const EPS = 1e-9;

/** Is `t` (seconds) before the boundary `x`? Every boundary test in the motion helpers uses this. */
export const before = (t: number, x: number): boolean => t < x - EPS;

function check(start: number, dur: number): void {
  if (!Number.isFinite(start) || !Number.isFinite(dur)) throw new SketchUsageError({ detail: `span: start and dur must be finite (got ${start}, ${dur})` });
  if (dur < 0) throw new SketchUsageError({ detail: `span: dur must not be negative (got ${dur})` });
}

/** The one place a plain record becomes a `Span`: the brand exists only in the type, so only the helpers here make spans. */
function brand(s: { readonly start: number; readonly dur: number; readonly end: number }): Span {
  // eslint-disable-next-line no-restricted-syntax -- the brand is a type-only marker; this is its single constructor
  return s as Span;
}

/** A span from `start` lasting `dur` seconds. */
export function span(start: number, dur: number): Span {
  check(start, dur);
  return brand({ start, dur, end: start + dur });
}

/** A span of `dur` seconds that starts `gap` seconds after `prev` ends; a negative gap overlaps it. */
export function after(...args: [prev: Span, dur: number, gap?: number]): Span {
  const [prev, dur, gap] = args;
  return span(prev.end + (gap ?? 0), dur);
}

/** One entry of a `series`: its name and its length, or its length and the gap before it. */
export type SeriesPart = number | { readonly dur: number; readonly gap?: number };

/**
 * Spans one after another from `start`, in the order written, each named:
 * `const day = series(0, [["wake", 2], ["breakfast", 5], ["walk", { dur: 3, gap: 0.5 }]])`
 * then `day.breakfast.end`. A negative gap overlaps the span before.
 */
export function series<const E extends readonly (readonly [string, SeriesPart])[]>(start: number, entries: E): { readonly [P in E[number] as P[0]]: Span } {
  const out: [string, Span][] = [];
  const seen = new Set<string>();
  let at = start;
  for (const [name, part] of entries) {
    if (seen.has(name)) throw new SketchUsageError({ detail: `series: the name "${name}" is used twice` });
    seen.add(name);
    const dur = typeof part === "number" ? part : part.dur;
    const gap = typeof part === "number" ? 0 : (part.gap ?? 0);
    const s = span(at + gap, dur);
    out.push([name, s]);
    at = s.end;
  }
  // `fromEntries` makes each name an own data property, `__proto__` included.
  // eslint-disable-next-line no-restricted-syntax -- the loop above fills exactly the entries' names; TypeScript cannot follow a key-remapped type through a loop
  return Object.fromEntries(out) as { readonly [P in E[number] as P[0]]: Span };
}

/** Is `t` inside `s` (from its start, up to but not including its end)? */
export function within(t: number, s: Span): boolean {
  return !before(t, s.start) && before(t, s.end);
}

/** Seconds since `s` started; negative before it, past its length after it. */
export function local(t: number, s: Span): number {
  return t - s.start;
}

/** How far through `s` `t` is, 0..1, eased: 0 before it starts, 1 from its end on. A zero-length span is 1 from its start. */
export function progress(...args: [t: number, s: Span, curve?: EaseName]): number {
  const [t, s] = args;
  const curve = args[2] ?? "linear";
  if (before(t, s.start)) return ease(curve, 0);
  if (!before(t, s.end) || s.dur <= EPS) return ease(curve, 1);
  return ease(curve, clamp((t - s.start) / s.dur));
}

/** 1 down to 0 across `s`: what is left of it. */
export function fade(...args: [t: number, s: Span, curve?: EaseName]): number {
  return 1 - progress(...args);
}

/**
 * 0 outside `s`; inside it, rising over its first `in` seconds to 1 and
 * falling over its last `out` seconds back to 0: a fade in and out over a
 * window, such as a speech bubble or a banner.
 */
export function envelope(...args: [t: number, s: Span, shape: { readonly in: number; readonly out: number; readonly ease?: EaseName }]): number {
  const [t, s, shape] = args;
  if (!within(t, s)) return 0;
  const curve = shape.ease ?? "linear";
  const rise = shape.in > 0 ? clamp((t - s.start) / shape.in) : 1;
  const fall = shape.out > 0 ? clamp((s.end - t) / shape.out) : 1;
  return ease(curve, Math.min(rise, fall));
}
