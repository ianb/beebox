---
title: "canvas-loop: origin-crossing pictures batch, a fading trail, and a hit overlay for headless runs"
status: implemented
workstream: canvas-brushes
issues:
  - ../../../issues/closed/bugs/2026-11-22-canvas-loop-origin-crossing-pictures-do-not-batch.md
  - ../../../issues/closed/features/2026-11-22-canvas-loop-fading-trail.md
---
# canvas-loop: origin-crossing pictures batch, a fading trail, and a hit overlay for headless runs

Three canvas-loop changes planned and shipped as one piece of work. (1) Many
placements of a picture drawn across its own origin go out as one GPU draw,
as other pictures' placements already do, and the docs drop the workaround
rule. (2) A stroke can fade (and thin) along its length in one draw, so an
author passes the history of a moving point and gets a fading trail. (3)
`cli run --hits` draws each named hit area over the captured frames, padding
included, computed by the hit test itself.

**Implemented** (merged from `worktree-canvas-brushes`). Differences from
the text below: the tile grid centres a reach that fits one tile (a larger
one starts 16 device px before its corner), since a blur's lowered raster
reaches past `versionReach`; `arcBox` returns the whole circle past 2^30
radians; the hit walk lives in `src/scene/hit/` (`walk.ts`, `areas.ts`,
`probe.ts`, `winding.ts`), and the grid indexes a fill's edges by row and
tests every point under an ill-conditioned transform; labels are measured
with the run's text measurer and take the nearest free place; the hatch is
every fourth diagonal; a 4,200 px canvas takes three overlay images.
Reviewed twice by codex gpt-6.2-astra.

**Issues addressed:**
`issues/bugs/2026-11-22-canvas-loop-origin-crossing-pictures-do-not-batch.md`
(Track 1) and `issues/features/2026-11-22-canvas-loop-fading-trail.md`
(Track 2). Track 3 has no issue; this plan states the need. Related, not
closed: `issues/exploration/2026-11-22-canvas-loop-agent-token-overhead.md`
item 4 ("one contact sheet of the requested snapshots"), the check-rounds
idea the boxholder left for later. Searched `issues/` (excluding `closed/`)
for files naming canvas-loop and any of hit, trail, batch, tile, fade, emit,
hitPad, hit area, contact sheet: no other match bears on this work.

## Design

No design section: canvas-loop is a developer library and nothing here
changes what a person meets in the box. The audience is an agent writing a
sketch; "Agent-flow / user-flow edge cases" covers it.

## Smallest fix and budget

**Smallest fixes.** (1) Align a picture's tile grid to the corner of what it
draws instead of to its origin: a few lines in `place-pictures.ts` and
`rasters.ts`. (2) Let the `ink` brush take the `opacityByPressure` field the
stamp and smear brushes already have: one field, one shader input. (3) Run the
hit walk over every integer point of a captured frame and draw the answer.

Track 3 cannot be the naive form: calling `hitTest` once per pixel costs
0.47 ms a point on 200 named strokes and 1.66 ms a point on 3000 named
placements (measured, `scratch/batch-plan/hit-cost.ts`, 4,800 points each),
about 150 s and 500 s for one 640×480 frame. So the hit walk takes a set of
points and visits only the points near each candidate (Track 3 Direction).

**Tracks:** 1 batching, 2 fading trail, 3 hit overlay. Each is a code commit
then a facts/docs commit.

**Estimate (additions plus deletions):**

| Track | Source and tests | Authored docs and facts | Generated (`docs/*.md`) |
|---|---|---|---|
| 1 batching | 30 source, 120 tests | 20 (facts, RENDERER.md) | 10 |
| 2 fading trail | 45 source, 125 tests | 35 (facts) | 35 |
| 3 hit overlay | 370 source, 310 tests | 30 (facts, README.md) | 25 |
| Total | 1,000 | 85 | 70 |

About 1,085 changed lines without generated output: under 2,000, not a BIG
CHANGE. Track 3 drives the size: the hit walk's refactor to a point set is
about 200 of its 370 source lines.

**Spread of changed signatures:**
- `tilesOver(r)` (`src/gpu/rasters.ts:44`) gains a phase argument: one
  caller, `src/gpu/place-pictures.ts:110`. Searched `src/` and `test/` for
  `tilesOver`: that is the only hit outside its own file.
- `InkBrush` (`src/core/brush/types.ts:41`) gains `opacityByPressure`: two
  literals, `src/core/brush/presets.ts:6` and `:32`; searched `src` and `test`
  for `kind: "ink"` object literals, no others.
- `hitTest(scene, point)` keeps its signature (13 call sites in `src` and
  `test`, unchanged). A new `hitGrid` export has one caller (the overlay).
- `TeaRunOptions.hits?` is optional (85 `teaRun(` calls unchanged);
  `SceneSurfaceOptions.hits` is built at one site, `runner.ts:320`.

## Stated preferences this plan trades against

- The boxholder: "yes, plan it all in one batch of work", answering a
  proposal to plan these three together, with the check-rounds/contact-sheet
  idea left for later. The plan ships as one piece.
- The task brief for Track 3: "Prefer drawing what the hit test itself
  computes over a second approximation that can drift." Track 3 makes the
  overlay and a click run the same walk; the only overlay-specific code is
  the enumeration of points near a box, and a test proves it drops none.
- Engineering principle 8 (one way to do each thing): Track 2 extends an
  existing brush field to one more brush kind instead of adding a stroke key;
  Track 3 reuses `--outline`'s overlay mechanism (`surface.ts:228-243`).
- Principle 3 (validate at boundaries): `opacityByPressure` on a bristle
  brush stays refused at the call (`presets.ts:122-150` field table).
- Principle 10 (testability): the grid hit map is a pure function of the
  scene and size, tested without a GPU.
- Memory "minimize invented concepts; prefer primitives": no new style key, no
  new envelope preset, no new hit vocabulary.
- `beebox/code-style.md` "Files max 300 lines": `hit.ts` has 236 code lines
  today, so the point-set code goes in a sibling module (Track 3).
- `canvas-loop/facts/PRODUCE.md`: docs change only through the facts, each
  edited fact gets a fidelity pass by a fresh model, and `docs/start.md` stays
  within 15,000 characters (`test/docs/facts.test.ts:13`
  `const START_MAX = 15_000;`). It is 14,998 now (`wc -m`).

## What already exists

- **Batching rule** — `src/gpu/draws.ts:143`
  `// Consecutive draws with one fixed-function pipeline and the same textures go out as one instanced draw.`
  and `:165`
  `if (pending?.pipe === pipe && sameTextures(pending.t, only.t)) pending.count += recs.length;`.
  Reuse unchanged.
- **Tile grid** — `src/gpu/rasters.ts:5-6` "Raster space is cut into a fixed
  grid of 2048 px tiles aligned to the picture's origin"; `:44-47`
  `export function tilesOver(r: R): R[]` steps
  `for (let tx = Math.floor(r.x0 / TILE); …` from 0. Rebuild: take a phase.
- **Placement into tiles** — `src/gpu/place-pictures.ts:110-111`
  `const grid = tilesOver(vis);` then
  `grid.map((t) => ({ key: \`${raster}|${t.x0 / TILE},${t.y0 / TILE}\`, tile: t }))`;
  `:144-145` a tile lowered this frame is shared:
  `const drawing = this.#drawing.get(v)?.get(key); if (drawing !== undefined) return drawing;`.
