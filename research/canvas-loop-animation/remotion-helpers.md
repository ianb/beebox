# Remotion animation and composition helpers, read at source level

Dated snapshot, 2026-11-21. Source: `github.com/remotion-dev/remotion`, shallow clone at commit `970849fc1921ed7e0c3175132fe9580e8875ab2f` (default branch on that date). Paths below are relative to that repo (`packages/core/src/...`). I read the code. I did not run it. React, DOM, rendering and Player machinery are out of scope except where they explain a helper.

Question: which Remotion helpers should canvas-loop copy, given three boxholder constraints (2026-11-21): authoring in seconds, not frames; timeline references as typed lexical variables (`supper.start`), not string markers; and a `Sequence`-style local time passed as an argument, because `draw` returns a tree and is not React.

## 1. Summary: the five most useful ideas

1. **Local time is subtraction.** `useCurrentFrame()` returns `(frame - (cumulatedFrom + relativeFrom)) * playbackRate`. Nested offsets add. Nothing else is stored. canvas-loop can pass `local = t - span.start` as an argument and get the same result.
2. **`Series` is a running cursor.** Each child starts at `cursor + offset`, then `cursor += duration + offset`. A negative `offset` overlaps. A sketch can compute this once, at module scope, into a record of typed spans.
3. **`Loop` resets local time every iteration.** It is a `Sequence` whose `from` moves to the start of the current iteration. This differs from `t % period` only in that it also gives the iteration index and a finite `times`.
4. **`interpolate` has four extrapolation modes and one subtle rule: `wrap` wraps the whole keyframe range before choosing a segment.** canvas-loop's `tween` holds both ends only. Today's sketches wrap by hand (`track-tea.ts` `at()`).
5. **`@remotion/paths` gives arc-length parametrisation** (`getPointAtLength`, `getTangentAtLength`, `cutPath`). Sketches that walk people along polylines (`track-tea.ts` `loop()`, `house-tea.ts` `leg()`) fake this with frame-scaled keyframes. The algorithm is sound. Remotion's use of it recomputes per call, which a canvas-loop port should not copy.

## 2. Helpers

### 2.1 `Sequence`

Source: `packages/core/src/Sequence.tsx`, `use-current-frame.ts`, `use-premounting.ts`, `freeze.tsx`.

Props that matter: `from` (default 0), `durationInFrames` (default `Infinity`), `premountFor`, `postmountFor`, `freeze`, `loop`, `playbackRate`, `trimBefore`.

**Local time.** `use-current-frame.ts`:

```ts
const contextOffset = context ? context.cumulatedFrom + context.relativeFrom : 0;
return (frame - contextOffset) * (context?.playbackRate ?? 1);
```

`Sequence.tsx` (around lines 282 and 411-414): `cumulatedFrom = parent.cumulatedFrom + parent.relativeFrom`, and `relativeFrom = (from + loopOffset - trimBefore/playbackRate) / parentPlaybackRate`. So a grandchild's local frame is absolute frame minus the sum of all ancestor `from` values. `from` may be negative. Float values are allowed.

**Range.** Content is visible when `frameInParent - from >= -tol` and `frameInParent - (from + duration) < -tol` (`Sequence.tsx` ~1124-1128). The range is half-open: `[from, from+duration)`. `tol` comes from `getSequenceBoundaryTolerance`, a float-error guard for fractional clocks. Outside the range the children are not rendered (`content = contentVisible ? children : null`, ~858). The local frame is not clamped: `useCurrentFrame` inside a hidden sequence would still return a negative value, but nothing calls it.

A child sequence's visible duration is also cut by the parent: `parentSequenceDuration = min(parent.durationInFrames - windowRelativeFrom, effectiveDuration)` (~1066-1069). A child cannot outlive its parent.

