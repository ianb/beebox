# Motion Canvas and Revideo animation helpers, for canvas-loop

Snapshot of 2026-11-21. Sources: shallow clones of `github.com/motion-canvas/motion-canvas` (commit `7b91435`, dated 2026-07-02) and `github.com/redotvideo/revideo` (HEAD, dated 2026-07-15). Paths below are relative to those repositories. This note covers helpers only. It skips the editor, renderer, scene-as-video and the reactive node tree, except where they explain a helper.

## 1. Summary

Motion Canvas animation is generators on threads. Every helper that sequences time (`chain`, `all`, `any`, `delay`, `loop`) is a generator that yields once per frame and writes into mutable signals. That model cannot give canvas-loop a pure `draw(model, t)`. The helpers underneath it can, because most are plain functions.

Most useful ideas, in order:

1. **Timelines as values.** Every combinator has a duration that is computable ahead of time, so each one maps to a pure `{ duration, at(t) }` value. `chain` is offset-and-sum, `all` is max, `any` is min with the losers frozen, `sequence` is staggered offsets. Section 3 gives signatures.
2. **Easing as `(u, from, to)` with `create*` factories** for the families that take a parameter (back, elastic, bounce). canvas-loop has six eases and no parameters.
3. **`deepLerp` and per-type `lerp`**: one `mix(a, b, u)` that works on numbers, tuples, records, strings and colours.
4. **`Color.lerp` defaults to LCH**, and fades alpha when one end is null. canvas-loop already draws with `ok(...)`, so an OKLab/OKLCH mix is the natural match.
5. **`spring` as a closed-form function of time.** Motion Canvas steps it. The damped oscillator has an exact solution, so it becomes pure and frame-rate neutral.
6. **Curve trimming by arc length** (`start`/`end` as fractions of length) and `getPointAtPercentage`, which gives draw-on strokes and objects that ride a path.
7. **Seeded `Random`** (mulberry32). Small enough to copy, and seedable per piece.
8. **Rejected on purpose:** `useDuration`/`waitUntil` (string time events), `every` (stateful and frame-counted), `makeRef` (a JSX mechanism).

Revideo adds no animation helper beyond Motion Canvas. See section 2.12.

## 2. Per-helper notes

For each helper: what it does, then whether it can be a pure function of seconds.

### 2.1 Timing functions

Source: `packages/core/src/tweening/timingFunctions.ts`.

Interface: `TimingFunction = (value: number, from = 0, to = 1) => number`. The function eases `value` (0..1) and then maps the result onto `from..to` with `map`. So an ease and a lerp are one call.

Full list:

- Sine, quad, cubic, quart, quint, expo and circ, each as `easeIn*`, `easeOut*` and `easeInOut*`.
- Back, elastic and bounce, each in the same three forms, built by factories: `createEaseInBack(s = 1.70158)`, `createEaseOutBack`, `createEaseInOutBack(s, v = 1.525)`, `createEaseInElastic(s = 2.094395)` (and out, in-out with `s = 1.39626`), `createEaseInBounce(n = 7.5625, d = 2.75)` (and out, in-out). The plain names are the factories called with defaults: `export const easeOutBack = createEaseOutBack()`.
- `linear`, plus `sin(value, from, to)` and `cos(value, from, to)`, which remap `Math.sin` of an unbounded input onto `from..to`. These are oscillators, not easings.

The easings come from easings.net (comment at the top of the file). canvas-loop's `out-back` is the same formula as `createEaseOutBack` with `s = 1.70158`. canvas-loop's `in`, `out` and `in-out` are the cubic forms.

Notes for us:

- Bounce and elastic have no clamp. `easeOutElastic` special-cases 0 and 1 exactly. Back overshoots by design.
- `easeOutBounce` uses the constant `1.505 / d` where easings.net uses `1.5 / d`. I did not check why. Treat as unverified if copying.
- All are pure. Adopt the shape and the `create*` convention. Names stay as canvas-loop `EaseName` strings; parameterised ones need a second form, for example `{ ease: "out-back", s: 2.5 }`, or a function value.

