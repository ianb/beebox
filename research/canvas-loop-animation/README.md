# canvas-loop animation helpers: research corpus

Dated snapshot, 2026-11-21. Four notes on the helpers that other animation tools give their authors, and what canvas-loop should take. Written after building the Busy Town sketches (`~/src/workstream-exhibits/canvas-brushes/canvas-loop-pieces/busy-square/`), where every schedule, loop, spring and walk cycle was written by hand.

## The notes

| Note | Subject | Basis | Status |
|---|---|---|---|
| [remotion-helpers.md](remotion-helpers.md) | `Sequence`, `Series`, `Loop`, `Freeze`, `interpolate`, `spring`, `Easing`, `@remotion/paths`, noise, transition timings | Source, commit `970849fc` | Complete |
| [motion-canvas-helpers.md](motion-canvas-helpers.md) | Timing functions, `tween`, `deepLerp`, colour lerp, spring, flow combinators, curve trimming and arc length, `Random`; Revideo additions (none) | Source clones of both | Complete |
| [animation-libraries.md](animation-libraries.md) | GSAP, anime.js v4, Motion, Popmotion, react-spring, Theatre.js: composition, easing, springs, time units, defaults | Shipped source for anime.js 4.5.0, Motion 14.14.0, Popmotion, react-spring; docs for the rest | Complete |
| [character-animation.md](character-animation.md) | Procedural animation of people and creatures: gait, idle, secondary motion, chains, IK, reactions; critique of the Busy Town characters | Web sources for the spring, smoothing, blink and walk-pose claims; remaining items marked unverified | Complete |

Earlier, shallower surveys of Elm Playground and elm-canvas are summarised in the session that produced this corpus. They contributed only the periodic helpers (`wave`, `zigzag`, `spin`), which are folded into the helper set below.

## What the notes agree on

1. **Author in seconds.** canvas-loop's runtime already steps at a fixed 60 Hz, so playback does not depend on the display. Sketches still count frames (`walk at 4 px/frame`, `PERIOD = 2400`). Convert once at the engine edge: give `draw` a time in seconds, and keep the fixed step underneath for determinism. Remotion and Motion Canvas both show what frame units cost: Motion Canvas's `every` rounds to whole frames and so depends on fps.
2. **Time composes as values.** Remotion's `Sequence`/`Series` and Motion Canvas's `chain`/`all`/`any`/`delay`/`loop` all reduce to durations known ahead of time: `chain` sums, `all` takes the max, `any` the min, stagger offsets starts, and a child sees local time. That makes a timeline a plain value with a duration and an `at(t)`. It needs no generator, signal or player object.
3. **Reference times through typed variables.** Every tool that names points in time uses strings (GSAP labels, Motion Canvas `waitUntil`, Theatre markers). Reject that: a span is a value, so `day.supper.start` is checked by the compiler and scoped like any variable (boxholder decision, 2026-11-21).
4. **Springs in closed form.** Remotion and Motion Canvas step their springs frame by frame; react-spring integrates in 1 ms steps. Motion, Popmotion and anime.js solve them in closed form. canvas-loop's `draw` is a pure function of time, so the closed form wins: it seeks exactly and needs no cache. A spring that must retarget mid-flight keeps `{x, v}` in the model and steps in `update`; that case stays deterministic because `update` runs on the fixed step.
5. **Paths need arc length.** Points and headings along a path, durations from length, and draw-on strokes all need an arc-length table. Build the table once per path. Remotion rebuilds it per query; Motion Canvas measures Béziers with a DOM call, which headless runs cannot match.
6. **Characters need more than sine.** Feet skate because legs cycle with time rather than distance. Poses snap because there is no spring between them. Blinks are periodic. The character note proposes a small creature helper set and critiques `folk-tea.ts`, `quill-tea.ts` and `house-tea.ts` line by line.

## Proposed helper set

Signatures are sketches for a plan, not a design. Every duration is in seconds.

**Time and spans** (pure)
- `span(start, dur)` returns a typed `Span` with `start`, `end`, `dur`.
- `local(t, s)`, `progress(t, s)` (0..1, clamped), `within(t, s)`, `hold(t, s)`.
- `series(start, {wash: 3, walk: walkDur(path), supper: {dur: 6, offset: -0.5}})` returns a record of spans.
- Combinators over timeline values: `chain`, `all`, `any`, `delay`, `stagger`, `loop(n)`.
- `cycle(t, period)` returns `{i, t}`; plus `wave`, `zigzag` and `spin` periodic helpers.
- Interruptions stay in `update`: the model records `{timeline, startedAt}`, and `draw` evaluates it at `t - startedAt`. This is `house-tea.ts`'s errand queue with the bookkeeping done by the combinators.