**`premountFor`.** Mounts children early so they are warm when the range starts. `use-premounting.ts`: while `from - premountFor <= frame < from`, children render with local time frozen at `from` (`freezeFrame = from`) and `opacity: 0` or `display: none`. `postmountFor` does the same after the end, frozen at the last frame (`from + duration - 1`). It is disabled during rendering (`!environment.isRendering`). The default is `Math.round(defaultPremountInSeconds * fps)`, so this one prop is seconds-based internally.

**`freeze`.** `<Sequence freeze={n}>` makes local time constant: `currentFrame = typeof freeze === 'number' ? freeze : ...` (~1134). `Freeze` (`freeze.tsx`) provides a replacement timeline context with `frame: frameToFreeze / playbackRate + relativeFrom` and resets `cumulatedFrom` to 0 inside.

### 2.2 `Series`

Source: `packages/core/src/series/index.tsx`.

`Series.Sequence` takes `durationInFrames` and `offset` (default 0). It rejects a `from` prop. The algorithm is a recursion with a cursor:

```ts
const currentStartFrame = startFrame + offset;
const nextStartFrame = startFrame + timelineDurationInFrames + offset;
```

Edge cases:
- Negative `offset` overlaps the next child with the previous. Positive adds a gap. Both change all later children, because the cursor carries.
- `offset` must be an integer in this version (`offset % 1 !== 0` throws). Durations may be float.
- Only the last child may have `durationInFrames: Infinity`.
- `loop` is rejected on a `Series.Sequence`; put a looping `Sequence` inside.
- `timelineDurationInFrames = duration / playbackRate`: a child's slot in the parent is in parent time.

### 2.3 `Loop`

Source: `packages/core/src/loop/index.tsx`. Settled: **the frame resets per iteration.**

`Loop` computes `iteration = floor(currentFrame / iterationDuration)` (clamped to `times - 1`, with a float-boundary snap), `from = iteration * iterationDuration`, and renders `<Sequence from={from} durationInFrames={durationInFrames}>`. A child calling `useCurrentFrame()` therefore sees `0 ... durationInFrames - 1`, then 0 again. `times` defaults to `Infinity`; it must be an integer >= 0; `times = 0` renders nothing. A `LoopContext` exposes `{iteration, durationInFrames}` via `Loop.useLoop()`. The `loop` prop on `Sequence` (newer than `Loop`) does the same with `loopPeriod = durationInFrames / playbackRate` and a clock origin moved by `loopIteration * loopPeriod` (~1083-1130).

### 2.4 `interpolate`

Source: `packages/core/src/interpolate.ts` (the file is large; string, tuple and unit parsing were added to the numeric core). Numeric core is `interpolateFunction` (~583) and `findRange` (~649).

Algorithm, per segment:

```ts
if (result < inputMin) { identity: return result; clamp: result = inputMin;
  wrap: result = ((((result - inputMin) % range) + range) % range) + inputMin; extend: noop }
// same for > inputMax
if (outputMin === outputMax) return outputMin;
result = (result - inputMin) / (inputMax - inputMin);
result = easing(result);
result = result * (outputMax - outputMin) + outputMin;
```

- `findRange` picks the first `i` in `1..len-2` with `inputRange[i] >= input`. A value exactly on a keyframe belongs to the earlier segment (values agree by continuity).
- `wrap` in the multi-keyframe case wraps before segment choice (`getInputForInterpolation`, ~721-749), so the whole range `[first, last]` repeats, not one segment.
- `identity` returns the input unchanged, with no output mapping.
- `easing` may be one function or an array with one entry per segment (`easing[segmentIndex]`, `resolveEasingForSegment`). Array length is validated; I did not read the validator body (see section 6).
- `clamp` is overridden to `extend` on the right when the easing carries `remotionShouldExtendRight` (used by `Easing.spring({allowTail: true})`).
- Validation: `inputRange` must be strictly increasing (`checkValidInputRange`: `!(arr[i] > arr[i-1])` throws), all values finite numbers, at least 1 element. Equal input times (a step) are an error.
- Other options in this version: `posterize` (`floor(input/step)*step`), `output: 'perceptual-scale'`, `outputType`.