- **A version's raster-space extent** — `src/scene/bounds.ts:157`
  `export function versionReach(...[v, lin]: [PictureVersion, Mat]): Box`,
  "Everything a version's body draws or reads under linear part `lin` (its
  translation ignored)" (`:152-153`), memoised per version and linear part
  (`:144-146`, `REACH_MEMO = 16`). Reuse as is; `gpu/turns.ts:60-63`
  `reachWindow` already uses it for turned layers.
- **Ink capsules** — `src/gpu/shader-mark.ts:9-12` "Ink capsules … are drawn
  by their own pipeline with a `max` blend: each pixel keeps the largest
  coverage of any capsule over it, whatever the order, so a mark does not
  darken where it crosses itself"; `:115-116`
  `let cov = max(0.0, min(d + 0.5, r) - max(d - 0.5, -r)); return vec4f(0.0, 0.0, 0.0, cov);`.
  `src/gpu/shader-brush.ts:304`
  `dab[o + 4u] = b.y; dab[o + 5u] = rb; dab[o + 6u] = 0.0; dab[o + 7u] = 0.0;`
  — floats 6 and 7 of a capsule instance are written as zero and read by
  nobody (`capVs`, `shader-mark.ts:84`, takes `d.x`, `d.y` only). Reuse.
- **Pressure along a mark** — `src/core/brush/types.ts:7-12` "A value over a
  mark's length, `t` from 0 (start) to 1 (end): a constant, a preset name, or
  keyframes"; keyframes ease by smoothstep (`src/core/brush/envelope.ts:55`
  `const s = f * f * (3 - 2 * f);`). Ink width already follows it
  (`shader-brush.ts:277-279` `fn inkRadius(st: u32, p: f32)`). Reuse.
- **`opacityByPressure`** — on stamp and smear brushes
  (`types.ts:57-58` "How much pressure fades the dab, 0..1."), applied in the
  `dabs` entry as `let alpha = sf(st, 14u) * (1.0 - sf(st, 15u) * (1.0 - s.p));`
  (`shader-brush.ts:249`). Ink refuses it: `presets.ts:123`
  `ink: { opacity: UNIT, grain: UNIT, blend: undefined, thinning: UNIT },`.
  Extend.
- **Plain strokes** — `src/scene/geometry/stroke.ts:1-4` "A plain stroke as a
  union of positively wound pieces … Coverage of a union is the clamped sum".
  One coverage times one paint (`src/gpu/records.ts:73-75`, a shape is one
  record with `cov` and `paint`). No per-vertex value exists. Not reused for
  the trail (Track 2 says why).
- **Hit walk** — `src/scene/hit.ts:310-314` `hitTest(scene, point)` walks the
  scene unpadded, then again with pads: "A point that hits nothing named is
  tried again with each drawing's `hitPad`, so padding only catches near
  misses". Shape test `:168-183`, the candidate box `:119-128`
  (`nearOutline`), clips `:290-294`, placements `:259-269`. Rebuild as a walk
  over a point set (Track 3).
- **Overlay over a captured frame** — `src/headless/scene/surface.ts:169-171`
  "Control stand-ins, then the outline overlay, draw above the scene." then
  `this.#renderer.render({ ...rec.scene, children: [...rec.scene.children, ...rec.standIns, ...overlay] }, this.#o.ratio)`;
  `#outlines` (`:228-243`) records labelled polygons with
  `this.#overlay.record(...)`. Reuse the mechanism.
- **Hit scene** — `surface.ts:156-158` `hitScene(): Scene | undefined { return this.#last?.scene; }`
  is the scene pointer messages are tested against (`runner.ts:288-289`).
  The overlay uses the same object.
- **Timing guard on the hit walk** — `test/scene/hit.timing.test.ts`
  "a 2,000-node scene: a hit walk that tests every node takes under 1 ms
  (median of 21)". Must keep passing.

## Prior art (external)

