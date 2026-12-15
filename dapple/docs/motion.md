[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Motion helpers
<!-- Produced from dapple/facts/motion.yaml at threshold topic; edit the base, not this file. -->

This file covers `@ianb/dapple/motion`: `series`, `progress`, `envelope`, `cycle`, `wave`, `jiggle`, `walk`, `spring`, `springStep`, `smoothstep`, `lerp`, `clamp`, `ease`, `emit`, `poseTo`.

`msg.tick` is the zero-based tick number. `msg.t` is seconds
since the run began (`tick / 60` in a browser; `tick / tickRate` headless, so a
`--tick-rate 30` run plays motion at real speed). Write durations, periods and
speeds in seconds and px per second, and store `t` in the model on each tick
while something moves (once nothing moves, return the same model).
Per-tick simulation (`vy += GRAVITY` each tick) stays per tick;
`TICKS_PER_SECOND` converts.

## Import

`@ianb/dapple/motion` holds pure functions of time, importable as
values anywhere: module constants, sibling helpers, `update` and `draw`.

Import schedule types `SeriesPart`, `Span` and `Keyframe`, wave types `Cycle`
and `WaveShape`, walk types `Stop`, `Walk` and `WalkPose`, `SpringConfig`,
`Emitter`, `PoseEase` and `PoseMove` from the same module with `import type`.

```ts
import { series, progress, walk, walkAt, wave, spring } from "@ianb/dapple/motion";
```

## Helpers

- **Spans.** `span(start, dur)`, `after(prev, dur, gap?)` and
  `series(start, [["wake", 2], ["breakfast", { dur: 5, gap: 0.5 }]])` make
  typed stretches of time: `day.breakfast.start`, `.dur`, `.end`. A span holds
  `t` from its start up to, not including, its end, so where two meet the later
  one owns the instant. `within(t, s)`, `local(t, s)` (seconds since it
  started), `progress(t, s, ease?)` (input clamped to 0..1 before easing), `fade(t, s, ease?)`, and
  `envelope(t, s, { in, out })` (up over the first `in` seconds, down over the
  last `out`: a bubble or a banner). Easing can overshoot. For example,
  `"out-back"` can give progress above 1 and a negative fade. Clamp the
  result before using it as opacity.
- **Loops and waves.** `cycle(t, period, offset?)` gives the pass `i`, seconds
  `t` into it and the phase `u`; `offset` (in periods) staggers items. `wave`
  (sine, -1..1 by default) and `zigzag` (triangle) take `{ lo, hi, phase }`;
  `hop` (|sin|, 0..1) takes `{ phase }`. All three measure `phase` in periods. Stagger it so a
  crowd doesn't move in step. `jiggle(t, period, halfLife)` is a swing from rest that halves every
  half-life: a struck bell, a shake, a landing wobble.
- **Walks.** `walk(stops, { start, speed })` times a walk through
  `{ at, wait?, speed? }` stops (a stop's `speed` is the leg into it, for
  stairs). `walkAt(w, t)` gives `p`, `heading` (degrees), `speed`, `moving`,
  `distance` and `stop`; `arrival(w, i)` is the span spent at stop `i`, so a
  story can start when someone arrives. Drive a gait from `distance`, not
  time, and feet keep pace: `hop(at.distance / stride, 1)`.
- **Springs.** `spring(t, { bounce, visualDuration, velocity })` goes from 0
  toward 1 `t` seconds after it started, overshooting when `bounce` > 0; it is
  closed form, so any `t` is exact. `springSettle(cfg)` is when it has settled,
  for starting what comes next. Defaults: `bounce` 0.25, `visualDuration` 0.4 s.
  For a target that moves (following the pointer, a card let go mid-fling),
  keep `{ x, v }` in the model and step it each tick:
  `springStep(s, { target, bounce, visualDuration }, dt)`.
  It keeps its velocity when the target changes, so nothing jolts.
- **Numbers.** `clamp`, `lerp`, `remap(x, from, to, ease?)`, `smoothstep`,
  `mod` (never negative) and `hump(u)` (0 → 1 → 0: the lift of a throw).
- **Easing.** `ease`, `tween` and `tweenPoint` are here too, so helper files
  without `DrawTools` can use them. Ease names: `linear`, `in`/`out`/`in-out`
  (cubic), `step`, `smooth` (smoothstep), and `in-`, `out-` and `in-out-` of
  `sine`, `quad`, `cubic`, `quart`, `quint`, `expo`, `circ`, `back`,
  `elastic` and `bounce`.
- `springStep(s, { target, bounce?, visualDuration? }, dt)`
  takes and returns a `SpringState`, `{ x, v }` (position, and velocity in
  units per second). It reads velocity from `s.v` and ignores a configuration
  velocity. Use the tick duration in seconds for `dt`. In a browser this is
  `1 / TICKS_PER_SECOND` (1/60). Headless it is `1 / tickRate`, so use 1/30 with
  `--tick-rate 30` or take differences of successive tick times.
- `ease(name, u)` returns the curve `name` (an `EaseName`) at `u`, with `u`
  clamped to 0..1. It eases a progress, not a value: `lerp(a, b, ease("out", u))`.

## Animation from a click

To start an animation at a click, note the click and stamp it on the tick:
input for tick N folds before tick N, so the model still holds the
previous `t`.

```ts
case "pointer": return msg.phase === "down" ? { ...model, struck: true } : model;
case "tick": return { t: msg.t, struckAt: model.struck ? msg.t : model.struckAt, struck: false };
// in draw: angle = 30 * jiggle(model.t - struckAt, 0.9, 0.6)
```

Example: [`motion`](../src/examples/motion/figure.ts) — a loop scheduled as a `series`, ducks on a `walk` that bob by distance, a bell that `jiggle`s when clicked.

## Particles

- `emit(config, t)` returns the particles alive at `t` as a seeded closed
  form, so the model holds no particles. `config`: `seed` (used as an
  integer), `from` (`[x, y]`, or `(born) => [x, y]` for a moving source),
  exactly one of `rate` (particles a second from `start` until `stop`) and
  `burst` (a count, all at `start`), `life` and `speed` (a number, or
  `[min, max]` picked per particle), `angle` (degrees, default `-90`, up),
  `spread` (the full cone in degrees, default `360`), `gravity` (`[x, y]` in px
  a second²) and `radius` (a birth disc). Each `Particle` has `id` (its birth
  index, the same in every tick), `x`, `y`, `age`, `u` (`age / life`,
  0..1), `heading` in degrees and `r` (a fixed random 0..1). The same config and `t`
  give the same particles. A `burst` must be an integer from 1 to 10,000 and
  cannot have `stop`. A rate is refused immediately if it could exceed
  10,000 live particles (rate times maximum lifetime or the shorter
  emission interval), even before any are born. Place one
  kept symbol per particle: the GPU batches uses of the same symbol.

  ```ts
  // update stamps the click's t and point on the tick, as above: burstAt, at.
  const spark = d.symbol({ key: "spark" }, () => d.circle(0, 0, 3, { fill: "#ffb703" }));
  const sparks = emit({ seed: 1, from: model.at, burst: 40, start: model.burstAt,
    life: [0.4, 0.8], speed: [80, 200], gravity: [0, 300] }, model.t);
  return sparks.map((p) => d.use(spark, p.x, p.y, { opacity: 1 - p.u }));
  ```

  After `burstAt` plus the longest life, `emit` returns `[]`: clear `burstAt`
  then, so the model stops changing and the figure goes idle.

## Poses

- **Poses.** A pose is a record of numbers (`{ lean, squash, eye }`, or a
  `poseRig` pose's `angles`). `poseTo(state, { at, to, over?, ease? })`
  starts a move toward `to` (only the values that change) at `at`, taking
  `over` (default 0, a cut), eased by `ease` (an ease name; default
  `smooth`). Keep the `PoseState` it returns in the model, which stays
  plain data; `draw` reads `poseAt(state, t)`. A move starts from wherever
  the character is, so one that cuts into another does not jump, and a move
  that ends where the current one is heading changes nothing: call it on
  every tick with the pose the state calls for. Every value a target
  names needs a start value. Start a model with
  `{ from: REST, move: { at: -Infinity, to: REST } }`.
  `poseTrack(base, moves, t)` plays a scripted list of moves in order of
  `at`, each one applied (its `ease` may also be a curve of your own, a
  function of 0..1); `mixPose(a, b, u)` blends by a progress instead of time (a hop, a
  slider). For a target that moves every tick (following the pointer),
  use `springStep`.

  ```ts
  case "tick": return { ...model, t: msg.t, head: poseTo(model.head, { at: msg.t, to: near ? BOWED : WATCHING, over: 0.8 }) };
  // in draw: const { neck } = poseAt(model.head, model.t);
  ```