**`interpolateColors`** (`interpolate-colors.ts`, ~699): parses each color string to a packed RGBA number (`processColor`; supports hex, rgb, hsl, hwb, lab, lch, oklab, oklch), then interpolates channels in sRGB via `interpolateColorsRGB`, with `easing` and `posterize` only. It does not take extrapolation options. Interpolation is in sRGB, not in the source space (inference from the `processColor` to `interpolateColorsRGB` call path).

### 2.5 `spring()`

Source: `packages/core/src/spring/index.ts`, `spring-utils.ts`, `measure-spring.ts`.

**Stepped with closed-form substeps, cached.** `springCalculation` loops `f = 0 .. floor(frame)`, calling `advance` once per integer frame, then once more for a fractional remainder. `advance` applies the exact damped-oscillator solution over `deltaTime = min(now - lastTimestamp, 64)` ms, starting from the previous `{current, velocity}`. Math (`spring-utils.ts`):

```ts
zeta = c / (2*sqrt(k*m));  omega0 = sqrt(k/m);  omega1 = omega0*sqrt(1 - zeta**2);
// zeta < 1: toValue - e^(-zeta*omega0*t) * (sin(omega1 t) * (v0 + zeta*omega0*x0)/omega1 + x0 cos(omega1 t))
// else:     toValue - e^(-omega0 t) * (x0 + (v0 + omega0*x0) t)     // critically damped formula
```

Observations from the code:
- Default config: `damping 10, mass 1, stiffness 100, overshootClamping false`. `damping <= 0` throws.
- `zeta >= 1` uses the critically damped formula, so a strongly overdamped spring (`zeta > 1`) is not solved exactly. This is my reading of the `zeta < 1 ? ... : ...` branch, not a tested result.
- Because each step is an exact solution, step results compose, so the result is nearly independent of fps. The 64 ms cap is the exception: below about 15.6 fps one step is shortened. (Inference.)
- Results are memoised in module-level `calculationCache` keyed by frame and config. Resuming only from an integer previous frame. This cache exists because stepping from 0 is O(frame).
- `overshootClamping`: `Math.min(current, 1)` on the unit spring.
- `from`/`to`: `interpolate(inner, [0,1], [from,to])`.
- `delay`: subtracts from the frame (adds when `reverse`). The spring is at its start value until then (negative frame clamps to 0 in `springCalculation`).
- `reverse`: `frame' = (durationInFrames ?? naturalDuration) - frame`.
- `durationInFrames` stretching: `time' = frame / (durationInFrames / naturalDuration)` where `naturalDuration = measureSpring(...)`. After `delayProcessed > durationInFrames` it returns `to` exactly. At the stretched end the value is within the threshold of `to`, not equal, so a jump of up to 0.005 is possible at that frame (inference from the code path).

**`measureSpring`:** steps frame by frame from 0 until `|current - toValue| < threshold` (default 0.005). Because a spring can ring back out, it then requires 20 consecutive frames within threshold, restarting the count and resetting `finishedFrame` on any excursion. Returns that frame. Cached by `fps, damping, mass, overshootClamping, stiffness, threshold`. `threshold = 0` returns `Infinity`; `1` returns 0. The answer is an integer frame count, so it depends on fps.

### 2.6 `Easing`