**Easing and interpolation** (pure)
- The full easing families (sine, quad to quint, expo, circ, back, elastic, bounce), plus `cubicBezier` and `steps`, as function values alongside today's `EaseName` strings.
- `tween` gains end behaviour (`clamp`, `extend`, `wrap`); `wrap` removes the hand wrapping in `track-tea.ts`.
- Compound values: points, records, and colours in OKLCH to match the sketches' `ok(...)` palette.
- One-liners authors keep rewriting: `mapRange`, `wrap`, `snap`, `mix`.
- `stagger({each, from, ease})` returning offsets in seconds.

**Springs**
- Closed-form `spring(t, {bounce, visualDuration})` (Motion's parameters, which read clearly), with physical `{stiffness, damping, mass}` as the fallback, and `settleTime(cfg)` so a timeline can chain after a bounce.
- Model-state `springStep` and `decayStep` for followers whose targets move.

**Paths**
- `pathTable(path)` returns an arc-length table; `pointAt(table, s)` with tangent; `cut(table, from, to)` for draw-on; polyline corner `radius` with Motion Canvas's rule against overlapping corners.

**Creatures** (from the character note)
- `gait({distance, stride})` with phase driven by distance travelled, amplitude scaled by speed, and a settle when stopping.
- `blink(t, seed)`, an irregular seeded blink with occasional doubles.
- `breath(t)` with an asymmetric envelope, and `idle({seed})` with noise sway.
- `trail(chain)` for tails, scarves and snakes as a delay line of the head's path.
- `strike` with anticipation and recoil, which replaces `swing()` in `house-tea.ts`.
- Additive reactions (startle, hop, land) stored as `{kind, t0}` in the model.
- `twoBone` IK now; step-triggered feet and verlet chains later.

**Not covered by these notes**
- **Layout.** No surveyed tool solves layout for an immediate-mode canvas: Remotion uses CSS, and Motion Canvas uses flexbox on its node tree. Row, column, grid and edge anchors, and furniture with its own origin and use point, are canvas-loop's to design. `grid` is also the variant-sheet tool.
- **Per-frame caching of derived values.** Of the surveyed approaches, only Motion Canvas's computed signals cache, and they are mutable reactive state. A cache keyed by time, in the style of `picture({key})`, is canvas-loop's own design.

## Dispositions

| Idea | Disposition | Where it lands |
|---|---|---|
| Seconds as the author unit; fixed step kept underneath | Adopt | `canvas-loop/src/browser/runtime/engine.ts` gives sketches a frame number today |
| Typed spans, `series`, local time (`Sequence` idea) | Adopt | Replaces `house-tea.ts` `DAY`/`STRETCHES`/`routine()` and `track-tea.ts` tracks |
| Timeline combinators as pure values | Adopt | Replaces `house-tea.ts` `errands()` bookkeeping |
| String labels and time events | Reject | Boxholder decision 2026-11-21: typed variables with scope |
| Generators and signals as the runtime | Reject | Breaks pure `draw` and exact seek; seeking means replaying from the start |
| Closed-form springs; stepped springs only in `update` | Adopt | `ease.ts` `out-back` stands in for a spring today |
| Full easing set, `cubicBezier`, `steps`, `tween` end behaviour | Adopt | `canvas-loop/src/core/ease.ts` |
| Colour interpolation in OKLCH | Adapt | Sketches already pick colours in OKLCH |
| Arc-length path tables, `pointAt`, `cut`, corner radius | Adopt, after a spike | `track-tea.ts` `pose()` differences ±4 frames for heading |
| Creature helpers: gait, blink, breath, trail, strike, reactions | Adopt | `folk-tea.ts`, `quill-tea.ts`, `house-tea.ts` |
| Step-triggered feet, verlet chains | Later | Need model state; no current sketch needs them |
| Rig tools as dependencies (Spine, Rive, DragonBones) | Reject | Characters are code-drawn |
| Layout helpers and variant `grid` | Out of scope here | Needs its own design |

When an adopt or adapt ships, its landing commit credits the source library in the root `ACKNOWLEDGEMENTS.md`, per `research/AGENTS.md`.

## Next step

Write a plan for a first slice: seconds at the engine edge, typed spans with `series` and local time, the combinators, closed-form springs, and the expanded easing set. Prove it by rebuilding Mr Quill's day in `house-tea.ts` on the new helpers, with a spike on path tables alongside. Creature helpers follow as a second slice, with `person()` and `quill()` reworked and compared frame by frame against the current versions.
