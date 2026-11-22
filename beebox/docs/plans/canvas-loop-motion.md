---
title: "canvas-loop motion helpers: seconds, spans, waves, walks, springs, easing"
status: draft
workstream: canvas-brushes
issues: []
---
# canvas-loop motion helpers

Give canvas-loop sketches a small set of pure helpers for timing and motion, in seconds, importable from `@ianbicking/canvas-loop/motion`. Today a sketch gets `ease` and `tween` through `View` and writes every schedule, loop, wave, walk and spring by hand, in frames. Two inputs shaped this plan: the external survey in `research/canvas-loop-animation/` (Remotion, Motion Canvas, GSAP, anime.js, Motion, procedural character animation) and a survey of the 77 sketches we have written (`research/canvas-loop-animation/sketch-patterns.md`), which counts what we keep rewriting.

**Issues addressed:** none. Searched `issues/` for canvas-loop together with tween, spring, easing, animation, seconds and frame rate; the hits (`exploration/2026-11-14-make-figure-driven-triggers-testable-end-to-end.md`, `exploration/2026-11-11-look-at-klad-shared-human-agent-painting.md`, two closed explorations) are unrelated.

## Design

No design section: this changes the authoring surface of a developer sandbox, not what a person meets in the box.

## Smallest fix and budget

**Smallest fix:** add `t` (seconds) to the `tick` message and a `span`/`series` pair. That removes frame counting and hand-summed schedules.

**Chosen scope:** that, plus what the sketch survey shows we rewrite most (ranks from `sketch-patterns.md`): waves with a per-item phase (rank 1, about 153 uses in 18 files), looping phases with an offset (rank 2, about 40), fades over a window (rank 3), timed walks along stops (rank 5, four separate implementations), the numeric one-liners (rank 9), and `hump` (rank 12). Also closed-form springs and the standard easing families, which the boxholder asked for ("I do think we should have better animation helpers"). All live in `canvas-loop/src/core/motion/`, exported as the `./motion` subpath.

**Estimate:** about 650 lines of source, 450 of tests, 200 of authored docs (a `TEA.md` section, a README pointer, one example sketch and its events file). 0 generated. About 1,300 changed lines; not a big change. `tick` construction sites: 3 (`src/browser/runtime/engine.ts:287`, `src/headless/tea-runtime/runner.ts:178`, `test/gpu/cache-cases.ts:125`). `EaseName` widens; the only consumers outside `ease.ts` are `tea.ts:275-279` and `scene/recorder/helpers.ts:36-42`, which pass names through, and none switches over them (`grep -rn EaseName src`).

The proof sketch, `house-tea.ts`, lives outside the repo (`~/src/workstream-exhibits/canvas-brushes/canvas-loop-pieces/busy-square/`) and is not counted.

## Stated preferences this plan trades against

- **Boxholder, 2026-11-21:** "Shouldn't we be frame rate neutral? Frame count seems bad." Author units become seconds; the runtimes keep their fixed step for determinism.
- **Boxholder, 2026-11-21:** "instead of named markers, can we use variables? I like... scope, and formality, and typing." Spans are typed values (`day.supper.start`); no string labels.
- **Boxholder, 2026-11-21**, on how sketches get the helpers: "Pure value I think, but seems like it could be put in a submodule too to make it clear?" This changes the documented contract (`TEA.md:18`: "imports **only** `@ianbicking/canvas-loop` (types only)") to also allow value imports from `@ianbicking/canvas-loop/motion`, whose exports are all pure. The import lint (`src/eslint/plugin.ts`, `teaImportRestriction`) gains that one subpath, with the approval date in its comment, as the 2026-11-11 sibling-helper allowance did.
- **Boxholder, 2026-11-21:** "You might want to look over the plurality of things we've done too and see if there's helpers for typical things that emerge." The helper list follows the sketch survey's counts.
- **TEA discipline** (`TEA.md:3`: "a pure fold"): every helper is a pure function of its arguments, and spans and walks are plain data, so they can live in a `Model` and pass its deep-freeze and double-run byte-diff.
- **Memory, "Minimize invented concepts":** three new nouns (`Span`, `Walk`, `Cycle`) and one config type; reuses `Keyframe`, `EaseName`, `tween`, `Vec2`.

## What already exists