### 2.2 `tween()` and `.to()` chaining

Sources: `packages/core/src/tweening/tween.ts`, `packages/core/src/signals/SignalContext.ts` (lines ~195-300).

`tween(seconds, onProgress)` is a generator. It reads the thread time, calls `onProgress(0, 0)`, then each frame calls `onProgress(time / seconds, time)` while `endTime > thread.fixed`, yields, and finally calls `onProgress(1, seconds)` exactly. The last call guarantees the end value regardless of frame size.

`signal.to(value, duration, timing, interp)` builds a task. In `SignalContext.tweener` it reads `from = this.get()` when the tween starts, then sets `interpolation(from, target, timing(v))` each frame. Chained calls (`.to(...).to(...).wait(..).back(..)`) push generators to a queue and run them in order. `.back(time)` returns to `initial`, the value the signal had before any tween.

Two points carry over:

- The `from` value is read at run time. This is what makes a chain relative and interruptible. A pure version must supply `from` another way (section 3, `track`).
- `timing` and `interp` are two separate arguments: the time curve and the value interpolation. Both default to the previous call's. That separation is the useful design. canvas-loop's `tween(keyframes, t)` merges them in one function.

Pure form: `at(t) = interp(from, to, ease(clamp(t / seconds)))`. The generator adds nothing.

### 2.3 Interpolation of compound values

Source: `packages/core/src/tweening/interpolationFunctions.ts`.

- `map(from, to, v)` is `from + (to - from) * v`. `remap`, `clamp` and `clampRemap` sit beside it.
- `deepLerp(from, to, v)` dispatches on type: numbers use `map`; strings use `textLerp`; booleans flip at 0.5 (`boolLerp`); objects with a `.lerp` method call it; equal-length arrays lerp element-wise; plain objects and Maps lerp per key over the union of keys; anything else jumps to `to`. At `v === 0` it returns `from`, at `v === 1` it returns `to`. A null end warns and returns undefined.
- `textLerp(from, to, v)` morphs strings by character. When `to` is at least as long as `from`, it reveals `to` left to right while keeping the remaining `from` characters. When `to` is shorter, it works right to left. It never invents characters. Pure and deterministic.
- `arcLerp(v, reverse, ratio)` returns a `Vector2` of per-axis progress: `x = sin(r)` and `y = 1 - cos(r)` (swapped when `reverse`). `Vector2.arcLerp(from, to, v, reverse, ratio)` feeds that into `Vector2.lerp`, so a point travels a curved path between two corners instead of a straight line. `ratio` defaults to `from.sub(to).ctg`. I read the code but did not verify the visual result.
- `Vector2.lerp(from, to, v)` accepts a number or a `Vector2`, so each axis can run on its own progress (`packages/core/src/types/Vector.ts` line 89). `Vector2.polarLerp` interpolates angle and magnitude about an origin, with a `counterclockwise` flag (same file, line 165).
- `Color.lerp(from, to, v, colorSpace = 'lch')` mixes with chroma-js `mix` (`packages/core/src/types/Color.ts` line 62). A string end is parsed first. A null end becomes the other colour at alpha 0, so null fades in or out. `Color.createLerp(space)` returns a fixed-space function.

All pure. `deepLerp` is the most reusable idea. canvas-loop's `tweenPoint` handles number tuples only.

### 2.4 `spring` and the presets

Source: `packages/core/src/tweening/spring.ts`.

A `Spring` is `{ mass, stiffness, damping, initialVelocity? }`. `makeSpring(mass, stiffness, damping, initialVelocity)` builds one. The generator `spring(spring, from, to, settleTolerance = 0.001, onProgress, onEnd)` is a stepped simulation:

- Force: `-stiffness * (position - to) - damping * velocity`.
- Update: `velocity += force / mass * dt`, then `position += velocity * dt` (semi-implicit Euler).
- It advances in fixed steps of 1/120 s up to the thread time, with one shorter step for the remainder. So the step size depends on the frame length. This is a mild frame-rate dependence.
- It stops when both `|to - position|` and `|velocity|` are under the tolerance, sets the thread time to the simulation time, and calls `onProgress(to, ...)`. So its duration is only known by running it.

Presets (all `makeSpring(mass, stiffness, damping, initialVelocity)`): `BeatSpring (0.13, 5.7, 1.2, 10)`, `PlopSpring (0.2, 20, 0.68, 0)`, `BounceSpring (0.08, 4.75, 0.05, 0)`, `SwingSpring (0.39, 19.85, 2.82, 0)`, `JumpSpring (0.04, 10, 0.7, 8)`, `StrikeSpring (0.03, 20, 0.9, 4.8)`, `SmoothSpring (0.16, 15.35, 1.88, 0)`. Default when `null`: `(0.05, 10, 0.5)`. The initial velocity is in position units per second.

Pure form: this is a damped harmonic oscillator, so it has a closed form. With `w0 = sqrt(k/m)` and `zeta = c / (2 sqrt(k m))`: underdamped (`zeta < 1`) is `x(t) = to + e^(-zeta w0 t) (A cos wd t + B sin wd t)` with `wd = w0 sqrt(1 - zeta^2)`, where A and B come from the start offset and `initialVelocity`. Critical and overdamped have their own forms. Settle time comes from the envelope `e^(-zeta w0 t)` against the tolerance, found once at construction. That gives `{ duration, at(t) }` like any other timeline, with exact seek. The presets then become data. Results will differ slightly from Motion Canvas's Euler steps; match by eye, not by number. A spring is also the natural interruption primitive: starting a new spring from the current position and velocity keeps motion continuous.

### 2.5 Flow combinators

Sources: `packages/core/src/flow/*.ts`, `packages/core/src/threading/join.ts`, `Thread.ts`, `threads.ts`. Each runs on a thread with two clocks: `thread.time()` (a signal, where tasks account for their own duration) and `thread.fixed` (the frame-stepped clock).

- `waitFor(seconds, after?)`: `target = thread.time() + seconds`; yields while `target - step > thread.fixed`, with `step = framesToSeconds(1)`; then sets `thread.time(target)`. The thread time ends exactly on target even though frames are quantised. Duration: `seconds`.
- `waitUntil(event, after?)`: `waitFor(useDuration(event))`. See 2.9.
- `chain(...tasks)`: runs each generator in turn with `yield*`. A plain callback in the list is called with no time cost. Duration: the sum.
- `all(...tasks)`: yields each task, which spawns it as a child thread, then `join(...tasks)`. `join` waits until every child is cancelled (finished), then sets the parent time to `max(startTime, max(child times))`. Duration: the maximum.
- `any(...tasks)`: same spawn, then `join(false, ...tasks)`. `join` waits until the first child finishes, then sets the parent time to `max(startTime, min(finished child times))`. Duration: the minimum of the finished ones.
- **Does `any` cancel the others?** Yes, by a side route. The losers are children of the `any` thread. When the `any` generator returns, `threads()` calls `thread.cancel()` on it. The `canceled` getter is `isCanceled || parent.canceled`, so the children read as cancelled and are skipped from then on. `cancel()` also calls `runner.return()`. The losers stop where they were, with their signals left at their last written value. No cleanup runs unless the generator uses `finally`. (Read from `Thread.ts` and `threads.ts`; I did not run it.)
- `sequence(delay, ...tasks)`: for each task, spawn it then `waitFor(delay)`; then `join(...tasks)`. This is a stagger. Task `i` starts at `i * delay`. Duration: `max(n * delay, max_i(i * delay + dur_i))`. The trailing wait after the last task counts. That is a quirk: a stagger of short tasks lasts `n * delay`, not `(n - 1) * delay + dur`.
- `delay(seconds, task)`: `waitFor(seconds)` then the task or callback. Duration: `seconds + dur`.
- `loop(n, factory)` / `loop(factory)`: calls `factory(i)` for each iteration and `yield*`s it; a callback that returns void yields one frame. An infinite loop on the root thread is an error; it must be spawned. Duration: the sum of iteration durations.
- `loopFor(seconds, factory)`: `target = thread.time() + seconds`; repeats `factory(i)` while `target - step > thread.fixed`; then sets the time to `target`. The last iteration is not cut off, so it can overrun and then be pulled back to `target`. (Reading of the code; unverified by running.) Duration: `seconds`.
- `loopUntil(event, factory)`: `loopFor(useDuration(event), factory)`.
- `every(interval, callback)`: returns `{ runner, setInterval, setCallback, sync }`. The runner is a forever generator that counts frames and calls `callback(tick)` when `acc >= secondsToFrames(interval)`. `secondsToFrames` is `Math.ceil(seconds * fps)` (`packages/core/src/app/PlaybackStatus.ts` line 14), so the interval is rounded up to whole frames and depends on fps. It has no duration; it runs until cancelled.
- `useDuration(name)`: see 2.9. `run(fn)`, `noop()`: naming and empty-task helpers.

