---
title: "canvas-loop sketch helpers: random, geometry, color, creature"
status: draft
workstream: canvas-brushes
issues:
  - ../../../issues/closed/features/2026-11-21-motion-helpers-in-box-figures.md
  - ../../../issues/closed/features/2026-11-21-box-tsc-resolves-canvas-loop-helpers.md
---
# canvas-loop sketch helpers: random, geometry, color, creature

Four more pure helper modules for canvas-loop sketches, importable as values like `@ianbicking/canvas-loop/motion` (plan `canvas-loop-motion.md`). Three gather code the sketch survey (`research/canvas-loop-animation/sketch-patterns.md`) found copied byte for byte between folders: seeded randomness, outline and point geometry, and OKLCH colour. The fourth gives characters motion that reads as alive: a gait driven by distance walked, irregular blinks, breathing, idle sway, a strike with wind-up and recoil, smoothing that follows a moving value, and trailing chains (`research/canvas-loop-animation/character-animation.md`).

**Issues addressed:** `features/2026-11-21-motion-helpers-in-box-figures.md` (box figures may use every helper subpath; boxholder, 2026-11-21: "and yes, do whatever to fix the imports"). Searched `issues/` for canvas-loop with random, hash, noise, geometry, wobble, colour, color, oklch, gait, blink, creature; no other hits.

## Design

No design section: this changes the authoring surface of a developer sandbox, not what a person meets in the box.

## Smallest fix and budget

**Smallest fix:** one `/random` module with `hash`, `rng` and `noise1`. It removes the most copied code (three identical `hash` files, three identical `rng`s, 139 call sites).