Source: `packages/core/src/easing.ts` (taken from React Native's Animated Easing).

Plain curves: `step0`, `step1`, `linear`, `ease` (bezier .42,0,1,1), `quad`, `cubic`, `poly(n)`, `sin`, `circle`, `exp`, `bounce`. Parameterised factories: `elastic(bounciness)`, `back(s = 1.70158)`, `bezier(x1,y1,x2,y2)`, `spring(config)`. Combinators: `in(f) = f`, `out(f) = t => 1 - f(1 - t)`, `inOut(f)`: `t < .5 ? f(2t)/2 : 1 - f((1-t)*2)/2`. All "base" curves are ease-in shaped; `out` and `inOut` build the others. `circle` and `bounce` clamp to [0,1] so `extend` does not return NaN. `Easing.spring` runs a 30-frame spring at fps 30 mapped over `t` in [0,1]; with `allowTail` it extends past 1.

Check against canvas-loop: `ease.ts` `out-back` equals `Easing.out(Easing.back())` (I expanded both by hand; they match). `in`/`out`/`in-out` are the cubic of `Easing.in(Easing.cubic)` etc. `step` in canvas-loop (`u < 1 ? 0 : 1`) equals `step1`.

### 2.7 `@remotion/paths`

Source: `packages/paths/src/`. Code is copied from `svg-path-properties` and `d3-interpolate-path` (headers say so).

- `getLength(path)`: `construct(path).totalLength`.
- `getPointAtLength(path, length)` and `getTangentAtLength(path, length)`: call `construct(path)` every call (no cache visible in these files); return `null` if `length > totalLength`; find the instruction by `getInstructionIndexAtLengthFromConstructed`, then ask that instruction. The tangent is a unit vector; `{x:0,y:0}` for degenerate.
- **Arc length of Beziers:** 20-point Gauss-Legendre quadrature (`getCubicArcLength`, `n = 20`, tables in `helpers/bezier-values.ts`). **Length to parameter:** `t2length` in `helpers/bezier-functions.ts` starts at `t = length/total`, then a search that tries `t ± step`, halves `step` on failure, until error < 0.001 of total length. That is a numeric inverse, not a lookup table.
- **Elliptical arcs** use a table: `approximateArcLengthOfCurve` samples 500 chords and stores `{t, arcLength}` pairs (`helpers/arc.ts` ~175-215). So arc-length tables exist only for `A` commands. Lines are exact.
- `evolvePath(progress, path)`: returns `{strokeDasharray: "L L", strokeDashoffset: L - progress*L}`; at `progress === 0` it uses `1.5 * L` to hide a rounding artifact. This is a CSS stroke trick. It does not change the geometry.
- `cutPath(d, length)`: parses, reduces to M/L/C/Z, sums instruction lengths, and splits the instruction that crosses `length` (`cutInstruction`, with `Z` treated as `L` back to the start). Returns a new path string. This does change geometry.
- `interpolatePath(value, a, b)` and `interpolatePaths(input, range, paths, options)`: morph between paths by splitting segments until counts match (from d3-interpolate-path), then interpolate coordinates. The `interpolatePaths` options reuse `interpolate`'s `easing`, `posterize`, and `extrapolate` (minus `identity`).

### 2.8 `random`, `@remotion/noise`

- `random(seed)` (`packages/core/src/random.ts`): `mulberry32` of the seed. A string seed goes through a 32-bit string hash; a number seed goes through `seed * 10000000000`. `null` returns `Math.random()`. It is a **hash**, one value per seed, not a stream. Call it with `frame`-derived seeds to get a per-frame value.
- `noise2D/3D/4D(seed, ...coords)` (`packages/noise/src/index.ts`): wraps the `simplex-noise` package, with a FIFO cache of 10 generators per dimension. Each generator is built as `createNoise2D(() => random(seed))`. `random(seed)` returns the same number each call, so the generator's source of randomness is constant. I did not check what that does to the permutation table (section 6).

### 2.9 `@remotion/transitions` timings

Source: `packages/transitions/src/timings/*.ts`, `TransitionSeries.tsx`.

A `TransitionTiming` is `{getDurationInFrames({fps}): number, getProgress({frame, fps}): number}`. `linearTiming({durationInFrames, easing})` is `interpolate(frame, [0, d], [0, 1], {clamp, clamp})`. `springTiming({config, durationInFrames, durationRestThreshold, reverse})` takes its duration from `options.durationInFrames` or `measureSpring({fps, ...})`. In `TransitionSeries`, each transition's duration is subtracted from the following sequence's start (`transitionOffsets -= duration`), so total length is the sum of sequences minus the sum of transitions. The duration is resolved lazily, with `fps` passed in, because a spring's length depends on fps. That is the design point worth keeping: a duration may be a function of the environment.

### 2.10 fps

- Every helper takes frames. `spring` and `measureSpring` take an explicit `fps`. `interpolate`, `Easing`, `Series`, `Loop`, `Sequence`, `random`, noise take none.
- `useVideoConfig()` supplies `{fps, durationInFrames, width, height}` (`use-video-config.ts`). Authors convert by hand: `1.5 * fps`.
- `validateFps` (`validation/validate-fps.ts`): finite, positive, number. GIF <= 50.
- Pitfalls when fps changes: every `durationInFrames`, `from`, `offset`, `premountFor` and keyframe time in your code changes meaning. `measureSpring` returns a different frame count. Integer-only `Series` `offset` forbids half-frame shifts. The only seconds-based knob is `defaultPremountInSeconds`.

## 3. canvas-loop today

- `ease.ts`: `ease(name, u)` (six named curves, clamps `u`), `tween(keys, t, ease?)` and `tweenPoint`. Per-keyframe easing: `[time, value, ease]` eases the span that starts at that keyframe. Equal times are allowed; the later key wins. Unit-free: `t` is whatever the caller passes.
- `engine.ts`: `STEP_MS = 1000 / 60`; `tick` messages carry `frame`; `draw` sees `model.frame`.
- `busy-square` sketches do the missing work by hand:
  - `track-tea.ts`: `PERIOD = 2400` frames; `at()` wraps with `((frame % PERIOD) + PERIOD) % PERIOD`, finds the span by scan, and handles the wrap-around by synthesising a key at `last - PERIOD`. `loop()` computes times from distance / `speed` and then rescales to fill the period.
  - `house-tea.ts`: `PERIOD = 4800`; `DAY` lists `{spot, stay, act}`; `STRETCHES` builds walk and stay intervals and rescales `stay` by `k` to fill the day; `routine(f)` is a lookup by frame; `errands(pokes)` chains click-driven detours, each starting at `routine(start).p`.
  - `quill-tea.ts`: `frame % 190 < 7` for blinks, `Math.sin(frame / 30)` for breathing.
  - `folk-tea.ts`: `stride: frame * min(1.4, speed) * 0.3` for gait.

All of these are frame counts at a fixed 60 Hz. Changing the step rate changes the speed of everything.

## 4. Translation sketches

Time is `Seconds` (a `number`). The engine converts once: `t = frame / 60`. All helpers are pure.

```ts
export type Seconds = number;

/** A half-open interval [start, end) on some parent clock. */
export interface Span { readonly start: Seconds; readonly end: Seconds; readonly dur: Seconds }

/** Local time inside a span: t - start. Not clamped (as Remotion's useCurrentFrame). */
export function local(t: Seconds, s: Span): Seconds;
/** 0..1 across the span, clamped. */
export function progress(t: Seconds, s: Span): number;
/** True in [start, end) with a tolerance of half a tick. */
export function within(t: Seconds, s: Span): boolean;
/** Local time held at the span's end (Freeze). */
export function hold(t: Seconds, s: Span): Seconds;
```

Typed, lexically scoped timelines. The key type comes from the object literal, so `day.supper` is a compile-time property:

```ts
type Part = Seconds | { readonly dur: Seconds; readonly offset?: Seconds };

/** A Series: each part starts at the cursor + offset; cursor += dur + offset. Negative offset overlaps. */
export function series<const P extends Record<string, Part>>(start: Seconds, parts: P): { readonly [K in keyof P]: Span } & { readonly all: Span };

const day = series(0, { wash: 3, breakfast: { dur: 4, offset: -0.5 }, supper: 6 });
// day.supper.start  -- a typo is a type error; no string markers
```

Nesting is lexical: build a child series from a parent span's start, `series(day.supper.start, { cook: 2, eat: 3 })`. Nested offsets then compose by ordinary arithmetic, as in `cumulatedFrom`.

Durations that depend on content (Remotion's lazy `getDurationInFrames`): a part may be a function evaluated once at build time, e.g. `() => walkDuration(path, speed)`. The result is still a plain `Span`.

Loop and periodic events:

```ts
/** Loop: which iteration, and the time reset to 0 inside it. times defaults to Infinity. */
export function cycle(t: Seconds, period: Seconds, times?: number): { readonly i: number; readonly t: Seconds };
/** A pulse: true for the first `dur` of each `period`, offset by `phase`. Replaces `frame % 190 < 7`. */
export function every(t: Seconds, period: Seconds, dur: Seconds, phase?: Seconds): boolean;
```

`tween`/`ease` extensions (all in seconds, no extra option object unless needed):

```ts
export type Extrapolate = "clamp" | "extend" | "wrap" | "identity";
export function tween(keys: readonly Keyframe<number>[], t: Seconds, opts?: { ease?: EaseName; left?: Extrapolate; right?: Extrapolate }): number;
```

`wrap` wraps over `[keys[0].t, keys.at(-1).t]` before choosing a segment, as Remotion does. That deletes the synthetic-key code in `track-tea.ts` `at()`.

Spring in seconds, closed form:

```ts
export interface SpringConfig { stiffness?: number; damping?: number; mass?: number; clamp?: boolean }
/** Exact solution of the damped oscillator at time t >= 0, from 0 to 1. Handles under-, critically and over-damped. */
export function spring(t: Seconds, cfg?: SpringConfig): number;
/** First time after which |spring - 1| stays below `threshold`. Analytic bound or fine sampling; deterministic either way. */
export function settleTime(cfg?: SpringConfig, threshold?: number): Seconds;
```

Remotion's integer-frame stepping exists to cache by frame. canvas-loop's `draw` is a pure function of time, and the exact solution is a closed form from t = 0, so no stepper and no cache.

Paths:

```ts
export interface PathTable { readonly length: number }
/** Build once (module scope or init), not per call. */
export function pathTable(cmds: readonly PathCommand[]): PathTable;
export function pointAt(p: PathTable, dist: number): Vec2;
export function tangentAt(p: PathTable, dist: number): Vec2;
export function cut(p: PathTable, from: number, to: number): readonly PathCommand[];
```

Walking then reads `pointAt(table, speed * local(t, walk))`, and gait is `stride = dist * k`.

## 5. Dispositions

| Item | Disposition | Traced to |
|---|---|---|
| `Sequence` local time (`t - from`, nested offsets add) | **Adopt** as `Span` + `local`/`progress`/`within`, in seconds | `house-tea.ts` `routine(f)` and `STRETCHES`; boxholder wants `Sequence` local time |
| Range rule `[from, from+dur)` with float tolerance | **Adopt**, tolerance half a tick | `frame/60` is not exact; Remotion needed `getSequenceBoundaryTolerance` for the same reason |
| `premountFor` / `postmountFor` | **Reject** | Exists to warm React mounts. `draw` rebuilds a tree each frame. Revisit only if `picture` caching needs warm-up (unverified) |
| `<Sequence freeze>` / `Freeze` | **Adopt** as `hold(t, span)` | Folks that stop at a destination; `house-tea.ts` "there" phase |
| `Series` + `offset` + overlap | **Adopt** as `series()` returning a typed record | `house-tea.ts` `DAY`/`STRETCHES`; boxholder wants `supper.start` |
| `Loop` (resets local time per iteration) | **Adapt** as `cycle(t, period, times)` | `track-tea.ts` `PERIOD`; `house-tea.ts` `PERIOD`; add `times` and iteration index |
| `interpolate` `wrap` | **Adopt** as `left`/`right: "wrap"` on `tween` | `track-tea.ts` `at()` hand-wrap |
| `interpolate` `extend`, `identity` | **Adopt** `extend`; **later** `identity` | `extend` for overshoot and linear velocity; no sketch needs `identity` |
| Strictly increasing input range | **Reject** | `ease.ts` allows equal times as jumps; sketches rely on it |
| Per-segment easing arrays | **Reject** (already covered) | `ease.ts` per-keyframe `[t, v, ease]` does the same |
| `interpolateColors` (sRGB) | **Later** | Sketches use LCH via `tweenPoint`; a color-space-aware tween is a separate decision |
| `spring()` stepped integrator, frame cache | **Reject** | `draw` is a pure function of t; closed form needs no cache |
| `spring` maths, `reverse`, `delay`, `overshootClamping` | **Adapt** as closed-form `spring(t, cfg)`, `settleTime`; add the overdamped branch; `delay`/`reverse` are `local()` and `1 - spring` | `ease.ts` `out-back` is a spring stand-in |
| `durationInFrames` stretching of a spring | **Adapt**: scale time by `settleTime / dur` | Fit a spring into a span; avoid the 0.005 jump by snapping to 1 at `dur` |
| `Easing` set and combinators | **Adapt**: add `bezier`, `bounce`, `elastic`, `poly`, and `out`/`in-out` over any base curve | `ease.ts` has six names; `quill-tea.ts` uses ad hoc sin |
| `Easing.spring` as an easing | **Later** | Needs `spring` first |
| `getLength`, `getPointAtLength`, `getTangentAtLength` | **Adopt the idea**, **adapt the code**: build a table once; Gauss-Legendre for Beziers; exact for lines | `track-tea.ts` `loop()` approximates distance with `hypot`; `folk-tea.ts` gait from speed |
| `evolvePath` (dash offset) | **Reject** | CSS trick; canvas draws geometry |
| `cutPath` | **Adopt** as `cut(table, from, to)` | Strokes that draw on (ink brushes, `paint-tea.ts`) |
| `interpolatePath` | **Later** | No sketch morphs shapes yet (unverified) |
| `random(seed)` hash | **Adapt** as pure `hash(seed)` if `u.random()` cannot be called from a draw-time helper | `tea.ts` already has seeded `random()` in `init`/`update`; blink jitter in `quill-tea.ts` needs a draw-time source |
| `@remotion/noise` | **Later** | Wandering motion; check the constant-source concern first |
| Transition timings, lazy durations, overlap-by-subtraction | **Adapt** as lazy part durations in `series()` | Walk legs whose length comes from path length (`house-tea.ts` `legTime`) |
| Frames as the unit | **Reject** | Boxholder constraint: seconds. Convert once at the engine edge |
| Errands (dynamic queue chained from click events) | **No Remotion equivalent** | `house-tea.ts` `errands()`; `series()` can build the spans, but ordering by pokes stays in the sketch |

## 6. Unverified

- I did not run any Remotion code. All behaviour above comes from reading source at the commit named at the top.
- The `easing`-array length validator (the "validated above" comment in `resolveEasingForSegment`): I did not read `assertValidInterpolateEasingOption` to confirm it requires `inputRange.length - 1` entries.
- Whether `getPointAtLength`/`getTangentAtLength` cache `construct(path)` anywhere outside the files I read. I saw no cache in them.
- The spring claims marked "inference": near fps-independence, and the 64 ms cap limit near 15.6 fps. Plot at several fps to confirm.
- `zeta > 1` handled by the critically damped formula. Compare to the exact overdamped solution.
- `@remotion/noise`: `createNoise2D(() => random(seed))` returns one constant. I did not read `simplex-noise` to see how it fills its permutation table from that.
- `interpolateColors` space: I read `interpolateColors` and saw `interpolateColorsRGB`; I did not read the body to confirm channel-wise sRGB mixing.
- `getSequenceBoundaryTolerance` internals. I only know it guards fractional clocks.
- The Remotion documentation site: not consulted. Doc URLs in source comments are `https://www.remotion.dev/docs/<name>`; behaviour claims rest on source only.
- Whether `picture` caching in canvas-loop would benefit from a premount analogue: not investigated.