- `src/core/ease.ts`: `EaseName` (6 names), `ease(name, u)`, `Keyframe`, `tween`, `tweenPoint`. **Reuse and extend:** `motion` re-exports them, and `EaseName` gains the families.
- `src/core/tea.ts:153`: `{ type: "tick"; frame: number }`. **Extend** with `t`.
- `src/browser/runtime/frame-clock.ts:5`: `STEP_MS = 1000 / 60`. **Reuse:** export the rate once as `TICKS_PER_SECOND` from a small shared clock module and derive `STEP_MS` from it.
- `src/headless/cli/main.ts:189`: `--fps`, default 60, today used only for sound timing (`runner.ts:149`). **Reuse:** headless `t = frame / fps`, so a `--fps 30` run plays motion at real speed, consistent with its sound. The browser stays at 60.
- `src/core/tea.ts:274-279`: `View.tween`, `View.tweenPoint`, `View.ease`. **Keep**; they call the same functions.
- `canvas-loop/package.json` `exports`: `.`, `./headless`, `./react`, `./browser`, `./bundle`, `./site-background`, `./browser/figure.css`, `./sketch-check`, `./eslint`. **Add** `./motion`.

## Prior art (external)

From `research/canvas-loop-animation/`, dated 2026-11-21.
- Remotion `Sequence` local time and `Series` chaining: adopted as `local`/`series`. Credit in `ACKNOWLEDGEMENTS.md`.
- Motion Canvas flow combinators (durations known ahead: chain sums, all takes max): adopted as span arithmetic. Credit.
- Motion's spring by feel: stiffness `(2π / (visualDuration · 1.2))²`, damping ratio `1 − bounce`, closed form (motion-dom 14.14.0 `animation/generators/spring.mjs`, via animation-libraries.md). Adopted. Credit.
- Penner easing families as used by GSAP, Motion Canvas and easings.net: adopted. Credit Robert Penner.
- Elm Playground `wave`/`zigzag`: adapted over seconds with a phase. Credit.
- Stepped springs (Remotion, Motion Canvas) and 1 ms Euler integration (react-spring): evaluated only, rejected for a pure `draw`.

## Ontology

- **Time `t`:** seconds since the run began: `frame / TICKS_PER_SECOND` in the browser, `frame / fps` headless. Not wall-clock time.
- **`Span`** (new): `{ start, dur, end }` in seconds with a type-only brand, so only the helpers make one and `end === start + dur`. Half-open: a span holds `t` when `start <= t < end`; at a shared boundary the later span owns the instant, as `tween` gives a shared keyframe time to the later key (`ease.ts:68`). Plain data; no playback state.
- **`series`** (function, not a noun): ordered `[name, part]` entries in, a record of spans out.
- **`Cycle`** (new return type): `{ i, t, u }`: which pass, seconds into it, 0..1 phase.
- **`Walk`** (new): a timed route through stops: points, the times it arrives at and leaves each stop, cumulative distances. Plain data. Replaces `track-tea.ts` `route`, `home-tea.ts` `walk()`, `house-tea.ts` `leg`/`along`, and `file-room-path-tea.ts` `buildSegs`.
- **`SpringConfig`** (new type): `{ bounce?, visualDuration?, velocity? }`.
- **`EaseName`, `Keyframe`, `tween`** (exist): `EaseName` widened.

## Tracks / scope

### Track 1: seconds on the tick
- **What:** `tick` carries `t`. Both runtimes compute it from one shared constant (browser) or `--fps` (headless).
- **Why:** sketches count frames and bake 60 fps into every number (`house-tea.ts` `PERIOD = 4800`, `SPEED = 4` px per frame).
- **Direction:** `{ type: "tick"; frame: number; t: number }`. Scripted events keep frame numbers. `TEA.md` documents the pattern: store `model.t` on each tick; an input on frame N is folded before frame N's tick (`TEA.md:97-104`), so it sees the previous tick's `t`, one step earlier. A sketch that needs an event to start exactly at frame N's time records the event and stamps it on the tick. Per-step physics constants (`vy += GRAVITY`) stay per step and are documented as such.
- **Vocabulary lock-ins:** `t` on the tick; `TICKS_PER_SECOND`.
- **Depends on:** three construction sites, found with `grep -rn 'type: "tick"'` over the repo excluding `node_modules` (the `beebox/src/frontend/.../RecentActivity.tsx` hits are an unrelated union); the browser loop folds one tick per fixed step (`engine.ts:265-268`, read); the headless runner folds the tick after the frame's events (`runner.ts:176-178`, read).
- **First chunk:** the field, the shared constant, the three sites, a headless test that `t` equals `frame / fps`, and the `Msg` union in `TEA.md`.