**Pure or not.** `waitFor`, `chain`, `all`, `any`, `sequence`, `delay` and `loop` with a known iteration length all have durations computable ahead of time from their children. Only `every` and open-ended `loop` lack one. Duration algebra is the whole job, and it is arithmetic.

### 2.6 Curves

Sources: `packages/2d/src/lib/curves/*.ts`, `packages/2d/src/lib/components/Curve.ts`, `Line.ts`, `Spline.ts`, `Knot.ts`, `Path.ts`.

- **Profile.** A curve component builds a `CurveProfile = { arcLength, segments, minSin }` (`CurveProfile.ts`). Each `Segment` has `arcLength`, `getPoint(u)` and `draw(ctx, start, end, move)`, where `start`/`end` are fractions of that segment. `Line` uses `getPolylineProfile`, `Spline` uses `getBezierSplineProfile`, `Path` uses `getPathProfile` over SVG path data.
- **Arc-length parametrisation.** `getPointAtDistance(profile, d)` clamps `d`, walks segments subtracting each `arcLength`, and calls `segment.getPoint(d_local / segment.arcLength)`. `Curve.getPointAtPercentage(p)` maps `p` to a distance with `startOffset + offsetArcLength * p`, then calls that. For polynomial segments (Bezier), `getPoint` uses `UniformPolynomialCurveSampler` (`UniformPolynomialCurveSampler.ts`): 20 samples of chord length, a cumulative-distance table, and linear remap from distance to the Bezier parameter `t`. So motion at constant `p` speed is constant speed in pixels, to sampling accuracy. Each result carries `position`, `tangent` and `normal`.
- **Segment length.** Bezier `arcLength` comes from an SVG element: `CubicBezierSegment.getLength` sets a `d` attribute on a DOM `<path>` and calls `getTotalLength()` (line ~70). Length is therefore browser-computed, which matters for determinism and for headless runs. (`QuadBezierSegment` does the same.)
- **Trimming.** `start` and `end` are fractions (0..1) of the offset length. `startOffset` and `endOffset` are pixel insets. `curveDrawingInfo` converts both to distances, swaps them if reversed, and draws each segment's sub-range with the clamped relative fractions. It stops once past `end`. Animating `end` from 0 to 1 draws the stroke on; animating both gives a travelling dash. A closed curve only closes its path when all four values are at their initial state.
- **Arrows.** `startArrow` and `endArrow` are booleans, `arrowSize` is pixels. The arrow size is capped at half the visible distance, and the stroke is shortened by `arrowSize / 2` at each arrowed end so the head sits on the tip.
- **Polyline `radius`.** `getPolylineProfile(points, radius, closed)` replaces each corner by a `CircleSegment`. The safe radius is `min(radius, tan(angle / 2) * distance_to_neighbour * share)`, where the share is 1 for the first and last leg and 0.5 for the others, so two neighbouring corners cannot overrun a shared leg. A closed polyline is rounded at the join as well, by a duplicated midpoint of the first and last points.
- **Spline.** `Spline` takes `points` or `Knot` children, plus `smoothness` (default 0.4). Each `Knot` has `startHandle`, `endHandle` and an `auto` blend per side (0 = use the given handle, 1 = use the computed one). The computed handle follows scaledinnovation.com's spline method (cited in `getBezierSplineProfile.ts`): the neighbour-to-neighbour vector scaled by `smoothness`, split between the two sides in proportion to the distances to the neighbours. With `points`, every knot is fully auto. An open spline with auto end knots starts and ends in quadratic segments; the rest are cubic.
- **Curve morphing.** `createCurveProfileLerp.ts` (471 lines) interpolates between two profiles by resampling them to polygons. Not needed.