- PixiJS `MeshRope` bends a one-width texture strip along a polyline; a fade
  needs a gradient texture and a width ramp is impossible
  ([source](https://github.com/pixijs/pixijs/blob/dev/src/scene/mesh-simple/MeshRope.ts)).
  Evaluated only; taken from the trail issue's research section, not
  re-read. No decision depends on it beyond "PixiJS has no better form".
- The ink radius formula is perfect-freehand's (`shader-brush.ts:225-228`),
  already in the codebase. Nothing new adopted.
- Tracks 1 and 3 depend on no external premise.

## Ontology

The plan adds no nouns. It uses the code's own:

- **tile** — a 2048-device-px square of a picture's raster space, kept under a
  key (`rasters.ts:22-23`). Changes: its grid's origin.
- **grid origin** (new value, not a type) — the raster-space corner the tile
  grid is aligned to: the floored corner of `versionReach(v, rm)`. Not the
  picture's own origin.
- **pressure** — the gesture's envelope over a mark's length
  (`types.ts:7-12`). Track 2 makes it drive ink opacity too.
- **`opacityByPressure`** — existing brush field (`types.ts:58`); now valid on
  ink.
- **hit area** — what a named drawing catches (`hit.ts:7-12`).
- **pad pass** — the second walk with `hitPad` (`hit.ts:313`).
- **probe** (internal to the hit module) — the set of points a walk answers:
  one click, or every integer point of a frame. Not exported vocabulary.
- **hit map** — per integer point of a frame: the hit (`target`, `targets`)
  and whether the pad pass answered it.

## Tracks / scope

### Track 1: placements of a picture drawn across its origin batch

- **What.** A picture's tile grid is aligned to the corner of its drawn
  extent in raster space. A non-reading picture whose conservative raster
  extent (what `versionReach` counts: clips are not subtracted, effect reach
  is added), rounded outward (`ceil(x1) − floor(x0)`, and in y), is at most
  2048 device px across then lies in one tile wherever its
  origin is, so every placement composites the same tile texture and
  consecutive placements batch. A picture clipped down from a much larger
  drawing can still straddle a tile edge, as today.
- **Why this needs to change.** The grid is aligned to the picture's origin
  (`rasters.ts:5-6`), so `circle(0, 0, 3)` touches 4 tiles. Each placement
  pushes one layer item per tile, in tile order (`place-pictures.ts:112-116`),
  so consecutive items alternate between 4 textures and never meet the
  "same textures" rule (`draws.ts:165`). Measured headless at ratio 1,
  3000 placements, frame 19 of 20 (`scratch/batch-plan/dots*.ts`):

  | Picture body | Draws | Kept rasters | Encode |
  |---|---|---|---|
  | `circle(4, 4, 3)` | 2 | 1 | 3.5 ms |
  | `circle(0, 0, 3)` | 12,001 | 4 | 37 ms |
  | `circle(0, 4, 3)` (crosses x = 0 only) | 6,001 | 2 | 24 ms |
  | `circle(2048, 4, 3)` (crosses x = 2048 only) | 6,001 | 2 | 24 ms |

  The last row shows the cause is any tile edge, not the origin as such; the
  origin is the common case because the grid starts there. 12,001 is
  3000 × 4 layer draws plus the background. The docs' own `emit` example
  draws its spark at `v.circle(0, 0, 3, …)` (`facts/motion.yaml:146`), so the
  documented particle recipe hits this.
- **Direction.** In `#placeTiles` (`place-pictures.ts:87`), after `rm` and
  `raster`:
  ```ts
  const phase = readsSurroundings(v) ? ([0, 0] as const) : gridPhase(versionReach(v, rm));
  const grid = tilesOver(vis, phase);
  ```
  with, in `rasters.ts`:
  ```ts
  /** The tile grid's phase for a picture drawing over `reach` (raster space): its floored corner modulo TILE; [0, 0] when it draws nothing. */
  export function gridPhase(reach: R): readonly [number, number];
  ```
  The phase is `((Math.floor(reach.x0) % TILE) + TILE) % TILE` (and for y):
  a grid of period `TILE` depends only on its phase, and a phase in
  `[0, TILE)` keeps tile indices as small as today's whatever the picture's
  coordinates (a rect at x = −1e20 would otherwise make `tx + 1 === tx` and
  hang the loop). `tilesOver(r: R, phase: readonly [number, number]): R[]`
  steps tiles from the phase (`tx = Math.floor((r.x0 - px) / TILE)`, tile
  `x0 = px + tx * TILE`). Grid tile keys become the tile's raster-space corner,
  `` `${raster}|${t.x0},${t.y0}` ``, unique because the phase is a function
  of the version and `rm`.
  A picture that reads its surroundings keeps the origin grid. It draws as one
  layer over the grid tiles it can be seen in (`wholeLayer`,
  `rasters.ts:35-42`), and that layer must fit 8192 px a side; a shifted grid
  can need one more tile to cover the same view (a 6,400 px view takes 4
  tiles at phase 0 and 5 at phase 100, 10,240 px, which throws). Such a
  picture is one layer per placement already, so it gains nothing from the
  shift.
  Update the header of `rasters.ts` and RENDERER.md:186 ("Kept rasters are
  2048-device-pixel tiles aligned to the picture's origin") to "aligned to
  the corner of what the picture draws (a picture that reads its
  surroundings: its origin)".
  Rejected alternatives:
  - *Group tile placements so each tile batches* (draw every placement's
    tile A, then every tile B). Wrong pixels: tiles are disjoint inside one
    placement, but tile B of placement 1 and tile A of placement 2 can
    overlap on the canvas, and source-over is not commutative. Overlapping
    particles are the common case. It would also still cost 4 draws.
  - *Keep a small origin-crossing picture as one tile.* Needs a size
    threshold and a second key scheme, and fails for a picture crossing
    x = 2048. The shifted grid covers it with no threshold: it is the same
    grid, cut from a different corner.
  - *Shift every grid by half a tile.* Moves the problem to pictures drawn
    from (0, 0) and larger than 1024 device px (512 CSS px at ratio 2).
- **Vocabulary lock-ins.** None outside `gpu/`: the tile key format is
  in-memory only.
- **Depends on.**
  - Correctness does not depend on `versionReach` being exact: the tiles
    still cover all of `vis` whatever the origin (`tilesOver` enumerates every
    tile overlapping `r`, `rasters.ts:46`), and a tile's content is cut by its
    region in lowering (`lower.ts:84` passes `a.region` as `visible`/`seen`).
    An underestimate only splits a picture across two tiles, as today.
  - Tile pixels depend only on version, linear transform, ratio and tile
    (`rasters.ts:6-9`); the phase is a function of the version and `rm`, so
    kept, fresh and woken tiles still agree.
  - `readsSurroundings(v)` (`picture-reads.ts:36`) is the test that already
    picks the whole-layer path (`place-pictures.ts:111`); a shader effect
    does not count as reading (`picture-reads.ts:12`
    `const reads = (e: Effects | undefined): boolean => e?.wash !== undefined || e?.hatching !== undefined;`
    plus smudge, wet and lighting), so a shader-effect picture takes the
    shifted grid.
  - Searched `src/` and `test/` for `tilesOver`, `TILE`, `wholeLayer`: users
    are `place-pictures.ts:22,110,111` only.
  - Tests that assume the old grid: `test/gpu/shader-user.gpu.test.ts:62-78`
    (columns 2047/2048 "across the tile edge"; a shader picture, so shifted).
    It still passes after the shift but no longer straddles a tile edge;
    retargeted in the first chunk. `test/gpu/raster-cases.ts:58-71`
    `smudgeAcrossTiles` is a reading picture and keeps its edge at 2048.
  - `versionReach` cost per placement: one memo lookup keyed by
    `m.join(",")` (`bounds.ts:159-167`). Measured in the run below.
- **First implementation chunk.**
  0. `bounds.ts` `arcBox` (`:45-51`): its loop over axis directions,
     `for (let k = Math.ceil(g.start / (Math.PI / 2)); k * (Math.PI / 2) <= g.start + sweep; k++)`,
     never ends for a finite huge start (`start = 1e20`: `k` is about
     6.4e19 and `k++` leaves it unchanged). The recorder accepts any finite
     angle (`checks.ts:87`). Today an explicitly sized picture does not reach
     it on the placement path; with `versionReach` on that path it would hang.
     Reduce `start` modulo 2π before the loop (the sweep is unchanged), so
     the loop runs at most five times. Unit test: `geomBox` of
     `arc(20, 20, 5, 1e20, 1e20)` returns, and a GPU case places a sized
     picture holding that arc and a dot.
  1. `rasters.ts`: `gridPhase`, `tilesOver(r, phase)`; header comment.
  2. `place-pictures.ts`: the phase from `versionReach` for non-reading
     pictures; tile keys by corner.
  3. Tests (`test/gpu/raster-cases.ts`, registered in
     `renderer.gpu.test.ts`; `gridPhase` and `tilesOver` in a unit test
     beside them):
     - `originCrossingBatches`: 300 placements of a picture of
       `circle(0, 0, 3)` and of `circle(4, 4, 3)` placed 4 px up-left: the
       same bytes, and `renderer.stats.draws` at most 2 for each; the same
       for `circle(2048, 4, 3)`.
     - `emitSparksBatch` (the `emit` visual check, below).
     - `wideReadingKeepsGrid`: a 6,400 × 40 canvas and a picture with a
       smudge whose ink spans x = 100 to 5,100: renders without error and
       matches the same body as a group (the 4-to-5-tile case).
     - unit: `gridPhase` of a box at x0 = −1e20 is in `[0, 2048)`, and
       `tilesOver` over a 100 px box returns one tile for it; a box at
       x0 = −3 gives phase 2045 and one tile for `[-3, 3)`.
     - `shader-user.gpu.test.ts` (c): read the columns either side of the
       edge the strip now gets, `gridPhase(versionReach(...))[0] + 2048`.
  4. Measurement: rerun `scratch/batch-plan/dots00.ts`, `dots44.ts`,
     `dots04.ts` and `dots2048.ts` through
     `pnpm --dir canvas-loop run cli run <sketch> --frames 20 --timing --every 10 --out <dir>`
     (the cli takes the GPU lock through `bin/with-gpu`). Record draws, kept
     rasters, `cpu lower` and `encode` p50 for each. Done when all four show
     2 draws and encode p50 within 1 ms of `dots44`.
- **`emit` visual check.** `emit` has unit tests of its closed form
  (`test/core/motion/emit.test.ts`) and no frame check. `emitSparksBatch`
  renders the docs' spark recipe (`facts/motion.yaml:145-149`: a burst of 40,
  `circle(0, 0, 3)` sparks with `opacity: 1 - p.u`) at a fixed `t` and
  asserts: draws at most 2 (background and one batch), and at each particle's
  rounded `(x, y)` the pixel's red channel is above the background's by at
  least half of `(1 - p.u)` times the spark's. That checks particle
  positions against the closed form in pixels, and holds Track 1 on the
  recipe the docs give.
- **Docs commit.** `facts/draw-pictures.yaml` `pictures-placements-batch`
  (`:216-233`): drop "So does a picture drawn across x = 0 or y = 0 … not
  `v.circle(0, 0, 3, …)`)"; keep "A `blend` that changes between placements
  breaks the batch."; replace the evidence's 11975-draw diagnostic with the
  measurement from step 4. Produce at threshold `topic` (draw-pictures.md
  only; start.md unchanged), facts tests, fidelity pass on that fact.

### Track 2: a fading trail

- **What.** The `ink` brush accepts `opacityByPressure` (0..1, default 0),
  as stamp and smear brushes do. The capsules that draw an ink mark carry a
  fade at each end, and the mark atlas keeps, per pixel, the largest
  `coverage × (1 − fade)`. A fading trail is then one call:
  ```ts
  const [first, ...rest] = model.history; // oldest first
  first !== undefined && rest.length > 0 &&
    v.path([["move", ...first], ...rest.map(([x, y]) => ["line", x, y] as const)], {
      stroke: "#ffb040", weight: 4,
      brush: { preset: "ink", thinning: 0, opacityByPressure: 1 },
      gesture: { pressure: [[0, 0], [1, 1]] },
    })
  ```
  The guard keeps an empty or one-point history from throwing (`draw`
  returns lists with `&&`, per `canvas-loop/AGENTS.md`).
  A polyline through the samples; `v.curve(history, false, style)` with the
  same style gives a smoothed (Catmull-Rom) trail instead
  (`src/scene/recorder/view.ts:214`). `thinning` above 0 also thins the
  tail, from the same envelope.
- **Why this needs to change.** The head-to-head Fourier build drew its trail
  in opacity bands and its judge marked it down for re-evaluating 582
  positions a frame (issue). Bands step visibly: a 20-band trail of 600
  points renders with visible steps in alpha and width
  (`scratch/batch-plan/out-trail-bands/frame-0019.png`), and joins between
  bands overlap.
- **Direction.** Settled (boxholder left it to the implementer; the plan's
  lean taken): the trail is a field on the ink brush, `opacityByPressure`;
  no new style key.
  - Why ink: an ink mark is already one draw (`shader-mark.ts:9-12`, one atlas
    cell read by one mark record, `records.ts:86-88`); it already varies
    width along its length by pressure (`inkRadius`); its `max` union already
    answers what a fading line does where it crosses itself (the brighter,
    newer part wins, with no double-darkening); and a stroke along 600
    moving points costs little: measured 1 draw, brush CPU p50 0.38 ms,
    lower p50 0.33 ms (`scratch/batch-plan/trail-ink.ts`, thinning ramp only,
    frame 19 of 20).
  - Why not a plain-stroke key (`fade` on `Style`): a plain stroke is a
    coverage times one paint (`stroke.ts:1-4`); a per-vertex alpha has no
    place in the coverage atlas, and its clamped-sum union double-counts
    where segment pieces overlap on the inner side of a join. It would need a
    new coverage format, which is more renderer than the feature earns.
  - Why not a helper that emits bands: that is what authors do now.
  - Changes:
    - `types.ts` `InkBrush`: `readonly opacityByPressure?: number;` ("How
      much low pressure fades the line, 0..1; default 0"). Optional: a sketch
      may pass a whole ink brush object, `{ kind: "ink", opacity, grain, thinning }`,
      which `resolveBrush` validates and returns as given
      (`presets.ts:186` `brush = base;`); a required field would break
      that typed form and leave the packer a missing value. `KIND_FIELDS.ink` gains `opacityByPressure: UNIT`; the
      presets stay as they are.
    - `brush-pack.ts:59`: `if (b.kind === "ink") return [...head, b.thinning, b.opacityByPressure ?? 0];`
      (stroke word 13; `STROKE_WORDS = 24`, `shader-brush.ts:36`). Update the
      word list comment (`shader-brush.ts:211-220`).
    - `shader-brush.ts` `capsules`: write `fade = clamp(sf(st, 13u) * (1.0 - p), 0.0, 1.0)`
      for each end into floats 6 (`fa`) and 7 (`fb`). A fade of 0 means full
      opacity, so every existing writer of zeros (`capsules` with the default,
      `test/gpu/mark-atlas.ink.gpu.test.ts:90`
      `out.set([...k, 0, 0, ...c.slot], o);`) stays byte-identical.
    - `shader-mark.ts`: `capVs` passes `c` and `d.zw` as the fades; `capFs`
      returns `cov * (1.0 - f)` where `f` is `mix(fa, fb, t)` on the segment
      branch and the larger disc's own fade on the disc branch. The blend
      stays `max`.
  - Interactions, each decided:
    - **Dashes**: already refused for any brush (`style.ts:126` "a brushed
      stroke cannot be dashed"). No change.
    - **Joins and caps**: an ink mark is a union of capsules, round
      everywhere. `cap`, `join` and `miterLimit` do not apply to brushed
      strokes today and are ignored silently. A fading ink stroke refuses
      them: `resolveStyle` (`style.ts:131-158`) throws when the resolved
      brush is ink with `opacityByPressure > 0` and the style gives any of
      the three: "`<call>`: a fading ink stroke has round ends and corners;
      drop `cap`/`join`/`miterLimit`". Existing brushed strokes keep today's
      behaviour (refusing for every brush is outside this plan, NOT in
      scope).
    - **Other brushes**: stamp and smear keep their own
      `opacityByPressure`; bristle still refuses it (`presets.ts:149`
      field table). Marker (ink kind, multiply) accepts it.
    - **Wobble and grain**: ink's grain is 0 (`presets.ts:6`) and wobble
      defaults to 0, so a trail is crisp; nothing refused.
    - **Default pressure**: an open mark defaults to `"taper"` (thin at both
      ends). With `opacityByPressure` and no `pressure`, a trail fades at
      both ends. The fact gives the keyframes explicitly; no refusal (a
      tapered fading stroke is a valid look).
    - **Hits**: a brushed stroke hits on a band of `weight / 2` along its
      whole length (`hit.ts:145-147`), including a faded tail. Kept: the same
      rule as a tapered ink stroke today. The fact says so: name a trail only
      when a click on its faint tail should count.
    - **Pictures**: no refusal. Draw a moving trail outside pictures: inside
      one, a history not in `deps` reuses the old version (a picture is found
      again by key, size and deps, `pictures.ts:145-149`). A trail whose points move each frame is a new
      picture version each frame; the existing "Animating with pictures"
      guidance already covers that.
    - **Faint-mark warning**: it judges a mark by its largest alpha
      (`surface.ts:210-217`, `faint.ts`); a trail's head is at full opacity,
      so it does not warn. A trail with a low brush `opacity` warns as any
      faint mark does; `gesture: { faint: true }` silences it.
- **Vocabulary lock-ins.** `opacityByPressure` on ink, in the public brush
  type. Capsule instance floats 6–7 mean "fade at each end".
- **Depends on.**
  - Ink capsules are drawn with a `max` blend into the mark atlas:
    `mark-atlas.ts:97-99`
    `const most: GPUBlendComponent = { operation: "max", srcFactor: "one", dstFactor: "one" };`.
  - The brush cache key includes the brush's fields: `expand.ts:242`
    `` `${geomKey(req.geom)}|${req.weight}|${keyOf(brush)}|…` `` — a changed
    `opacityByPressure` re-expands.
  - Sample pressure reaches the `capsules` entry as `s.p`
    (`shader-brush.ts:290-299`, `inkRadius(st, s.p)` and `s1.p`).
  - Envelope keyframe values are not clamped to 0..1 (`envelope.ts:36-41`
    checks finiteness and `t` only), hence the `clamp` on the fade.
- **First implementation chunk.** The source edits above, then tests:
  - `test/scene/recorder.brushes.test.ts`: `{ preset: "ink", opacityByPressure: 1 }`
    is accepted; `{ preset: "bristle", opacityByPressure: 1 }` is refused
    naming the bristle fields; `opacityByPressure: 1.5` on ink is refused
    "must be a number in 0..1"; a fading ink stroke with `cap: "butt"` is
    refused naming `cap`, and the same style without the fade is accepted.
  - `test/gpu/mark-atlas.ink.gpu.test.ts`: (a) a straight 200 px ink stroke,
    `thinning: 0`, `opacityByPressure: 1`, pressure `[[0, 0], [1, 1]]`: atlas
    alpha on the axis at 10%, 30%, 50%, 70%, 90% of its length rises
    strictly, below 0.1 × 255 at 10% and above 0.85 × 255 at 90%; (b) a stroke
    that crosses itself: at the crossing the alpha equals the larger of the
    two passes' alphas measured off the crossing, within 2/255; (c) the same
    strokes with `opacityByPressure: 0` give the atlas bytes they gave before
    the change (record the bytes from `main` in the test as a hash before
    editing the shaders), and so does a whole ink brush object without the
    field, `{ kind: "ink", opacity: 1, grain: 0, thinning: 0 }`.
  - The golden ink test (`test/brushes/golden.ts:127` `ink-thin-outline`) and
    the brush-pass capsule comparisons keep passing unchanged.
- **Docs commit.** `facts/brush-strokes.yaml` `brushes-opacity` table
  (`:111-135`): the `opacityByPressure` row lists `stamp, ink`, meaning "how
  much low pressure fades each dab, or an ink line". New topic fact
  `brushes-fading-trail` in the same file: the call above, oldest point
  first, `thinning` for a thinning tail, round ends, one draw, the hit band,
  and "sampling the history is the sketch's job (keep it in the model,
  capped)". Evidence: the chunk's tests and a headless render. Index:
  brush-strokes' description in start.md becomes "each brush's look, colour
  variation, smudge and wet paint, a fading trail" (same length as today's
  "each brush and what it looks like, colour variation, smudge and wet
  paint"; the producer writes descriptions, PRODUCE.md step 3). Produce at
  `topic`, facts tests, fidelity pass on both facts.

### Track 3: `cli run --hits`

- **What.** `cli run --hits` draws over each captured frame every named hit
  area as a tint in a colour per target path, its edge darker, the pad
  pass's extra area hatched, and one label per target path. The transcript
  gets one line per captured frame:
  `hits: "ball" 2,124 px (+380 by hitPad); "floor" 25,600 px; map 41 ms`.
- **Why this needs to change.** An agent aims clicks by name or coordinates
  and sees only what `targets` came back. `hitPad` (Track H of
  `plan:canvas-loop-small-api-additions`) has no visual check: its evidence
  is `test/scene/hit.pad.test.ts`. The `--outline` flag draws `v.debugBox`
  boxes an author places by hand ("e.g. its hit areas",
  `facts/perf.yaml:120-123`), which can drift from `hit.ts`.
- **Direction.**
  - *Render choice.* Settled (lean taken): an overlay on the captured frame, recorded
    like `--outline`'s and rendered in the same pass
    (`surface.ts:169-171`). Rejected: a separate image beside each frame
    (an agent must line two images up by eye to see what a click lands on,
    and the transcript doubles its image count); GPU hit-region
    rasterization (a second implementation of hit areas in the renderer:
    unnamed drawings do not block, `transparent` fills hit, text hits by box,
    brushed strokes by a band, pads only on the second pass; it would drift).
  - *Fidelity by construction.* The hit walk runs over a probe: a set of
    canvas points still open. `hitTest(scene, point)` becomes the walk over a
    one-point probe; the overlay calls the same walk over a probe of every
    integer canvas point. Same nodes, order, transforms, clips, names, pads and
    predicates. The only grid-only code is "which open points lie in this
    canvas box", and it may return a superset: every candidate still passes
    the same per-point predicate a click does.
  - *Walk over a probe* (new sibling module `src/scene/hit-probe.ts`,
    imported only by `hit.ts`; `hit.ts` keeps its exports):
    ```ts
    /** Points a walk answers, in canvas coordinates. */
    interface Probe {
      /** Open points whose canvas position may lie in `box` (a superset is allowed). */
      near(box: Box): Iterable<number>;
      at(i: number): Vec2;
      /** Narrow to the points `inside` holds (a clip), memoised per point. */
      within(inside: (canvas: Vec2) => boolean): Probe;
      claim(i: number, hit: Hit): void; // first claim wins; closes the point everywhere
    }
    ```
    The one-point probe's `near` yields its point if open (no box test: the
    shape's own `nearOutline` runs per point, as today) and `within`
    evaluates at once, returning itself or an empty probe — the same work as
    today's walk. The grid probe's `near` enumerates the integer points in the
    box; `within` wraps the parent with a per-point memo.
  - *Candidate boxes in canvas space.* A box handed to `near` is built on the
    canvas: transform the leaf's local geometry bounds by the scope's
    matrix, then grow by the canvas-space reach. Growing a local box by a
    canvas pad and transforming it is wrong under a non-uniform scale (a rect
    at local x 40–44 under `scale: [0.25, 1]` spans canvas 10–11; with
    `hitPad: 2` the point x = 12.5 hits today, and a local box grown by 2
    stops at 11.5). Per leaf kind: a shape, the
    transform of `nearOutline`'s own local box (`hit.ts:119-128`, which
    already converts the pad and the stroke reach to local units along the
    shortest axis) — so the enumeration is a superset of what `nearOutline`
    passes, and `nearOutline` still runs first per candidate, before any
    geometry is prepared; text and `pixels` boxes, their transformed corners
    grown by the pad; a background, its ground: the box where its
    placement (or the root) set it, transformed by the matrix in force
    there, not by the background's own matrix. Today `place` computes
    `ground` before the walk enters the picture and `under` carries the
    boolean through inner transforms (`hit.ts:259-268`, `:240-244`); a
    background under `v.at({ translate: [200, 100] })` inside a picture
    placed at (10, 10) hits at (30, 30) (`test/scene/hit.test.ts:130-131`). The
    scope carries `ground` as that box and matrix, and the background's
    predicate tests the point against it.
  - *Integer bounds.* `near` enumerates integer points from
    `floor(box.x0) − 1` to `ceil(box.x1) + 1` (and in y), so a box edge that
    lands at 1.0000000000000002 after a transform still yields point 1; the
    per-point predicate rejects the extras.
  - *Shapes as parts.* `shapeHit` (`hit.ts:168-183`) is today
    `fill(p) || rings.some(ring(p))` (or the brushed band), and returns on a
    fill hit before it flattens the stroke. It becomes parts in that order,
    each built on first need and then kept for the rest of the leaf visit:
    the fill, then the stroke parts (one per ring, plain; or the band,
    brushed). A click that hits the fill never builds the stroke parts, as
    today. Each part has a canvas box (its transformed bounds grown by
    the pad, and for the band by `weight / 2 · √|det|` plus the pad, as
    `brushedHit` measures, `hit.ts:145-153`) and today's predicate. The
    one-point walk tests `parts.some(...)` in order: today's expression. The
    grid walk enumerates each part's box. Cost model: with one box per
    leaf, a named stroke of n segments costs its bounding-box area times n
    rings per point; with a box per ring, it costs the sum of the rings'
    box areas. A 600-segment trail across a 300 px box is about 90,000 × 600
    ring tests one way and a few thousand the other. A single long diagonal
    segment costs its box area either way; the
    grid timing check includes one, so the cost is measured, not assumed.
  - *Passes.* Unchanged semantics: walk all points unpadded; walk the points
    still open with pads; each answer records which pass gave it.
  - *Exports from `hit.ts`.*
    ```ts
    export function hitTest(scene: Scene, point: Vec2): Hit; // unchanged
    /** The hit at every integer point (x, y), 0 ≤ x < ceil(width), 0 ≤ y < ceil(height), row-major, and whether the pad pass gave it. */
    export function hitGrid(scene: Scene, size: { width: number; height: number }): { hits: readonly (Hit | undefined)[]; padded: Uint8Array };
    ```
  - *Overlay* (new `src/headless/scene/hit-overlay.ts`, beside
    `outlines.ts`, imported by `surface.ts`; `layout-check --explain` shows
    `outlines.ts` as such a helper today): from the grid, group pixels by
    `targets` path; colour by a hash of the path into a fixed 12-colour
    palette; write RGBA pixels, one per grid point: tint alpha 0.30 where the
    first pass answered, 0.30 on every fourth diagonal of pad-pass points (a
    hatch), alpha 0.85 on a point any of whose four neighbours has another
    path or none (the edge, on all four sides). Emit them as `v.pixels`
    chunks of at most 2048 × 2048 (`v.pixels` takes 1..4096 a side,
    `pictures.ts:260`, and a canvas may be wider),
    each `v.pixels({ key, width, height, deps: [frame] }, fill)` with `key` "hits" plus the chunk's corner
    placed at its corner. Then one label per distinct path, every path
    labelled (`"button" in "panel"` form, as `aim.ts:78` writes paths), at
    the top-left point of the path's largest 4-connected region, with
    `--outline`'s see-through label box clamped inside the frame (a region
    at y = 0 would put `--outline`'s box above it, `surface.ts:237`). Labels
    are laid out largest region first; one whose box overlaps an earlier
    label moves down by a label height, then right, until it fits inside the
    frame; one that cannot fit is not drawn (it would cover another label),
    and the transcript line marks its path `(label hidden)` (settled, lean
    taken: Open design question 3). A path with many disjoint regions (3000
    placements of one named dot) gets one label; the transcript line gives
    each path's area.
  - *Resolution.* One sample per integer canvas point, the points scripted
    aim clicks (`aim.ts:61` rounds the centre) and integer event
    coordinates name. Overlay pixel (x, y) shows what a click at (x, y)
    hits. A click at fractional coordinates (a `mousepath` step,
    `tea-events.ts:223-231`, rounds to 0.01) can differ from its pixel's
    sample near an edge, and a hit area smaller than a pixel that holds no
    integer point does not show; the fact says so. At `--ratio 2` the chunks
    are placed at canvas scale and filtered as any scaled `pixels` image.
  - *Plumbing.* `main.ts:115-135` option `hits: { type: "boolean" }`;
    `common.hits` (`main.ts:190`); `TeaRunOptions.hits?: boolean`
    (`runner.ts:54` area); `SceneSurfaceOptions.hits: boolean`
    (`runner.ts:320`); `capture` (`surface.ts:166`) builds the overlay from
    `rec.scene` after `--outline`'s and draws it above. The usage string
    (`main.ts:176`) and `README.md:44-47` gain `[--hits]`.
  - *What the overlay shows for frame N* is what a click in frame N+1's
    events hits: frame N+1's events are tested against frame N's scene
    (`facts/input-hits.yaml` `names-hits-weight`: "the first event of frame N
    hits frame N−1's drawing"). The fact says so.
- **Vocabulary lock-ins.** The flag `--hits`; the transcript line's form
  `hits: "<path>" <n> px (+<m> by hitPad)`.
- **Depends on.**
  - The walk order and the two passes: `hit.ts:250-257` (children last to
    first), `:310-314` (unpadded, then padded).
  - `noCandidate` prunes per node, not per point (`hit.ts:272`), so it
    carries over to a probe unchanged.
  - Clips are tested per point with `filled` (`hit.ts:291`, `:294`); a
    probe's `within(filled)` keeps that predicate.
  - The overlay recorder can record `v.text` (`surface.ts:134`
    `new SceneRecorder(size, { text: a.text })`).
  - A pixels version is found again by kind, key, size and deps
    (`src/scene/recorder/pictures.ts:145-149`
    `return v.kind === id.kind && size && sameData(v.deps, id.deps) …`), so a
    per-frame image needs `deps: [frame]`; the GPU case's second frame checks
    the image changes.
- **First implementation chunk.**
  1. `src/scene/hit-probe.ts` (probes) and the `hit.ts` walk over a probe,
     shapes as parts; `hitTest` on a one-point probe; `hitGrid`. Run
     `pnpm --dir beebox layout-check --explain canvas-loop/src/scene` with
     the new file before commit.
  2. Tests:
     - existing `test/scene/hit.test.ts`, `hit.pad.test.ts`,
       `hit.timing.test.ts` pass unchanged (the timing test holds the
       one-point walk under 1 ms on 2,000 nodes);
     - new `test/scene/hit.grid.test.ts`: scenes with a rotated `v.at`, a
       group clip and a `v.clip`, text, a dashed stroke with `hitPad`, a ring
       with a hole, a brushed stroke under a non-uniform scale, a placed
       picture with a named background, a `pixels` placement, an erasing
       shape, an unnamed shape over a named one, and nested names. For every
       integer point of a 120×90 canvas: `hitGrid`'s hit equals
       `hitTest(scene, point)` and `padded` equals "the unpadded walk
       misses and the full walk hits" (computed with a one-point probe and
       pads off). This proves the grid's enumeration drops nothing;
     - pinned expectations beside the agreement (a shared predicate
       regression would pass agreement): under `scale: [0.25, 1]`, a named
       rect at local x 40–44 with `hitPad: 2` hits at canvas (12, y) on the
       pad pass, still hits at (13, y) (distance 2 is within `near`'s `<=`, `hit.ts:94`), and misses at (14, y); a 0.2 × 0.2 named rect at (9.9, 9.9)
       shows at point (10, 10);
     - a grid timing check, median of 3, each under 1 s at 640 × 420: the
       2,000-node timing scene; one named 1 px diagonal from (0, 0) to
       (400, 400); one named 600-point open path across 300 px; one named
       brushed path of 600 points under a clip — a regression guard, not a
       budget promise. And a one-point check beside the existing timing
       test: a click that hits the fill of a shape with a 0.5 px dash on a
       long outline stays under 1 ms (stroke parts not built);
     - pinned: the `hit.test.ts:130` background-in-a-translated-scope case
       hits at (30, 30) and misses at (215, 115) on the grid too, as `hit.test.ts:131` pins for a click; a filled
       rect from local x = 17 under `scale: [0.1, 1]` and
       `translate: [-0.7, 0]` hits at point (1, y) on the grid;
  3. `hit-overlay.ts` and the plumbing; `test/headless/scene/hit-overlay.test.ts`
     (pure: a hand-built grid gives the expected tint, hatch and edge alphas
     and labels); a case in `test/headless/tea-runtime.gpu.test.ts` beside
     "debugBox draws only with --outline": with `hits: false` the frame is
     byte-identical to a plain run; with `hits: true` a pixel inside a named
     rect carries its tint, a pixel in its pad band carries the hatch on its
     diagonal, all four sides of an isolated rect carry the edge alpha, a
     rect at y = 0 has its label inside the frame, two named rects in the
     top-right corner of a 100 px frame get labels that do not overlap, the transcript line names
     the rect, and a second captured frame with the rect moved shows the new
     place; a 4,200 × 40 canvas renders with `--hits` (two chunks across).
  4. Read the PNG of `src/examples/scale-tea.ts` and `bounce-tea.ts` run with
     `--hits` and check by eye that tints sit on the named drawings.
- **Docs commit.** `facts/input-hits.yaml`: new topic fact `hits-overlay`
  (the flag; what tint, hatch and labels mean; frame N shows frame N+1's
  click targets; one sample per integer point; cost is printed). `hits-index`
  (`:13-19`) text becomes "`msg.targets`, names from model ids, `v.clip` and
  `v.mask` named through `v.at`, `--scene` names, `--hits`" — the same
  length as today's (computed), so start.md stays at 14,998 characters.
  `facts/perf.yaml` `seeing-made-run`: one line after `--outline` pointing
  at `--hits`. `README.md` run usage and flag paragraph (hand-written, not
  produced). Produce at `topic`, facts tests, fidelity pass on each edited
  fact.

## Could this be simpler?

- **Track 1.** Simplest: document the workaround (done in `828f09e7f`). It
  fails the docs' own `emit` recipe and every centred sprite. The shifted
  grid is already near the smallest code change (one phase argument).
- **Track 2.** Simplest: a doc recipe for bands. It fails on visible steps
  and on the CPU cost the issue's judge flagged. Adding one existing field to
  one more brush is the smallest change that gives one smooth draw.
- **Track 3.** Simplest: call `hitTest` per pixel. It fails on cost
  (150–500 s a frame on the measured scenes). Next simplest: a separate
  grid walk beside `hitTest` plus an agreement test. It fails on drift: the
  task asks for the hit test's own answer, and two walks diverge the first
  time one is edited (principle 8). The probe refactor buys one walk for both
  at about 200 lines. Labels per region and the hatch are what make `hitPad`
  visible; a tint alone would not show where the pad starts.

## Subplans

None: each track's design fits here.

## Failure modes

> **Critical gap:** none found. Each row below is tested or prints its cost.

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| T1: `versionReach` underestimates the drawn extent, so a picture straddles a shifted edge | No (correctness independent of reach) | Tiles still cover `vis`; only batching is lost | Silent, visible as draws in `--timing` |
| T1: empty reach (picture draws nothing) | `originCrossingBatches` covers non-empty only; empty covered by existing empty-tile path | Origin `[0, 0]`, tiles empty as today (`place-pictures.ts:159`) | Clear (nothing drawn) |
| T1: reach lookup per placement costs CPU | Measurement step 4 | Memo per version and linear part | Clear in `--timing` |
| T1: a reading picture's whole layer needs one more tile on a shifted grid and passes 8192 px | `wideReadingKeepsGrid` | Reading pictures keep the origin grid | Clear (test fails) |
| T1: a picture with ink at huge coordinates (x = −1e20) hangs tile enumeration | `gridPhase` unit test | Phase reduced modulo `TILE` | Clear (test fails) |
| T1: an arc with a huge finite start angle hangs `arcBox` once `versionReach` runs on every placement | `geomBox` unit test, GPU case | `start` reduced modulo 2π | Clear (test fails) |
| T1: a clipped picture whose unclipped reach passes 2048 px still straddles a tile edge | No | None (as today) | Visible as draws in `--timing` |
| T2: default `opacityByPressure: 0` changes existing ink pixels | Chunk test (c), golden ink test | Fade 0 means opaque; zero writers unchanged | Clear (test fails) |
| T2: keyframe pressure above 1 or below 0 | Chunk test (a) uses 0..1; clamp in shader | `clamp` | Silent but bounded |
| T2: author forgets `pressure`, trail fades at both ends | No | Fact gives the keyframes | Visible in the frame |
| T2: `opacityByPressure` on bristle | Chunk unit test | Refused at the call (`presets.ts` `checkField`) | Clear |
| T3: hit grid slow on a large scene | Grid timing check | Time printed in the transcript line | Clear |
| T3: grid enumeration drops a point the one-point walk hits | `hit.grid.test.ts` every pixel | — | Clear (test fails) |
| T3: stale overlay image reused from an earlier frame | GPU case, second frame | `deps: [frame]` | Clear (test fails) |
| T3: no named drawing in the frame | Overlay unit test | Nothing drawn; line reads `hits: none` | Clear |
| T3: many distinct names crowd the labels | Overlay unit test | One label per path, all paths labelled; areas in the line | Visible in the frame |
| T3: a label at y = 0 drawn above the frame | GPU case | Label box clamped inside the frame | Clear (test fails) |
| T3: two labels clamp to the same place | GPU case (two corner rects) | Moved down, then right; else not drawn and marked `(label hidden)` in the line | Clear in the transcript |
| T3: a fractional canvas width (10.25 px) samples a column the PNG lacks | No | Accepted: counted in the line, not drawn; fractional canvas sizes are rare | Silent in the image; counted |
| T3: canvas wider than 4096 px | GPU case (4,200 px) | Overlay in chunks of at most 2048 | Clear (test fails) |
| T3: a sub-pixel hit area holds no integer point | Pinned case (0.2 px rect at 9.9) shows; a smaller one does not | Fact states the sampling | Visible as absence; stated |
| T2: a whole ink brush object without the new field | GPU case (c) | Optional field, packed as 0 | Clear (test fails) |
| T2: `cap`/`join`/`miterLimit` on a fading ink stroke | Recorder unit test | Refused at the call | Clear |
| T3: `--hits` changes frames of a run without it | GPU case `hits: false` byte-identical | Flag off draws nothing | Clear |

## Agent-flow / user-flow edge cases

**Walk 1: 3000 sparks from `emit`.**
1. `draw` records `v.picture({ key: "spark" }, () => v.circle(0, 0, 3, …))`
   and 3000 `v.place` nodes.
2. `Lowering.#place` (`lower.ts:279-287`) sends each top-level placement to
   `PicturePlacer.place` (`place-pictures.ts:76-78`); an unturned one goes to
   `#placeTiles`.
3. New: the spark's reach starts at about (−3, −3) at ratio 1, so the
   phase is (2045, 2045) and one grid tile, [−3, 2045) on each axis, covers
   the spark.
4. `#tileJob` lowers it once and shares it (`:144-145`); each placement pushes
   one layer item with that job (`:80-85`).
5. `encodeJob` merges consecutive items with the same pipe and textures
   (`draws.ts:165`): one draw for 3000 sparks.
6. Way out: `emit` returns `[]`; no placements; the kept tile idles and is
   destroyed under the idle budget (`rasters.ts:123-139`).

**Walk 2: a fading trail.**
1. `update` appends the tip to `model.history` and drops the oldest past a
   cap (the sketch's job).
2. `draw` calls `v.curve(history, false, style)`; `resolveStyle`
   (`style.ts:131`) → `resolveBrushStroke` (`brush-style.ts:37-48`) →
   `resolveBrush` checks the ink field table, now with `opacityByPressure`.
3. Lowering expands the stroke (`expand.ts:236-255`; key includes the brush);
   `brush-pack.ts` writes stroke word 13; the `capsules` entry writes each
   capsule's fades; the mark atlas keeps the max of `cov × (1 − fade)`.
4. One mark record draws the cell with the stroke colour (`records.ts:86-88`).
5. Way out: history cleared, no node; the brush cache drops the stroke after a
   frame unused (`expand.ts:230-234`).

**Walk 3: an agent checks where clicks land.**
1. `pnpm --dir canvas-loop run cli run sketch.ts --events e.json --hits`.
2. `main.ts` parses `hits`; `teaRun` → `openSurface` passes it
   (`runner.ts:316-330`).
3. Each captured frame: `capture` takes `rec.scene` (the hit scene), runs
   `hitGrid`, records the overlay, renders it above the frame, adds the line.
4. The agent `Read`s `out/transcript.md` and the frame; tints show where each
   name catches clicks; hatching shows `hitPad`'s margin.
5. Way out: a run without `--hits` draws and prints nothing new (GPU case).

**Edge cases.**
- *Wrong field* — an agent writes `opacity` (whole-mark) for a fade:
  ADDRESSED by the trail fact naming both, and the table row.
- *Stale ref* — the overlay for frame N and a click at frame N+1 use the same
  scene object: ADDRESSED (`surface.ts:156-158`); the fact states the frame
  offset.
- *Two agents on one card* — no cards: not reachable.
- *Hand-edit drift* — `opacityByPressure: 2`: refused by the range check
  (`presets.ts` `checkField`).
- *Fabricated value* — a guessed `hitPad` shows its real margin with
  `--hits`: ADDRESSED; this is the track's point.
- *Validation error UX* — the bristle refusal lists the valid fields
  (`presets.ts:163` message form): ADDRESSED.
- *Transition state* — none: no stored data; tile keys are in memory.
- *Stored state that never clears* — kept tiles under new keys follow the
  existing budgets (`rasters.ts:123-139`); the overlay's pixels versions, one
  per captured frame, are raster-cache entries under the same budgets.

## NOT in scope

- Refusing `cap`, `join` and `miterLimit` on brushed strokes that do not fade (ignored today).
  A behaviour change for every brush; offer to file an issue.
- Separate envelopes for width and opacity on one ink mark. One envelope
  drives both; add a second only when a sketch needs it.
- A `trail` helper that samples history. The issue keeps sampling with the
  author.
- `--hits` in the browser live page. The headless run is where agents look.
- Device-pixel hit maps at `--ratio 2`. Canvas pixels are where clicks are
  given.
- The contact-sheet / check-rounds idea (token-overhead issue, item 4): the
  boxholder left it for later.

## Open design questions

Settled: the boxholder left all three to the implementer, and each lean
below was taken (trail on the ink brush; overlay on the frame; a crowded
label hidden and noted in the transcript).

1. **Trail as a brush field or a plain-stroke option.** The plan extends the
   ink brush. A sketch author who has never used brushes must write
   `brush: { preset: "ink", … }` to get a fade, which reads as "brushwork"
   for a crisp line. A plain-stroke `fade` key would read better but needs
   a new coverage format (Track 2). Lean: brush field, with the trail fact
   giving the call.
2. **Overlay on the frame or beside it.** The plan draws on the frame, as
   `--outline` does. Lean: on the frame; agents look at one image.
3. **Labels that do not fit.** In a frame crowded with names, a label that
   cannot be placed without covering another is left out of the image and
   named in the transcript line as `(label hidden)`; its tint still shows.
   The brief asks for areas "labelled by name". The alternatives are labels
   that overlap (unreadable) or a numbered legend (a second lookup for every
   frame). Lean: hide and mark in the transcript; crowding that heavy is
   rare in sketches.

## Knowledge audits

No box-agent concept: canvas-loop's sketch docs reach agents through
`docs/start.md` and the topic files, held by `test/docs/facts.test.ts`,
`facts-coverage.test.ts` and the fidelity pass. No `knows_directly` entry.

## What will hold this after it ships

- Track 1: `originCrossingBatches` (draw count and byte equality) and
  `emitSparksBatch` in the GPU suite; a regression that splits tiles again
  fails on draws.
- Track 2: the mark-atlas GPU cases (ramp, crossing, unchanged default) and
  the recorder unit test for the field table.
- Track 3: `hit.grid.test.ts` makes the grid and a click agree at every
  pixel of its scenes; the existing hit tests hold the one-point walk; the
  overlay unit test holds the drawing rules without a GPU; one GPU case holds
  the flag end to end. No new test tier.

## Implementation order

Each step is one commit; run, from `canvas-loop/`, `pnpm test` (it runs GPU
tests one at a time under the GPU lock), `pnpm run examples:check`,
`pnpm run lint` and `pnpm run typecheck`, then from `beebox/`
`pnpm typecheck`, `pnpm layout-check` and `pnpm doc-check`. Docs commits
also run
`FACTS_THRESHOLD=topic node --import tsx --test test/docs/facts.test.ts test/docs/facts-coverage.test.ts`
and `node --import tsx --test test/docs/citations.test.ts` from
`canvas-loop/`, and the PRODUCE.md fidelity pass by a fresh model on each
edited fact (its results in the commit message).

1. T1 code: origin-aligned grid, tests, measurement recorded in scratch.
2. T1 docs: `pictures-placements-batch` fact; RENDERER.md; draw-pictures.md
   produced.
3. T2 code: ink `opacityByPressure`, shaders, tests.
4. T2 docs: brush-strokes facts; start.md description; produced.
5. T3 code: probe walk in `hit.ts` and `hit-probe.ts`, `hitGrid`, grid
   tests; then overlay and flag, overlay tests, GPU case (two commits if the
   probe refactor is reviewed apart).
6. T3 docs: input-hits facts, perf fact line, README; produced.

No commit lands an adopted prior-art item.

## Rollout shape

Tests first per chunk, as listed in each track; done when they pass with the
checks above. No data shape changes and no migration: tile keys, brush
records and hit maps live in memory. The plan ships as one piece when the
boxholder says so.
