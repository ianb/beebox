# Animation-library helper APIs, and what canvas-loop should take (2026-11-21)

Dated snapshot. It reviews the helpers that GSAP, anime.js v4, Motion, Popmotion, react-spring and Theatre.js offer for authoring motion. Each gets a disposition against canvas-loop. Library versions read from source: motion-dom 14.14.0, motion 14.14.0, anime.js 4.5.0, popmotion 11.0.5, @react-spring/core 10.1.2. GSAP and Theatre.js were read from docs only. Details that I could not verify are in the last section.

## Summary

- canvas-loop has `ease` (six curves) and `tween` (keyframes). Authors hand-roll the rest: `busy-square/track-tea.ts` rebuilds keyframe lookup with wrap-around, and `house-tea.ts` computes hammer strokes and bobbing with `% 60` arithmetic and `Math.sin(frame / 12)` (`house-tea.ts` lines 1057, 1228, 1443).
- Every library shares four ideas: a timeline that places segments relative to each other, a stagger that turns an index into a start offset, a spring that you describe by feel, and a small set of range utilities (`mapRange`, `snap`, `wrap`).
- Most of this is a pure function of time and fits the `draw`-is-pure rule with no model state. Only retargetable motion (GSAP `quickTo`, anime `createAnimatable`, Motion springs that inherit velocity) needs `{ value, velocity }` stored in the model.
- Position strings (`"<"`, `"+=0.5"`, labels) are the one authoring idea to replace. A timeline builder that returns typed span handles gives the same expressiveness with compile-time checking.
- Adopt: seconds as the unit, typed timeline, stagger, spring-by-feel (`bounce` + `visualDuration`) in closed form, `cubicBezier`, `steps`, `mapRange`/`wrap`/`snap`. Reject: string positions, mutable playback objects, variable-dt integrators.

## GSAP