### Track 2: the `motion` module and its import
- **What:** `src/core/motion/` (`math.ts`, `span.ts`, `wave.ts`, `walk.ts`, `spring.ts`, `index.ts`), `src/exports/motion.ts`, the `./motion` package export, and the lint allowance.
- **Why:** pure helpers must work at module level and in scene code that gets neither `View` nor `Util`: `house-tea.ts` builds its schedule at load, and its `figures()` runs during hit-testing in `update`. The survey found that only 2 piece files use `v.tween`; the rest rewrite interpolation because they run where `View` is not available.
- **Direction:**
  ```ts
  export const TICKS_PER_SECOND = 60;
  // numbers
  export function clamp(x: number, lo?: number, hi?: number): number;          // default 0..1
  export function lerp(a: number, b: number, u: number): number;
  export function remap(x: number, from: readonly [number, number], to: readonly [number, number], ease?: EaseName): number; // clamped
  export function smoothstep(e0: number, e1: number, x: number): number;
  export function mod(x: number, n: number): number;                           // never negative
  export function hump(u: number): number;                                     // sin(πu): 0 → 1 → 0, for arcs
  // spans
  export type Span = { readonly start: number; readonly dur: number; readonly end: number } & SpanBrand;
  export function span(start: number, dur: number): Span;
  export function after(prev: Span, dur: number, gap?: number): Span;           // gap may be negative
  export function series<const E extends readonly (readonly [string, number | { readonly dur: number; readonly gap?: number }])[]>(start: number, entries: E): { readonly [P in E[number] as P[0]]: Span };
  export function within(t: number, s: Span): boolean;
  export function local(t: number, s: Span): number;                           // t - start, unclamped
  export function progress(t: number, s: Span, ease?: EaseName): number;       // clamped 0..1
  export function fade(t: number, s: Span, ease?: EaseName): number;           // 1 - progress
  export function envelope(t: number, s: Span, a: { readonly in: number; readonly out: number; readonly ease?: EaseName }): number; // up over `in` s at the start, down over `out` s before the end
  // loops and waves
  export function cycle(t: number, period: number, offset?: number): Cycle;    // offset in periods (0..1), per item
  export function wave(t: number, period: number, a?: { readonly lo?: number; readonly hi?: number; readonly phase?: number }): number; // sine, -1..1 by default, phase in periods
  export function zigzag(t: number, period: number, a?: { readonly lo?: number; readonly hi?: number; readonly phase?: number }): number;
  export function hop(t: number, period: number, a?: { readonly phase?: number }): number;    // |sin|, 0..1: hops and bobs
  export function jiggle(t: number, period: number, halfLife: number): number;              // from rest, swings, halves each half-life (added in implementation: survey rank 16, 27 decaying-shake sites; a spring cannot start a swing from rest)
  // walks
  export interface Stop { readonly at: Vec2; readonly wait?: number; readonly speed?: number } // speed (px/s) of the leg into this stop
  export function walk(stops: readonly Stop[], a: { readonly start: number; readonly speed: number }): Walk;
  export function walkAt(w: Walk, t: number): { p: Vec2; heading: number; speed: number; moving: boolean; distance: number; stop: number };
  export function arrival(w: Walk, stop: number): Span;                        // the stay at stop i
  // springs
  export function spring(t: number, cfg?: SpringConfig): number;              // 0 at t <= 0, toward 1; may overshoot
  export function springSettle(cfg?: SpringConfig): number;                    // seconds
  // re-exports
  export { ease, tween, tweenPoint, type EaseName, type Keyframe } from "../ease.js";
  ```
- **Rules settled here:**
  - Boundaries: one tolerance, `1e-9` s, used by `within`, `progress` and `cycle` alike, so a sample cannot be inside one span by `within` and outside it by `progress`. `progress` of a zero-length span is 1 from its start.
  - `series` keeps its entries' order, rejects duplicate names, and allows negative gaps (overlap).
  - `walk`: duplicate consecutive stops are skipped for heading; a walk needs at least one stop; heading is in radians (`atan2`), and at a stop it keeps the heading of the leg that arrived; `distance` is cumulative, for gait phase; before `start` the walker is at stop 0, after the end at the last stop. A per-leg speed lets a sketch slow down on stairs, as `house-tea.ts:177` does.
  - `spring`: `bounce` must be in the open interval (−1, 1) and `visualDuration > 0`, or `SketchUsageError`. Velocity is in progress units per second. Damping ratio is `1 − bounce` for `bounce ≥ 0` and `1 / (1 + bounce)` below. Underdamped, critical and overdamped closed forms. `springSettle` is a conservative bound: the earliest time after which the decay envelope keeps the position within 0.001 of 1 and the speed under 0.01 per second. Defaults `bounce` 0.25, `visualDuration` 0.4 s are our choice, judged in the example.