Pure form: a profile is a value built once from the points; `pointAt(p)` and `slice(a, b)` are pure. Cache the profile in the model or compute it from constants at module scope. Replace the DOM length call with a numeric length (Gauss-Legendre or fine subdivision) so it runs in the headless Node path too. Unverified whether canvas-loop's headless runner has a DOM; I did not look.

### 2.7 Utility helpers

Source: `packages/core/src/utils/` (and `scenes/Random.ts`).

- `range(length)` / `range(from, to)` / `range(from, to, step)`: array of numbers; step defaults to ±1; empty when the span is empty or the sign is wrong (`range.ts`). Pure, trivial. Replaces `Array.from({ length: n }, (_, i) => i)`.
- `Random` (`packages/core/src/scenes/Random.ts`): `next()` is **mulberry32** (state += 0x6d2b79f5, then two `imul` mixes), returning a float in [0, 1). Methods: `nextFloat(from, to)`, `nextInt(from, to)`, `gauss(mean, stdev)` (Box-Muller, caching the second value), `floatArray`, `intArray`, `spawn()` (a child seeded from the parent). `useRandom(seed?, fixed = true)` returns the scene's `Random`, or a new one for a given seed; with `fixed = false` the seed is offset by the scene's editable seed. Deterministic, but stateful: draw order matters. For `draw(model, t)`, create `new Random(hash(seed, index))` inside `draw` for each thing that needs noise, so no state crosses frames. (My algorithm identification is from the code; I did not compare against a reference mulberry32.)
- `createRef` / `makeRef` / `createRefArray` (`createRef.ts`): `makeRef(obj, key)` returns a setter `(v) => { obj[key] = v }` so JSX `ref={makeRef(obj, 'x')}` fills a field. A JSX mechanism; no use here.
- `useDuration`, `useThread`, `usePlayback`, `useScene`, `useTime`: context accessors for the running generator. They are the reason helpers cannot run outside a scene.
- No easing or lerp helpers live in `utils` itself; they are in `tweening`. `packages/2d/src/lib/utils/` holds canvas path helpers (`CanvasUtils.ts`) and diffing, not animation.

### 2.8 Time units and fps

All public helper arguments are seconds. fps enters in three places:

1. The frame step: `waitFor` and `loopFor` use `framesToSeconds(1) = 1 / fps` to decide when to stop yielding.
2. `every` counts frames and rounds the interval up with `ceil(seconds * fps)`.
3. `spring` takes its step from the thread's fixed time, so the remainder step varies with the frame length.

`tween` itself is frame-neutral: `value = time / seconds` with `onProgress(1, seconds)` forced at the end. Helpers that finish on the exact target time keep the thread clock in seconds, so authoring is fps-neutral even though the frames are not. This matches the boxholder's constraint. canvas-loop already runs a fixed 60 Hz step (`canvas-loop/src/browser/runtime/engine.ts`, `STEP_MS`), so `t = frame / 60` is exact and a pure `at(t)` needs no clock at all.