Time unit: seconds. The default tween duration is 0.5 s and the default ease is `power1.out` ([Tween](https://gsap.com/docs/v3/GSAP/Tween/), [Eases](https://gsap.com/docs/v3/Eases/)).

**Timeline position parameter.** `tl.to(target, vars, position)`. The forms ([Timeline](https://gsap.com/docs/v3/GSAP/Timeline/)): a number (absolute seconds), `"+=1"` (gap after the end), `"-=1"` (overlap), `"label"`, `"label+=2"`, `"<"` (start of the last-added animation, with offsets `"<1"`), `">"` (end of the last-added animation, with offsets `">-2"`). A missing label is created at the timeline end. `defaults: { duration, ease }` flows into every child. Labels and `<`/`>` are strings, so a typo is a silent bug; `<` and `>` are implicit pointers at "the previous thing". Typed alternative: `const a = tl.add(...)` returns a `Span`; `tl.add(..., { at: after(a, 0.2) })`. A span in scope replaces a label; the compiler rejects an unknown one.

**Stagger.** `stagger: 0.1` or an object: `each` or `amount` (total spread), `from` (`"start" | "center" | "edges" | "random" | "end"` or an index; with a grid, `[0.5, 0.5]`), `grid: [rows, cols]`, `axis`, `ease` (redistributes the start times) ([Staggers](https://gsap.com/resources/getting-started/Staggers/)). A function form returns each target's total delay. `from: "random"` needs a seeded source in canvas-loop.

**Eases.** Core: `none`, `power1..4`, `back`, `bounce`, `circ`, `elastic`, `expo`, `sine`, `steps`, each with `.in/.out/.inOut`. The Ease Pack adds `rough` (noisy, with `template`, `strength`, `points`, `taper`, `randomize`, `clamp`), `slow` (`slow(linearRatio=0.7, power=0.7, yoyoMode)`: a linear middle with eased ends) and `expoScale(start, end)` (compensates exponential scale so zooms look even) ([Eases](https://gsap.com/docs/v3/Eases/), [SlowMo](https://gsap.com/docs/v3/Eases/SlowMo)). `CustomEase.create(id, data)` takes an SVG path of M/C/S/L/Z in 0..1 or `"x1,y1,x2,y2"` cubic-bezier numbers, and precomputes points ([CustomEase](https://gsap.com/docs/v3/Eases/CustomEase/)). The registry is global and string-keyed, and reusing a built-in name overwrites it. canvas-loop wants values instead: `const hop = customEase(...)`.

**Keyframes.** `keyframes: [{x:100, duration:1}, {y:100, duration:0.5}]` sequences back to back; a negative `delay` overlaps; `to()` only ([Tween](https://gsap.com/docs/v3/GSAP/Tween/)).

**MotionPathPlugin.** Config `path` (SVG path, path string, or points), `align`, `alignOrigin: [0.5, 0.5]`, `autoRotate` (true or a degree offset), `start`/`end` as progress (may exceed 0..1), `curviness` for point arrays, `type: "cubic"` ([MotionPathPlugin](https://gsap.com/docs/v3/Plugins/MotionPathPlugin/)). `align` resolves once at start. The canvas-loop analogue is `pathAt(path, u) -> { point, angle }`, which `track-tea.ts` approximates by differencing `at(track, frame ± 4)`.

**Utils.** `mapRange(inMin, inMax, outMin, outMax, v)`, `normalize(min, max, v)`, `clamp(min, max, v)`, `interpolate(a, b, p)` (numbers, colours, strings), `snap(inc | array, v)`, `wrap(min, max, v)`, `distribute(...)` (spreads a value across an array, linear or grid, with ease), `pipe(...fns)`. Omit the last argument and each returns a reusable function ([Utility methods](https://gsap.com/docs/v3/GSAP/UtilityMethods/)). The docs give examples, not formal signatures.

**quickTo.** `gsap.quickTo(target, "x", { duration: 0.4, ease: "power3" })` returns a setter. Each call restarts a short tween from the value currently held toward the new target ([quickTo](https://gsap.com/docs/v3/GSAP/gsap.quickTo()/)). It carries no velocity, so the redirect has a visible kink. This is state: the current value lives in the tween.

**Frame-rate independence.** One shared ticker in seconds. `lagSmoothing(500, 33)` counts a gap over 500 ms as 33 ms. `ticker.deltaRatio(60)` scales per-frame increments ([Ticker](https://gsap.com/docs/v3/GSAP/gsap.ticker/)). Tweens read elapsed time, so they are variable-dt but position-exact.

**Defaults that look good.** `power1.out` is a soft decel, safe for any move. Half a second suits UI-scale moves. `elastic`, `bounce` and `rough` are opt-in.

## anime.js v4

Time unit: milliseconds by default; `engine.timeUnit = 's'` switches the engine to seconds and rescales defaults (engine.js, `timeUnit` setter). Default duration 1000 ms; default ease `out(2)` (`core/globals.js`, `defaults`).

**Timeline.** `createTimeline({ defaults })`, then `tl.add(target, params, position)`, `tl.label(name, position)`, `tl.call(fn, position)`, `tl.sync(other, position)` ([Timeline](https://animejs.com/documentation/timeline/), [Time position](https://animejs.com/documentation/timeline/time-position)). Position forms: number, `'+=100'`, `'-=100'`, `'*=.5'` (fraction of total duration), `'<'` (end of previous), `'<<'` (start of previous), `'<<+=250'`, a label, `stagger(10)`. Note the reversed meaning versus GSAP: here `<` is the previous *end* and `<<` the previous *start*. That inversion is a good argument for typed handles (`end(a)`, `start(a)`).

**Stagger.** `stagger(value, { start, from, reversed, ease, grid, axis, modifier, use, total, jitter })`. A number staggers time; an array `[a, b]` is a range that spreads a value ([Stagger](https://animejs.com/documentation/utilities/stagger/); `utils/stagger.js` confirms `from` takes an index, `'first'`, `'center'`, `'last'`, `'random'` or `[x, y]` fractions). It can also stagger timeline positions.

**Springs.** `spring({ bounce, duration })` is the perceived model from Apple SwiftUI: `bounce` -1..1 (default 0.5), `duration` the perceived time (default 628 ms). `spring({ mass, stiffness, damping, velocity })` is the physical model (defaults 1, 100, 10, 0). `animate()` then overrides its own `duration` with the spring's settling time ([Spring](https://animejs.com/documentation/easings/spring/)). Source: `stiffness = (2π / perceivedDuration)²`, `damping = (1 - bounce)·4π / perceivedDuration` for bounce >= 0 (`easings/spring/index.js` lines 101-116). The spring is an easing: it maps progress to value by sampling its closed form at `t * settlingDuration`, so it is a pure function of progress.

**Other eases.** `eases.inOut(3)`, string `'out(3)'`, `cubicBezier(x1, y1, x2, y2)`, `steps(n)`, `linear(...)`, `irregular(...)` ([Easings](https://animejs.com/documentation/easings/)). The built-in list and `irregular` parameters are on pages I did not read.

**createAnimatable.** `createAnimatable(targets, { x: 500, y: 500, ease: 'out(3)' })` returns an object with one function per property; `a.x(value, duration, ease)` animates, `a.x()` reads ([Animatable](https://animejs.com/documentation/animatable/)). It is the quickTo equivalent, with retargeting state.

## Motion (motion.dev)

Time unit: seconds for durations, delays and `visualDuration`; the spring `duration` option is the exception, in milliseconds when used with the raw `spring()` generator ([Spring](https://motion.dev/docs/spring)).

**Sequences.** `animate([[el, {x: 100}, { at: 0.5 }], [el2, {y: 20}, { at: "<" }]])`. `at` is a number, a label, a label offset, or relative to the previous segment. From `calcNextTime` in the shipped bundle: a number is absolute; `"+0.5"`/`"-0.2"` offset the *current end*; `"<"` is the previous start; `"<0.2"` offsets it; any other string is a label ([animate](https://motion.dev/docs/animate)). Default segment duration 0.3 s. Numeric `at` inside a nested sequence is relative to that sequence's start.

**Stagger.** `stagger(0.1, { startDelay, from: "first" | "center" | "last" | "edges" | "random" | index, ease, grid: [cols, rows] })` ([stagger](https://motion.dev/docs/stagger)). It returns `(i, total) => delay`, a pure function of index.

**Springs.** Two ways to describe one:
- Time-defined: `bounce` (-1..1) plus `visualDuration` (seconds to visually arrive; the bounce happens mostly after it) or `duration` (exactly that long, starts from rest, ignores velocity).
- Physics-defined: `stiffness`, `damping`, `mass`, `velocity`. Setting any one overrides the time options ([Spring](https://motion.dev/docs/spring)).

Source (`animation/generators/spring.mjs`, motion-dom 14.14.0): defaults are `bounce` 0.3 and `visualDuration` 0.3 s, physics defaults 100/10/1, and `bounce` maps to damping ratio as in SwiftUI (`1 - bounce` for positive, `1 / (1 + bounce)` for negative). The docs page says 0.25 and differs from the source; I trust the source. A `visualDuration` spring solves stiffness as `(2π / (visualDuration · 1.2))²`. A `duration` spring solves for a frequency that leaves a 0.001 residual at that time using 12 Newton steps. The result is closed form (underdamped, critical and overdamped branches), exact at any `t`, with a `retarget(keyframes, velocity)` that re-derives the coefficients from current position and velocity.

**Inertia.** `inertia({ velocity, power = 0.8, timeConstant = 325, min, max, bounceStiffness = 500, bounceDamping = 10, modifyTarget, restDelta = 0.5 })`. The curve is `target - amplitude·e^(-t/τ)` with `amplitude = power · velocity`; past `min`/`max` it hands off to a spring (`generators/inertia.mjs`). Closed form given `(x0, v0)`.

**Keyframes and mix.** `{ x: [0, 100, 0] }` with `times: [0, 0.3, 1]` and per-segment `ease` arrays; default duration 0.8 s when there are more than two keyframes. `mix(a, b)(p)` blends numbers, colours (in linear RGB), strings, arrays and objects ([mix](https://motion.dev/docs/mix)). Ease names: `linear`, `easeIn/Out/InOut`, `circ*`, `back*`, `anticipate`, bezier arrays.

**Defaults with no tuning.** From `animation/utils/default-transitions.mjs`: a transform value such as `x` or `scale` gets a spring (`stiffness 500, damping 25` for most; critically damped for `scale`), anything else gets a 0.3 s `cubic-bezier(0.25, 0.1, 0.35, 1)`, and multi-keyframe values 0.8 s. Choosing a spring for position and a bezier for opacity is a good default split.

**Frame handling.** The frame loop clamps each delta to 40 ms (`frameloop/batcher.mjs`, `maxElapsed = 40`). Springs are sampled analytically at elapsed time, so they do not depend on step size.

## Popmotion and react-spring

**Popmotion 11.0.5.** `spring({from, to, velocity, stiffness 100, damping 10, mass 1, duration, bounce})`, `decay({from, velocity, power 0.8, timeConstant 350, restDelta 0.5, modifyTarget})`, `inertia`. Both generators are closed form: `next(t)` returns the value at elapsed ms (`lib/animations/generators/spring.js`, `decay.js`). Frame-rate independence is a consequence: the driver sums deltas and asks the generator for position at the total. Motion's generators descend from these.

**react-spring 10.1.2.** Physical only: `tension` 170, `friction` 26, `mass` 1, `precision` 0.01, `clamp`, `bounce`; presets `default` (170/26), `gentle` (120/14), `wobbly` (180/12), `stiff` (210/20), `slow` (280/60), `molasses` (280/120) ([config](https://www.react-spring.dev/docs/advanced/config)). Also `duration` with `easing`, and `decay`. Unlike Popmotion, the spring loop is a semi-implicit Euler integrator with a fixed 1 ms substep, `numSteps = ceil(dt / 1)` per frame (`react-spring_core.modern.mjs` lines 725-740). It is frame-rate independent by sub-stepping, and not bit-identical to the analytic curve. Stateful: it keeps `lastPosition` and `lastVelocity` per value. Its `decay` branch is closed form.

## Theatre.js

Time unit: seconds. `sheet.sequence.position` is the playhead in seconds, and `play({ rate, range: [start, end], iterationCount, direction })` drives it ([Sequences](https://www.theatrejs.com/docs/latest/manual/sequences), [core API](https://www.theatrejs.com/docs/latest/api/core)). A sequence is a pure map from `position` to prop values, so scrubbing and rendering offline work by setting `position`. Keyframes live on typed props (number, rgba, boolean, string, compound `position: { x, y }`); a compound prop animates per component. Value types are declared up front with `types.number(0, { range })`, which is the same idea as the typed timeline values proposed below. Keyframes are authored in the Studio UI, not code, and carry bezier handles (I know this from use; the docs I fetched do not describe them). Idea worth taking: the playhead is data, so a sequence is exactly "a function of t".

## Comparison

| Library | Composition model | Ease set | Spring model | Time unit | Determinism |
|---|---|---|---|---|---|
| GSAP | Timeline with string position (`<`, `>`, `+=`, labels); `stagger` object | Named power/back/bounce/elastic/expo/circ/sine, `steps`, `rough`, `slow`, `expoScale`, `CustomEase` | None in core (`elastic` ease only) | Seconds | Tweens are functions of time; `quickTo`, `ticker` are stateful |
| anime.js v4 | Timeline with string position (`<`, `<<`, `+=`, `*=`, labels, stagger) | `out(n)` family, `cubicBezier`, `steps`, `linear`, `irregular`, `spring` | Perceived (`bounce`, `duration`) and physical, as an ease | ms (switchable to s) | Easing springs are closed form; `createAnimatable` is stateful |
| Motion | Sequence arrays with `at` (number, `+/-` relative, `<`, label) | Names, bezier arrays, functions; default bezier | Time-defined (`bounce`, `visualDuration`, `duration`) or physical; closed form | Seconds (spring `duration` in ms) | Closed form; retargeting needs `(x, v)` |
| Popmotion | Driver plus generators; no timeline | Bezier, named | Physical or `duration/bounce`; closed form | ms | Closed form; `decay` closed form |
| react-spring | Hooks and chains; no timeline | `easings` for duration mode | Physical (`tension`, `friction`), 1 ms Euler | ms | Stateful Euler |
| Theatre.js | Sheet sequence with keyframes in a Studio | Bezier handles per keyframe (unverified) | None | Seconds | Pure in position |

## Proposed canvas-loop helper set

Everything takes seconds. A sketch converts with `const t = model.frame / 60`. A `FPS = 60` constant and `seconds(frame)` should live beside `ease`. All of these are pure unless marked.

```ts
/** Frames to seconds at the fixed 60 Hz step. */
export const FPS = 60;
export function seconds(frame: number): number;

/** An ease is a value, not a name: u in 0..1 (clamped) -> eased progress. */
export type Ease = (u: number) => number;
export const eases: { linear: Ease; in: Ease; out: Ease; inOut: Ease; outBack: Ease; /* the six today, plus power/sine/expo/circ/back/bounce/elastic */ };
export function power(n: number, dir?: "in" | "out" | "inOut"): Ease;
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): Ease;
export function steps(n: number, jump?: "start" | "end"): Ease;
export function slowMo(linearRatio?: number, power?: number): Ease;      // GSAP slow
export function expoScale(from: number, to: number): Ease;                // GSAP expoScale
export function rough(opts: { seed: number; points?: number; strength?: number }): Ease; // seeded, not Math.random

/** Spring as a unit-step ease, from rest: 0 -> 1. Pure. */
export function spring(opts: { bounce?: number; visualDuration?: number }): Ease & { settle: number };
export function springPhysics(opts: { stiffness: number; damping: number; mass?: number }): Ease & { settle: number };

/** Range utilities (GSAP utils). */
export function mapRange(inMin: number, inMax: number, outMin: number, outMax: number, v: number): number;
export function normalize(min: number, max: number, v: number): number;
export function wrap(min: number, max: number, v: number): number;
export function snap(step: number, v: number): number;
export function mix<V extends number | readonly number[]>(a: V, b: V, p: number): V;

/** Stagger: index -> start offset in seconds. */
export function stagger(opts: { each: number; from?: "first" | "center" | "last" | "edges" | number; grid?: readonly [cols: number, rows: number]; ease?: Ease }): (i: number, total: number) => number;
```

**Typed timeline.** A timeline is built once (in module scope or `init`), then evaluated as a pure function of time. Positions are values of type `Span`, never strings.

```ts
export interface Span { readonly start: number; readonly end: number }
export type At = number | { after: Span; gap?: number } | { with: Span; offset?: number } | { before: Span; overlap?: number };
export interface Track<V> { at(t: number): V }

export function timeline(): {
  /** Place a tween; returns its span so later calls can refer to it. */
  tween<V extends number | readonly number[]>(opts: { from: V; to: V; duration: number; ease?: Ease; at?: At }): { span: Span; track: Track<V> };
  /** Place keyframes [[time, value, ease?]], times relative to `at`. */
  keys<V extends number | readonly number[]>(keys: readonly Keyframe<V>[], at?: At): { span: Span; track: Track<V> };
  readonly duration: number;
};
```

Usage: `const rise = tl.tween({ from: 0, to: 80, duration: 0.6, ease: eases.out }); const wobble = tl.tween({ ..., at: { with: rise.span, offset: 0.1 } });` then `draw` calls `rise.track.at(t)`. `Span` objects are the "typed variables with scope": they exist only where the builder returned them, so a typo is a compile error, and an `at` that refers to a span in another timeline can be rejected at build time. The default `at` is "after the previous tween's end", which removes most positioning.

**Retargetable motion (needs model state).**

```ts
export interface SpringState { readonly x: number; readonly v: number; readonly target: number }
export function springStep(s: SpringState, cfg: { bounce?: number; visualDuration?: number }, dt?: number): SpringState; // dt defaults to 1/60
export function decayStep(s: { x: number; v: number }, cfg?: { timeConstant?: number }, dt?: number): { x: number; v: number };
```

The step advances the closed-form solution by `dt` from `(x - target, v)`. It is exact for any `dt`, so there is no integration drift. `update` calls it on `tick`; the result is stored in the model. This covers `quickTo`, `createAnimatable` and Motion `retarget` without hidden state.

Also useful, pure: `pathAt(path, u) -> { point: Vec2; angle: number }` (MotionPath), and `loop(t, period)` as a named `wrap`.

## Which helpers are pure and which need model state

| Pure functions of `t` (evaluate in `draw`) | Need state in the model (advance in `update`) |
|---|---|
| Ease curves, `cubicBezier`, `steps`, `slowMo`, `expoScale`, seeded `rough` | Retargeted springs that carry velocity (`springStep`) |
| Timeline and keyframe tracks, stagger offsets | `quickTo` / `createAnimatable` style followers |
| Springs from rest (closed form), decay from `(x0, v0, t0)` | Spring or decay interrupted by an event: store `(x0, v0, t0)` at the event, then evaluate purely |
| `mapRange`, `wrap`, `snap`, `mix`, `pathAt` | Drag-and-throw with bounds if bounds can change |
| `stagger` with `from: "random"` only if the permutation is seeded in `init` | Any Euler-integrated spring (react-spring style) |

The "interrupted spring" row is the useful trick: an event stores a start time, position and velocity in the model, and `draw` evaluates the closed form at `t - t0`. State stays three numbers, with no per-tick integration. Fixed 60 Hz also removes the reason variable-dt libraries clamp their deltas (GSAP 33 ms after 500 ms, Motion 40 ms).

## Dispositions

| Idea | Disposition | Reason (canvas-loop specific) |
|---|---|---|
| Seconds as the author unit | Adopt | `track-tea.ts` and `house-tea.ts` count frames and note "40 s at 60 fps" by hand; `FPS` and `seconds()` make it explicit. `ease.ts` already leaves the time unit open. |
| String position parameter (`<`, `+=`, labels) | Reject | The boxholder wants typed variables with scope; GSAP and anime use opposite meanings for `<`, which proves the confusion. Replace with `Span` handles and `At`. |
| Timeline with default "after previous" | Adapt | As a builder returning pure `Track`s, not a playable object. No `play`/`pause`/`seek` state. |
| Stagger (`each`/`amount`, `from`, `grid`, `ease`) | Adopt | Replaces the `(age + i * 20) % 60` arithmetic in `house-tea.ts`. Return seconds. Seeded `random` only. |
| Ease name strings | Adapt | Keep `EaseName` for the existing API; add `Ease` function values so `cubicBezier`, `steps`, `slowMo` compose. |
| `cubicBezier`, `steps` | Adopt | Small, pure, and `step` exists in a one-off form today. |
| `CustomEase` registry | Reject | A global, string-keyed registry. `const hop = cubicBezier(...)` is enough; SVG-path import is later. |
| `rough` | Later | Needs a seed argument; no sketch asks for it yet. |
| `slow`, `expoScale` | Later | Add on first use: `expoScale` when a sketch zooms. |
| Spring by feel (`bounce`, `visualDuration`) | Adopt | Authors tune two numbers with obvious meaning; closed form is pure. Use Motion's SwiftUI mapping. |
| Spring by `duration` that ends exactly (Motion solver) | Later | Needed only for tweens that must end on a beat; `visualDuration` plus `settle` covers most. |
| Physical spring (`stiffness`, `damping`, `mass`) | Adapt | Keep as the escape hatch, closed form only. |
| Euler integration (react-spring) | Reject | Not exact, and a fixed 60 Hz step does not need it. |
| `springStep` / `decayStep` with state in the model | Adopt | Matches `update`-owns-state; covers `quickTo`. File as an issue when planned. |
| `inertia` with bounds | Later | Add when a drag-and-throw sketch exists. |
| `mapRange`, `wrap`, `snap`, `normalize`, `mix` | Adopt | One-liners authors rewrite (`track-tea.ts` wrap: `((frame % PERIOD) + PERIOD) % PERIOD`). |
| `distribute`, `pipe` | Reject | `stagger` and ordinary function composition cover them. |
| MotionPath `pathAt` | Adapt | Return point and angle; replaces `pose()`'s +/-4 frame differencing in `track-tea.ts`. Needs arc-length parametrisation. |
| Keyframes with `times` (Motion) | Reject | `tween` already takes `[time, value, ease?]`, which is the same. |
| Theatre-style declared value types | Adapt | Via `Track<V>` typing; no Studio. |
| Frame-delta clamps, lag smoothing | Reject | Irrelevant under a fixed step. |
| Default split: spring for position, 0.3 s bezier for fades (Motion) | Adopt | Set as documented defaults when `tween` is called without an ease; today `tween` defaults to `linear`. Consider `out` as the default. |

None of these ship acknowledgements yet; if an adopt or adapt lands, add the library to the root `ACKNOWLEDGEMENTS.md` in the landing commit, per `research/AGENTS.md`.

## Unverified items

- GSAP `distribute` signature and `slow`/`expoScale` internals: the docs fetched give examples, not formal signatures. GSAP source was not read.
- GSAP `ticker.lagSmoothing` defaults (500, 33) are from the docs; the effect on `deltaTime` is not stated.
- GSAP `keyframes` percent-object form and per-keyframe `ease`: not on the page I read.
- Motion docs state `bounce` default 0.25 and physical `stiffness` default 1; the shipped source (motion-dom 14.14.0) uses 0.3 and 100. I used the source.
- Motion `at` semantics: read from the bundled `calcNextTime`; the docs describe them loosely. Label offset handling was not read.
- anime.js: built-in ease list, `irregular` parameters, `createAnimatable` settings (`unit`, `modifier`) were not read. `defaults.duration` read as `K = 1000` and ease `out(2)` from `globals.js`.
- react-spring: dt cap (if any) before sub-stepping was not found. The perceived `bounce`/`duration` mapping is not documented on the config page.
- Theatre.js: bezier handles per keyframe and the default interpolation come from memory, not from the docs or source.
- Motion `inertia` docs page returned 404; I used source defaults (`power 0.8`, `timeConstant 325`). Popmotion's own `decay` default is 350.
- Closed-form claim for retargeted springs rests on Motion's `retarget` source; I did not run any of these helpers.