- **Vocabulary lock-ins:** the subpath `motion`; `Span`, `Walk`, `Cycle`, `Stop`, `SpringConfig`.
- **Depends on:** the lint regex in `teaImportRestriction` (`src/eslint/plugin.ts`, read: `^(?!@ianbicking/canvas-loop$|\./[\w.-]+-tea\.js$).+`); `Vec2` from `src/core/paint.ts`; `SketchUsageError` from `src/core/errors.ts`; placement confirmed with `pnpm --dir beebox layout-check --explain canvas-loop/src/core/motion` after the files exist.
- **First chunk:** `math.ts` and `span.ts` with tests, the export entry, the package export, the lint allowance.

### Track 3: easing families
- **What:** widen `EaseName` with `in-`, `out-` and `in-out-` × `sine`, `quad`, `cubic`, `quart`, `quint`, `expo`, `circ`, `back`, `elastic`, `bounce`, plus `smooth` (smoothstep: six files in four folders write it, and today's cubic `in-out` is a different curve). The existing six names keep their meaning.
- **Depends on:** `EASES` at `ease.ts:12-21` (read).
- **First chunk:** the table, a test that every curve is within 1e-12 of 0 at 0 and of 1 at 1, and interior samples against the reference formulas for a few names.

### Track 4: docs and an example
- **What:** a `TEA.md` section "Motion helpers"; the import contract at `TEA.md:18` and `:872`; a README pointer; `src/examples/motion-tea.ts` with an events file, registered in `src/browser/app/registry.ts`, passing `examples:check`.
- **The example's one point:** a timed scene in seconds: a `series` of beats, walkers on a `walk` with a per-item `wave` sway, and a click that starts a `spring`, recorded and stamped on the tick.
- **Depends on:** `examples:check` exercising a value import from `/motion` through the CLI type-check and bundle (it type-checks and runs each example).

### Track 5: proof on Mr Quill's day (outside the repo)
- Rebuild `house-tea.ts`'s `DAY`/`STRETCHES`/`routine()` with `series` and `walk` in seconds, keeping its per-leg stair pacing, and its errands with `after`/`walk`, keeping duplicate-poke, interruption and moving-return rules. Render the same events before and after and compare at stair entry and exit, an interrupted return, and the day's wrap. Run it through both `cli run` and `cli page` to prove an out-of-tree value import resolves in both. Not committed.

## Could this be simpler?

The simplest version is Track 1 plus `span`/`series`. It fixes frame counting and schedules, but leaves the survey's top three patterns (waves with a phase, looping phases, fades) and the four walker implementations hand-written in every new sketch. Each helper added beyond that has at least two independent hand-written copies in the survey. Out: `stagger` and `bound` (no repeated use found), curved paths, stateful followers, layout, creature helpers, and the random, geometry and colour modules.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| `series` given a duplicate name | Planned | `SketchUsageError` | Clear |
| Boundary sample counted in two spans or none (`0.1 + 0.2 > 0.3`) | Planned: shared boundaries, gaps, overlaps, zero length | One tolerance across `within`, `progress`, `cycle` | Pinned by tests |
| `spring` with `bounce` at ±1 or `visualDuration <= 0` | Planned | `SketchUsageError` | Clear |
| `springSettle` reports a time after which the spring still overshoots | Planned: sample past the bound | Envelope bound | Pinned by test |
| `walk` with no stops, zero-length legs or repeated points | Planned | Error on no stops; zero legs take no time; heading held | Clear |
| An out-of-tree sketch's `/motion` import fails to resolve in the page builder or CLI | Track 5 run | Package export | Clear (build error) |
| A helper gains hidden state later | Planned: export-list test, and a test that helpers leave inputs unfrozen-unchanged and give equal results across two module instances | Review | Clear |
| A sketch mixes frames and seconds | No | Naming and docs | Silent |
| Headless `--fps 30` vs browser 60 differ in `t` per frame | Planned: `t = frame / fps` test | By design | Clear |

## NOT in scope

- `random` (`hash`, `rng`, `noise1`), `geometry` (`wobble`, `polar`, `ring`, `dist`, hit tests) and `colour` (`oklch`, OKLab mix, `shift`) modules. The survey found byte-identical copies across folders; they get their own plan.
- Curved paths with arc-length tables, and `cut` for draw-on strokes.
- Stateful followers (`springStep`, `decayStep`) and retargeting.
- `stagger`, `bound`, `any`, `loop(n)`, and timeline values carrying closures.
- Layout helpers and the variant grid.
- Creature helpers (gait from distance, blink, breath, trails, reactions): a second plan, built on `walk`'s `distance`.
- Events files in seconds.
- Changes to `View`'s `tween`/`ease` methods.
