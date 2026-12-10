# Motion helpers
<!-- Produced from dapple/facts/motion.yaml at threshold topic; edit the base, not this file. -->

This file covers `@ianb/dapple/motion`: `series`, `progress`, `envelope`, `cycle`, `wave`, `jiggle`, `walk`, `spring`, `springStep`, `smoothstep`, `lerp`, `clamp`, `ease`, `emit`, `poseTo`.

## Import

`@ianb/dapple/motion` holds pure functions of time, importable as
values anywhere: module constants, sibling helpers, `update` and `draw`.

```ts
import { series, progress, walk, walkAt, wave, spring } from "@ianb/dapple/motion";
```

## Helpers

- **Spans.** `span(start, dur)`, `after(prev, dur, gap?)` and
  `series(start, [["wake", 2], ["breakfast", { dur: 5, gap: 0.5 }]])` make
  typed stretches of time: `day.breakfast.start`, `.dur`, `.end`. A span holds
  `t` from its start up to, not including, its end, so where two meet the later
  one owns the instant. `within(t, s)`, `local(t, s)` (seconds since it
  started), `progress(t, s, ease?)` (0..1, clamped), `fade(t, s, ease?)`, and
  `envelope(t, s, { in, out })` (up over the first `in` seconds, down over the
  last `out`: a bubble or a banner).
- **Loops and waves.** `cycle(t, period, offset?)` gives the pass `i`, seconds
  `t` into it and the phase `u`; `offset` (in periods) staggers items. `wave`
  (sine, -1..1 by default) and `zigzag` (triangle) take `{ lo, hi, phase }`;
  `hop` (|sin|, 0..1) takes `{ phase }`. Give each item its own `phase` so a
  crowd doesn't move in step. `jiggle(t, period, halfLife)` is a swing from rest that halves every
  half-life: a struck bell, a shake, a landing wobble.
- **Walks.** `walk(stops, { start, speed })` times a walk through
  `{ at, wait?, speed? }` stops (a stop's `speed` is the leg into it, for
  stairs). `walkAt(w, t)` gives `p`, `heading` (radians), `speed`, `moving`,
  `distance` and `stop`; `arrival(w, i)` is the span spent at stop `i`, so a
  story can start when someone arrives. Drive a gait from `distance`, not
  time, and feet keep pace: `hop(at.distance / stride, 1)`.
- **Springs.** `spring(t, { bounce, visualDuration, velocity })` goes from 0
  toward 1 `t` seconds after it started, overshooting when `bounce` > 0; it is
  closed form, so any `t` is exact. `springSettle(cfg)` is when it has settled,
  for starting what comes next. Defaults: `bounce` 0.25, `visualDuration` 0.4 s.
  For a target that moves (following the pointer, a card let go mid-fling),
  keep `{ x, v }` in the model and step it each tick:
  `springStep(s, { target, bounce, visualDuration }, 1 / TICKS_PER_SECOND)`.
  It keeps its velocity when the target changes, so nothing jolts.
- **Numbers.** `clamp`, `lerp`, `remap(x, from, to, ease?)`, `smoothstep`,
  `mod` (never negative) and `hump(u)` (0 → 1 → 0: the lift of a throw).
- **Easing.** `ease`, `tween` and `tweenPoint` are here too, so helper files
  without a `View` can use them. Ease names: `linear`, `in`/`out`/`in-out`
  (cubic), `step`, `smooth` (smoothstep), and `in-`, `out-` and `in-out-` of
  `sine`, `quad`, `cubic`, `quart`, `quint`, `expo`, `circ`, `back`,
  `elastic` and `bounce`.
- `springStep(s, { target, bounce?, visualDuration?, velocity? }, dt)`
  takes and returns a `SpringState`, `{ x, v }` (position, and velocity in
  units per second); keep it in the model. `dt` is in seconds: one tick is
  `1 / TICKS_PER_SECOND`, and `TICKS_PER_SECOND` is 60.
- `ease(name, u)` returns the curve `name` (an `EaseName`) at `u`, with `u`
  clamped to 0..1. It eases a progress, not a value: `lerp(a, b, ease("out", u))`.

## Animation from a click

To start an animation at a click, note the click and stamp it on the tick:
input for frame N folds before frame N's tick, so the model still holds the
previous `t`.

```ts
case "pointer": return msg.phase === "down" ? { ...model, struck: true } : model;
case "tick": return { t: msg.t, struckAt: model.struck ? msg.t : model.struckAt, struck: false };
// in draw: angle = 0.5 * jiggle(model.t - struckAt, 0.9, 0.6)
```

Example: [`motion`](../src/examples/motion-tea.ts) — a loop scheduled as a `series`, ducks on a `walk` that bob by distance, a bell that `jiggle`s when clicked.

## Particles

- `emit(config, t)` returns the particles alive at `t` as a seeded closed
  form, so the model holds no particles. `config`: `seed` (used as an
  integer), `from` (`[x, y]`, or `(born) => [x, y]` for a moving source),
  exactly one of `rate` (particles a second from `start` until `stop`) and
  `burst` (a count, all at `start`), `life` and `speed` (a number, or
  `[min, max]` picked per particle), `angle` (default `-Math.PI / 2`, up),
  `spread` (the full cone, default `2 * Math.PI`), `gravity` (`[x, y]` in px
  a second²) and `radius` (a birth disc). Each `Particle` has `id` (its birth
  index, the same in every frame), `x`, `y`, `age`, `u` (`age / life`,
  0..1), `heading` and `r` (a fixed random 0..1). The same config and `t`
  give the same particles. More than 10,000 alive is an error. Place one
  kept picture per particle: placements of one picture batch.

  ```ts
  // update stamps the click's t and point on the tick, as above: burstAt, at.
  const spark = v.picture({ key: "spark" }, () => v.circle(0, 0, 3, { fill: "#ffb703" }));
  const sparks = emit({ seed: 1, from: model.at, burst: 40, start: model.burstAt,
    life: [0.4, 0.8], speed: [80, 200], gravity: [0, 300] }, model.t);
  return sparks.map((p) => v.place(spark, p.x, p.y, { opacity: 1 - p.u }));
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
  the figure is, so one that cuts into another does not jump, and a move
  that ends where the current one is heading changes nothing: call it on
  every tick with the pose the state calls for. Every value a target
  names needs a start value. Start a model with
  `{ from: REST, move: { at: -Infinity, to: REST } }`.
  `poseTrack(base, moves, t)` plays a scripted list of moves in order of
  `at`, each one applied (its `ease` may also be a curve of your own, a
  function of 0..1); `mixPose(a, b, u)` blends by a progress instead of time (a hop, a
  slider). For a target that moves every frame (following the pointer),
  use `springStep`.

  ```ts
  case "tick": return { ...model, t: msg.t, head: poseTo(model.head, { at: msg.t, to: near ? BOWED : WATCHING, over: 0.8 }) };
  // in draw: const { neck } = poseAt(model.head, model.t);
  ```