**Chosen scope:** `/random`, `/geometry` (the identical `wobble` copies, points on circles and boxes, hit tests, two-bone IK), `/color` (the byte-identical `color-tea.ts`), and `/creature` (the boxholder's "special helpers for animating people or creatures, who might not animate best as simple sin curves"). Each is a pure subpath on the same import allowance as `/motion`.

**Estimate:** about 650 lines of source, 500 of tests, 180 of docs (Track 0 adds about 100, 50 and 30). 0 generated. About 1,330 changed lines. Not a big change.

The proofs are outside the repo (`~/src/workstream-exhibits/canvas-brushes/canvas-loop-pieces/`) and not counted.

## Stated preferences this plan trades against

- **Boxholder, 2026-11-21:** "yes, do those" (the random, geometry, colour modules and the creature helpers); on helper access, "Pure value I think, but seems like it could be put in a submodule too to make it clear?" Each module is its own subpath, so an import says what it brings.
- **Boxholder, 2026-11-21:** "Colour with a u?" Identifiers use `color`, as every canvas-loop identifier does (`glow.color`, `Shadow.color`, the `color` blend modes); prose keeps "colour".
- **Boxholder, 2026-11-21:** "I do think we should have better animation helpers... perhaps special helpers for animating people or creatures, who might not animate best as simple sin curves."
- **Plan `canvas-loop-motion.md`:** seconds as the unit; typed values, no string markers; pure functions so `draw` stays a function of the model.
- **Memory, "Minimize invented concepts":** new nouns are `Oklch` (a triple the pieces already use as `Lch`) and `Gait` (a return record). `Vec2`, `Span`, `Walk` are reused.

## What already exists

- `src/core/motion/` and `src/exports/motion.ts`: the pattern each module copies (module directory, one export entry, a reviewed export list test). **Reuse** `clamp`, `lerp`, `smoothstep`, `mod`, `cycle`.
- `src/core/prng.ts:5` `SeededRandom` (mulberry32) and `View.noise` (`src/core/tea.ts:295`, value noise seeded by the run). **Keep as they are:** changing either would change existing sketches' pixels. `/random` is a separate, seedable-at-call-site source for code without `View`/`Util`.
- `src/headless/sketch-imports.ts` `SKETCH_IMPORT_PATHS` and the `motion` option in `sketch-types.ts`; `src/browser/bundle.ts` `sketchImports` plugin (filter `^@ianbicking\/canvas-loop(\/motion)?$`); `src/eslint/plugin.ts` `teaImportRestriction`; `beebox/src/core/figure-sketch-check.ts` (`motion: false`). **Extend** each to the new subpaths.
- In the pieces: `busy-square/color-tea.ts` (`ok`, `toward`, `shift`, `rng`), `busy-square/paint-tea.ts` (`hash`, `wave`, `wobble`, `box`, `oval`), and the same code in `mochi-must-not-fall/brush-tea.ts`, `thimble-quay/ink-tea.ts`, `lsystem-jungle/color-tea.ts`, `pointer-forest/color-tea.ts`. **Copy the algorithms exactly**, so a piece that switches to the module draws the same pixels.

## Prior art (external)

- mulberry32 (Tommy Ettinger), already in `prng.ts` and the pieces: adopted.
- OKLab (Björn Ottosson, 2020): mixing in OKLab, already in `color-tea.ts`: adopted. Credit in `ACKNOWLEDGEMENTS.md`.
- Critically damped smoothing as a low-pass filter (Holden, "Spring-It-On", theorangeduck.com; cited in character-animation.md): adapted as a windowed filter of a function of time. Credit.
- Twelve principles of animation (Thomas and Johnston, 1981): anticipation and follow-through in `strike`; secondary motion in `trail`: adapted. Credit.
- Walk timing from Williams, *The Animator's Survival Kit* (contact, down, passing, up), via secondary sources: adapted in `gait`'s bob. Credit.

## Ontology

- **`Oklch`** (new type, `/color`): `readonly [l, c, h]`, lightness 0..1, chroma, hue in degrees. The pieces call it `Lch`.
- **`Gait`** (new return type, `/creature`): the pose numbers of a walk at a moment: phase, amplitude, leg and arm swings, bob, lean, which feet are planted.
- **Seed** (existing idea, a number): every random-looking helper takes one, so items differ and reruns match.
- Reused: `Vec2` (`core/paint.ts`), `Span` (`/motion`), `Walk`/`walkAt` (`/motion`).

## Tracks / scope

### Track 0: box figures may import the helpers
- **What:** Bee Box figures (`box-docs/card-figure.md`) can import every helper subpath, in a dev checkout and in a packed install.
- **Why:** the boxholder chose to support it ("do whatever to fix the imports"). Today Bee Box's figure check refuses `/motion` (`beebox/src/core/figure-sketch-check.ts`, `motion: false`) because the figure bundler cannot resolve it and a packed install ships no canvas-loop source.
- **Direction:**
  - The engine build (`beebox/src/scripts/build-cli/build/bundle.ts`) bundles each helper export (`canvas-loop/src/exports/<name>.ts`) to `dist/canvas-loop/helpers/<name>.js`, a self-contained ES module (the helpers import nothing outside canvas-loop's core).
  - The declaration build (`beebox/tsconfig.declarations.canvas-loop.json`) adds each helper export to `files`, so a packed install's check resolves `<root>/src/exports/<name>` to its `.d.ts`.
  - The figure bundler (`bundleView` in `beebox/src/webapp/views/compiler/compile.ts`, both targets) gets a plugin mapping `@ianbicking/canvas-loop/<name>` to the workspace source when the workspace package resolves, else to `dist/canvas-loop/helpers/<name>.js`.
  - The figure check stops refusing helpers; the `motion` option, the empty `NO_MOTION` module and Bee Box's explanatory line are removed (no host needs a refusal now).
  - The figure schema's instructions (`beebox/src/schemas/figure.ts`), the source of the generated `box-docs/card-figure.md`, say which subpaths a figure may import as values; the box docs are regenerated. `TEA.md`'s two import-contract passages list the subpaths.
  - A box's own `tsc` over `src/` resolves them too (boxholder, 2026-11-21: "feels like if there's a hole in what @/ importing can do, then that's something to fix"): `beebox/tsconfig.base.json` maps `@ianbicking/canvas-loop` and each helper subpath to the engine's shipped declarations, beside `@/*`. The release smoke test runs the box `tsc` after adding shared code that imports the helpers.
- **Depends on:** `inlineCanvasLoop` in `bundle.ts` resolving canvas-loop names with `requireFromRoot` (read); `canvasLoopRoot()` in `figure-sketch-check.ts` choosing workspace source or `dist/canvas-loop` (read); `package.json` `files` includes `dist` (read); `box-docs/card-figure.md:99` "**`import type` ONLY** from `@ianbicking/canvas-loop`" (read).
- **First chunk:** the bundler plugin and check change for `/motion` in a dev checkout, with the figure route test compiling a figure that imports `/motion`.

### Track 1: the subpath plumbing
- **What:** one data-only module (no Node hooks), `canvas-loop/src/core/helper-modules.ts`, lists the exact helper subpaths (`HELPERS = ["motion", "random", "geometry", "color", "creature"]`) and their source files relative to the package root; it drives `SKETCH_IMPORT_PATHS`, the canvas-loop bundler filter, the lint allowance, package exports, Bee Box's figure bundler plugin and declaration build, and a per-module export-list test.
- **Vocabulary lock-ins:** subpaths `random`, `geometry`, `color`, `creature`.
- **Depends on:** `sketch-types.ts` `configSource`; `bundle.ts` filter; `plugin.ts` regex (read in the motion work).
- **First chunk:** the list and `/random` behind it, with its export test.

### Track 2: `/random`
```ts
export function hash(...args: [x: number, y?: number, salt?: number]): number;   // 0..1; the pieces' algorithm, exactly
export function rng(seed: number): () => number;                                    // mulberry32, the pieces' variant (seed 0 acts as 1); a STATEFUL generator: make it where you use it
export function noise1(x: number, salt: number): number;                            // smooth value noise, -1..1 (the pieces' `wave`, same arithmetic)
```

### Track 3: `/geometry`
```ts
export function dist(a: Vec2, b: Vec2): number;
export function angle(a: Vec2, b: Vec2): number;                                    // radians, atan2
export function lerpPoint(a: Vec2, b: Vec2, u: number): Vec2;
export function polar(center: Vec2, r: number, a: number): Vec2;
export function ring(center: Vec2, a: { r: number; n: number; start?: number; ry?: number }): Vec2[];   // n points; ry for an ellipse (the pieces' `oval`)
export function box(x: number, y: number, w: number, h: number): Vec2[];
export function wobble(pts: readonly Vec2[], a: { seed: number; amp?: number; step?: number; closed?: boolean }): Vec2[];  // the pieces' algorithm, exactly
// wobble refuses a step that is not a positive finite number (the copied loop would never end).
```

### Track 4: `/color`
```ts
export type Oklch = readonly [number, number, number];
export function oklch(c: Oklch, alpha?: number): string;   // CSS oklch(), the pieces' `ok` formatting exactly
export function mix(a: Oklch, b: Oklch, u: number): Oklch; // straight line in OKLab (the pieces' `toward`)
export function shift(c: Oklch, d: { l?: number; c?: number; h?: number }): Oklch;
```

### Track 5: `/creature`
All pure functions of their arguments; time in seconds.
```ts
export interface Gait {
  readonly phase: number;            // steps taken (distance / stepLength); a whole number at each contact
  readonly amp: number;              // 0 standing .. 1 full stride, as given
  readonly legs: readonly [number, number];   // swing -1..1 per leg, opposite phase, scaled by amp
  readonly arms: readonly [number, number];   // opposite the legs, 65% amplitude, a quarter-beat behind
  readonly bob: number;              // 0..1 body rise, lowest just after each contact, highest at passing; scaled by amp
  readonly lean: number;             // forward lean 0..1 with amp
}
export function gait(a: { distance: number; stepLength: number; amp: number }): Gait;   // pure in distance: legs move only as the body moves, so feet don't skate
export function walkGait(w: Walk, t: number, a: { stepLength: number; ease?: number }): Gait & { pose: WalkPose };  // amp ramps up over `ease` s (default 0.25) after leaving a stop and down before arriving, from the walk's own leg times
export function blink(t: number, a: { seed: number; every?: number; doubles?: number }): number;   // 0 open .. 1 shut; irregular, with occasional double blinks
export function breath(t: number, a: { seed: number; period?: number }): number;                   // 0..1, in faster than out
export function sway(t: number, a: { seed: number; rate?: number }): number;                         // -1..1, wandering, never periodic
export function strike(u: number): { lift: number; impact: number };                                // one hammer blow over u 0..1: wind-up, hold, fast down, recoil
export function trail(t: number, a: { head: (t: number) => Vec2; links: number; lag: number }): Vec2[];  // a chain where each link is where the head was `lag` seconds earlier
```
- `blink`: one blink per cell of `every` seconds (default 3.5, at least 1), starting at a seeded time in the first 70% of the cell. With probability `doubles` (default 0.15) a second blink starts 0.25 s after the first. A blink lasts 0.15 s: shut over the first 40%, open over the rest. The value is the larger of any blinks covering `t`; the cell before is checked too, since a double can spill over (at least 1 s per cell keeps it to one cell back).
- Pose changes at known moments (an errand's phases, a stay's start) use `spring(t - changedAt)` from `/motion`; a general smoothing filter of an arbitrary function of time is deferred until a caller needs it.

### Track 6: docs and proofs
- `TEA.md`: one section per module under "Helpers", beside "Motion helpers".
- Example: none new for `/random`, `/geometry`, `/color` (the docs show them); `/creature` gets `src/examples/creature-tea.ts`: walkers on a `walk` with gait, blinking faces, breathing, a follower tail, and a hammer.
- Proof 1 (outside the repo): busy-square switches `color-tea.ts` and `paint-tea.ts` to `/color`, `/random`, `/geometry`; the same events render identical pixels before and after (`cli diff`).
- Proof 2 (outside the repo): Mr Quill (`quill-tea.ts`, `house-tea.ts`) uses `walkGait` on his day and errand walks, `blink`, `breath`, `sway`, `spring` from each errand phase's start for his arms, and `strike` for the hammer. Frames before and after are compared for the weaknesses in `character-animation.md` section 4.
- Proof 3 (packed install): Bee Box's external smoke test (`beebox/src/scripts/smoke-external-box.ts`) installs the release tarball outside the workspace; it gains a figure that uses a value from every helper subpath, also through a shared box helper file, loaded through the figure route and run with the installed `bbx figure run`. The existing negative case for `@ianbicking/canvas-loop/browser` stays.

## Could this be simpler?

The simplest version is `/random` alone. It removes the most copies, but leaves `wobble` and `color-tea.ts` copied in three folders each and does nothing for character motion, which the boxholder asked for by name. The creature set is held to pure functions; step-triggered feet, verlet chains and pose layering (`addPose`, `react`) are left out until a sketch needs them.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| A module's algorithm differs from the pieces' copy, so a switched piece draws different pixels | Planned: fixed-value tests from the piece code; proof 1 `cli diff` | Exact copies | Clear in the diff |
| `wobble` with `step` 0 or not finite (the copied loop never ends) | Planned | `SketchUsageError` | Clear |
| `rng` made at module level and shared across draws, so output depends on draw order | No (lint cannot see closure state) | Docs: make it where you use it; `hash` for random access | Silent; documented |
| `blink` near a cell edge cut short, or `every` too small for a double | Planned: edges, negative time, minimum | Previous cell checked; `every >= 1` enforced | Pinned by test |
| A packed install lacks a helper's bundled file or declarations | Planned: build test that `dist/canvas-loop/helpers/<name>.js` and `.d.ts` exist after `build:cli` | Build step | Clear (resolve error names the module) |
| A box figure's helper import resolves in the check but not the bundler, or the reverse | Planned: figure route test compiles a figure importing every subpath | One list drives both | Clear |

## NOT in scope

- Changing `View.noise` or `SeededRandom` to share `/random`'s hash (would change existing pixels).
- Stateful creature helpers (`stepFeet`, verlet `stepChain`), pose layering (`addPose`, `lerpPose`, `react`), look-at chains, planted feet, and `follow` (smoothing an arbitrary function of time).
- `pick`, hit tests (`inRect`, `inCircle`, `inEllipse`) and `twoBone`: no first consumer in the proofs.
- Gradient noise (Perlin/simplex).
- Moving the remaining pieces (mochi, thimble, lsystem, pointer-forest) onto the modules; busy-square is the proof.