### 2.9 `useDuration` and time events

Sources: `packages/core/src/utils/useDuration.ts`, `packages/core/src/scenes/timeEvents/EditableTimeEvents.ts`.

`useDuration(name)` registers a string-named event at the current thread time and returns its editable duration, which the editor stores in project metadata. A name collision logs an error and returns 0. This is the "string markers" mechanism the boxholder ruled out. The lexical replacement is a value: `const supper = chain(...)`, then `supper.start` and `supper.end`.

### 2.10 What a pure draw loses

A generator can run arbitrary code between frames, including callbacks and reading live state. The pure forms lose three things: `chain` callbacks (replace by a model change in `update`, or by sampling a step function), side effects in `every`, and `from` read at run time (replace by an explicit start value or an interruption record, section 3).

### 2.11 Interruption

Motion Canvas interrupts by cancelling a thread (`any`, or `Thread.cancel`). The signal keeps whatever value it last held, and the next `.to()` reads that as its `from`. canvas-loop can copy that behaviour with data. On a click, `update` computes the current value, `cur = anim.at(now - anim.start)`, and stores a new `Anim` whose `from` is `cur`. `draw` stays pure because the model holds the animations and the start times. `house-tea.ts` already does a version of this by recomputing `errands(pokes)` from the whole poke list; the combinators below would replace its hand-computed `start`, `arrive`, `done` and `end` fields.

### 2.12 Revideo

Revideo is a fork of Motion Canvas. In `packages/core/src` it:

- moves `map`, `remap`, `clamp` and `clampRemap` into `tweening/helpers.ts`;
- adds a standalone `flow/join.ts` (the same code as Motion Canvas's `threading/join.ts`);
- drops `useRandom`, `useDuration`, `loopUntil`, `noop` and `proxyUtils`.

Its timing functions, spring code, flow combinators and curve code differ from Motion Canvas only in formatting and import paths: the whitespace-insensitive diff of `timingFunctions.ts` and `spring.ts` showed only import lines. I did not diff the 2D components line by line. No Revideo helper adds to what is here.

## 3. Combinators as pure timeline values

The core type is a value with a known length and a sampler.

```ts
/** A span of motion. `at` is pure; `t` is seconds from the span's start, clamped to 0..duration. */
export interface Anim<T> {
  readonly duration: number;
  at(t: number): T;
}

/** An Anim placed on a parent timeline: `start` and `end` are lexical, in seconds. */
export interface Placed<T> extends Anim<T> {
  readonly start: number;
  readonly end: number;
}

type Mix<T> = (a: T, b: T, u: number) => T;

// Leaves
export function span<T>(seconds: number, from: T, to: T, opts?: { ease?: EaseName | ((u: number) => number); mix?: Mix<T> }): Anim<T>;
export function hold<T>(seconds: number, value: T): Anim<T>;               // waitFor
export function spring(from: number, to: number, s: SpringParams): Anim<number>; // closed form
export function mix<T>(a: T, b: T, u: number): T;                            // deepLerp

// Sequencing
export function chain<T>(first: Anim<T>, ...rest: ReadonlyArray<(from: T) => Anim<T>>): Anim<T>;
export function delay<T>(seconds: number, a: Anim<T>): Anim<T>;              // hold, then a
export function loop<T>(n: number, make: (i: number) => Anim<T>): Anim<T>;
export function loopFor<T>(seconds: number, make: (i: number) => Anim<T>): Anim<T>;

// Parallel, per channel
export function all<S extends Record<string, Anim<unknown>>>(channels: S): Anim<{ [K in keyof S]: SampleOf<S[K]> }>;
export function any<S extends Record<string, Anim<unknown>>>(channels: S): Anim<{ [K in keyof S]: SampleOf<S[K]> }>;
export function stagger<T>(gap: number, items: readonly Anim<T>[]): Anim<readonly T[]>;

// Lexical placement
export function place<T>(a: Anim<T>, start: number): Placed<T>;              // supper = place(chain(...), wash.end)
export function after<T>(prev: { end: number }, a: Anim<T>, gap?: number): Placed<T>;
```

Semantics, each matching the source above:

- **`chain`**: the first element is an `Anim`; each later element is a function from the previous end value to an `Anim`. That function takes over the role of `signal.to()` reading `from` at run time (2.2). `duration = sum`. `at(t)` finds the segment by cumulative offset and samples it.
- **`hold`** is `waitFor`: constant value, given duration.
- **`all`**: `duration = max`; each channel sampled at `min(t, own duration)`, so a finished channel holds its end value.
- **`any`**: `duration = min`; at `t >= min`, every channel is sampled at `min`. That is the pure equivalent of cancellation: losers stay at the value they had when the winner finished (2.5).
- **`stagger(gap, items)`**: item `i` starts at `i * gap`; `duration = max(i * gap + dur_i)`. This follows `sequence`, with the trailing `n * gap` term dropped. Recommend dropping the quirk and documenting it.
- **`delay`**: `hold` then the span, with the value before the start equal to the span's first value.
- **`loop(n, make)`**: `make(i)` is called for `i < n` when the Anim is built, not per frame, so iteration lengths may vary and the total is their sum. `loopFor` builds iterations until the cumulative length reaches `seconds`, then clamps `at` to `seconds`. Unlike Motion Canvas, an overrunning last iteration is cut at `seconds`, never extended.
- **Infinite loops** are not an `Anim`. Use a periodic function: `cycle(period, (u) => T)` with `u = (t % period) / period`. This replaces `every` too: a tick count is `Math.floor(t / interval)`, exact in seconds and independent of fps.
- **Lexical markers**: `const supper = place(chain(...), wash.end)`; later code reads `supper.start`, `supper.end`. Typos fail at compile time. No string names, no collision errors, no editor metadata.

**Model and `draw`.** The model stores `{ anim, startedAt }` pairs, with `startedAt` in seconds (`frame / 60`). `draw(model, t)` calls `anim.at(t - startedAt)`. Seeking is free. For interruption, `update` on a click builds `chain(span(0.15, cur, target), ...)` from `cur = old.at(t - old.startedAt)` and replaces the pair. Recording and replay stay deterministic because the same event log yields the same pairs.

**Alternative to "store Anims in the model".** Keep only the event log in the model and derive the `Anim`s in `draw` by folding the log, as `house-tea.ts` does with `errands(pokes)`. That keeps the model serialisable and frozen. Anims are closures, which do not serialise; so prefer the fold, and build Anims inside `draw` or a memoised selector. Cost is a re-fold per frame, which is small for dozens of events.

## 4. Dispositions

| Idea | Disposition | canvas-loop specific |
| --- | --- | --- |
| Full easing set (sine, quad..quint, expo, circ, back, elastic, bounce) with `from`/`to` arguments | Adopt | `src/core/ease.ts` has six eases and `tween` takes keyframes; add the missing families by name, keep the `u` form |
| `create*` factories for parameterised eases | Adapt | Parameterised eases need an option object (`{ ease, s }`) so a sketch stays serialisable; keep named presets as strings |
| `deepLerp` (numbers, strings, records, arrays, colours) | Adapt | Replaces `tweenPoint`'s number-tuple limit; drop the `warn` path and the Map and boolean cases; throw on shape mismatch, as `checkKeys` does now |
| `textLerp` | Later | No sketch morphs text today |
| `Vector2.arcLerp` / `polarLerp` | Later | Walkers in `folk-tea.ts` move by paths; arcs help hops and throws, but the juggling cascade already has its own parabola. Revisit when a piece needs it |
| `Color.lerp` in LCH, null fades alpha | Adapt | Use OKLab/OKLCH to match the `ok(...)` colour helper the busy-square pieces use; keep alpha fade for null ends |
| Closed-form spring | Adopt | Needs no clock and gives exact seek; gives click interruptions continuous motion. Presets become data |
| Stepped 120 Hz spring | Reject | Duration unknown until run; step depends on frame length; breaks seek |
| `chain` / `all` / `any` / `stagger` / `delay` / `hold` as `Anim` values | Adopt | `house-tea.ts` computes `start`, `arrive`, `done`, `end` by hand in `errands()`; the combinators make those fields fall out of the durations |
| `any` cancelling losers | Adapt | Pure form freezes losers at the winner's end time; fits click interruptions |
| `sequence` trailing wait | Reject | Quirk; use `max(i * gap + dur_i)` |
| `loop(n, make)` | Adopt | Build iterations eagerly in seconds; `track-tea.ts` repeats cycles by hand |
| `loopFor` overrun semantics | Reject | Cut the last iteration at the limit |
| Infinite `loop` / `every` | Reject | Replace with `cycle(period, f)` and `Math.floor(t / interval)`; `every` is frame-counted and fps-dependent |
| `.to().wait().back()` chain on a signal | Adapt | The `chain(first, ...(from) => Anim)` form keeps the relative `from` without a mutable signal |
| `useDuration` / `waitUntil` string events | Reject | Boxholder rule: typed lexical variables (`supper.start`) |
| Curve `start`/`end` trim by arc-length fraction | Adopt | Draw-on strokes and dashes for the brush layer; pure over a built profile |
| `getPointAtPercentage` with tangent and normal | Adopt | Walkers and objects riding a path in `folk-tea.ts`; the tangent orients the figure |
| DOM-based Bezier length | Reject | Use numeric length so headless and browser agree |
| Polyline `radius` (safe-radius rule) | Adopt | Rounded paths for walking routes; the rule against overlapping corners is the part to copy |
| `Spline` with knots and `smoothness` | Later | Smooth routes are useful; a polyline with `radius` covers today's pieces |
| Arrow heads (`arrowSize`) | Later | No arrow in any busy-square piece |
| Curve profile morphing (`createCurveProfileLerp`) | Reject | 471 lines for a case no piece has |
| `range` | Adopt | One-liner; used with `loop` and stagger |
| `Random` (mulberry32) | Adopt | Copy the algorithm; seed per call site inside `draw` so no state crosses frames |
| `makeRef`, `createRef`, `run`, `noop`, thread accessors | Reject | JSX and generator machinery |
| Revideo additions | Reject | None found |

## 5. Unverified items

- I did not run any Motion Canvas code. The `any` cancellation path, `loopFor` overrun and `sequence` duration are read from `Thread.ts`, `threads.ts`, `join.ts` and `scheduling.ts`, not observed.
- `easeOutBounce` uses `1.505 / d`, not the `1.5 / d` I remember from easings.net. I did not check the upstream page.
- Whether the Euler spring and my closed form match closely for the presets is untested. The presets' units (mass, stiffness, damping against seconds) are inferred from the update step.
- `arcLerp`'s visual result and the meaning of its `ratio` default (`ctg`) were not run.
- Chroma-js LCH hue wrapping (shortest path or not) was not checked; it lives in a dependency, not in the clones.
- I did not check whether `Color.lerp`'s LCH mix clamps out-of-gamut results.
- I did not check whether canvas-loop's headless runner has a DOM. The SVG `getTotalLength` call in Bezier segments would fail without one.
- The `UniformPolynomialCurveSampler` sample count is the default of 20 in its constructor; `PolynomialSegment` does not pass another value (grep of `Sampler` showed no override).
- The Revideo claim that only formatting and imports differ rests on a diff of `timingFunctions.ts` and `spring.ts` and a file listing; the 2D components and the rest of `flow` were compared by file name only.
- The `Mix`, `Anim` and `Placed` signatures are proposals, not tested against the `View` API in `canvas-loop/src/core/tea.ts`.
