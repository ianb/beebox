---
title: "canvas-loop: oil paint strokes"
status: draft
workstream: canvas-brushes
issues: []
---
# canvas-loop: oil paint strokes

This plan makes one canvas-loop brushed stroke read as physical oil paint: an opaque body, bristle furrows inside it, ridges that catch light, edges that break up where the paint runs thin, and a flat, ragged end. It adds two fields to the existing `bristle` brush and an `oil` preset. It also adds a fact-only dotting warning and two small tool fixes. Pigment mixing, canvas weave, glazing and lighting by the scene's lamps go to a follow-up plan.

**Issues addressed:** none. I searched `issues/` (open and closed) for `oil`, `impasto`, `aibrush`, `bristle`, `dotting`, `faint mark` and `crop1`. The only hits were unrelated (`2026-03-16-review-all-prompts.md` and four closed items that mention "oil" or "bristle" in other senses).

## Design

No design section: this changes what a canvas-loop sketch can draw, not what a person meets in the box. The audience is the sketch agent, and the brush docs (`canvas-loop/facts/brush-strokes.yaml`) are its interface.

The success measure, from the boxholder after seeing the night demo: "the brush texture is very disappointing. The original looks like actual paint was applied, and the new ones are just swatches of digital color." So a stroke must read as physical paint at 1:1 and at 3×. Mixing, weave and glaze come after.

## Smallest fix and budget

**Smallest fix.** Keep the night demo's two-layer recipe and tune its parameters. This was tried in the demo (`scratch/night-demo/NOTES.md`, "Brushes and options per area") and it fails: the `wet` body has a round end and flat colour, and the `bristle` overlay is see-through (gap 4 in the notes). No parameter adds height, furrows, or a cut end.

**Chosen design.** Three tracks, in implementation order:

1. **Paint body** (`body: "paint"` on the bristle brush): the bristles tile the width into one opaque film, grouped into strands that part and close; paint runs out as breaks, not a fade; the ends are cut ragged and flat.
2. **Relief** (`relief: 0..1` on the bristle brush): each covered pixel is shaded by a fixed light from the upper left, from one height function of the pixel's position across the stroke (strand ridges, narrow furrows between bristles, a pile toward each edge).
3. **Tool fixes:** a fact-only dotting warning; the faint-mark warning names the mark's position; `cli zoom` names each crop by its rectangle so a second call does not overwrite the first.

Plus the `oil` preset (track 1), the brush docs (facts), and the `brushes` example's preset list.

**Estimate (changed lines, additions plus deletions):**

| Part | Source | Tests |
|---|---|---|
| Brush types, preset, validation, base colour (`types.ts`, `presets.ts`, `expand.ts`) | 45 | 40 |
| Stroke record, reach, bristle count by width (`brush-pack.ts`, `brush-reach.ts`) | 35 | 20 |
| Paint body in the `bristles` entry (`shader-bristle.ts`) | 90 | — |
| Relief: height function and shading, WGSL and its TS mirror (new `src/gpu/relief.ts`), `runFs` (`shader-mark.ts`), run vertex layout (`mark-atlas.ts`, `shader-bristle.ts`), `bakesColour` (`expand.ts`) | 125 | — |
| GPU tests for body and relief, with controls, short marks, cache, legacy pixels (new `test/gpu/mark-atlas.oil.gpu.test.ts`) | — | 340 |
| Dotting warning (new `src/headless/scene/dotting.ts`, `surface.ts`) | 130 | 90 |
| Faint position, zoom names (`faint.ts`, `surface.ts`, `headless/cli/main.ts`) | 25 | 30 |
| `brushes` example preset list | 2 | — |
| **Total source and tests** | **452** | **520** → **972** |

- Authored docs: about 90 lines (`facts/brush-strokes.yaml` for the fields, the preset and the dotting fact; `facts/perf.yaml` for the zoom names and faint position; one `ACKNOWLEDGEMENTS.md` entry).
- Generated output: about 60 lines (`docs/brush-strokes.md`, `docs/perf.md`, produced from the facts).
- Total counted against the 2,000-line rule: about 1,060. This is not a BIG CHANGE, so no split is needed. The follow-up plan (see NOT in scope) is separate work, not a second half of this one.

**Spread of changed signatures.**
- `BristleBrush` (`canvas-loop/src/core/brush/types.ts:72`) gains two optional fields. Readers of the bristle kind in `src/` (excluding examples): 19 lines from `grep -rn '"bristle"'`, in `work-sources.ts`, `marks.ts`, `mark-atlas.ts`, `brush-pass.ts`, `brush-pack.ts`, `brush-reach.ts`, `expand.ts`, `prepare.ts`. Optional fields change none of them except where they read the new fields.
- `RUN_FLOATS` (`shader-bristle.ts:10`) grows from 24 to 28. Readers: `brush-pack.ts` (`bristleBytes`, `scratchNeed`), `mark-atlas.ts` (the run pipeline's vertex layout, `attrs("vertex", RUN_FLOATS / 4)` at line 96), `brush-pass.ts`, and the bristle GPU test. All read the constant, so the change is one line plus the new attribute in `runVs`.

## Stated preferences this plan trades against

- **Boxholder:** "The paintbrush effects look pretty cool. Try to add it." and "the brush texture is very disappointing … just swatches of digital color." The plan leads with the stroke look.
- **Coordinator brief:** prefer new fields on existing brushes or a new preset over new concepts; keep it minimal and deterministic.
- **Engineering principle 8 (one way to do each thing).** A second way to get relief exists: lit groups with `material.bevel`. Relief here is baked into the stroke with a fixed light. The trade-off is recorded under *Could this be simpler?* and in the follow-up: scene-lit relief goes through lit groups, not a third mechanism.
- **Principle 3 (validate at boundaries).** `relief` without `body: "paint"`, and `relief` with a gradient stroke, are refused when the brush resolves, with a message naming the fix.
- **Principle 10 (testability).** The shading decision is a pure height function with a TS mirror, so a GPU test checks pixels against a closed form.
- **canvas-loop determinism** (`canvas-loop/AGENTS.md`, "A re-run reproduces the exact pixels"): every random value comes from the existing `rand1` hash on the stroke's seed; no new state.
- **Precedent:** the colour-jitter fields (`hueJitter`, `lightJitter`) bake the colour into the mark and refuse a gradient stroke (`canvas-loop/src/scene/brush/expand.ts:167-168`, `"hueJitter and lightJitter need a solid stroke colour, not a gradient"`). Relief follows the same pattern.
- **AGPL source.** aibrush is AGPL-3.0. Its code is not copied. Mechanisms are described in our own words in `research/aibrush/README.md`, and the formulas in this plan are our own.

## What already exists

- **The `bristles` compute entry** (`canvas-loop/src/gpu/shader-bristle.ts:151-189`). One thread per bristle walks the contour's samples and writes runs as mitred strips. It computes each bristle's offset, strength, thickness and `dryAt` (lines 167-170): `let strength = 0.55 + 0.45 * rand1(seed, 24u, b);` and `let dryAt = (sf(st, 14u) * total + width * 8.0) * (0.7 + 0.6 * r3) * (1.0 - 0.35 * abs(offset));`. `bpoint` (lines 56-70) fades alpha past `0.7 × dryAt` and opens 2.5 px gaps: `if (dry < 1.0 && rand1(w.seed, 30u + w.b, u32(floor(c.s / 2.5))) > dry) { gap = 0.0; }`. **Reuse:** the paint body is a branch in this entry. The `lines` path stays byte-identical, so the bristle goldens in `canvas-loop/test/fixtures/brush-golden/bristles-*.f32.gz` hold.
- **Strip vertices** (`shader-bristle.ts:133-135`): 24 floats, of which the last three are zero: `us[t].x, us[t].y, us[t].z, 0.0, 0.0, 0.0`. **Reuse:** the relief data goes in those slots plus four new floats.
- **`runFs`** (`canvas-loop/src/gpu/shader-mark.ts:61-74`). It computes the signed distance across the strip, `u`, from barycentric coordinates, and box-filters coverage: `let cov = max(0.0, min(u + 0.5, hw) - max(u - 0.5, -hw));`. **Reuse:** relief shading is added after the coverage, in the same fragment.
- **The mark atlas** (`canvas-loop/src/gpu/mark-atlas.ts:1-10`): "Bristle marks' strips follow, in batches of their own … A mark's draw then reads its slot … so a mark's opacity applies once however many dabs, capsules or strips overlap." Strips composite with premultiplied source-over (line 88). **Reuse as-is.**
- **The stroke record** (`canvas-loop/src/gpu/brush-pack.ts:63`): `if (b.kind === "bristle") return [...head, Math.round(b.bristles), b.flow, b.load, b.spread, 0, 0, ...colour];`. Words 16 and 17 are zero for a bristle stroke. **Reuse:** word 16 holds `body`, word 17 holds `relief`.
- **Baked colour** (`canvas-loop/src/scene/brush/expand.ts:197`): `const base = brush.kind !== "smear" && jitterOf(brush) !== undefined ? baseColour(req.paint, req.colors) : undefined;`. A mark with a base colour is drawn from its slot's own colour (`canvas-loop/src/gpu/records.ts:88`, `src: it.tinted ? 4 : 3`). **Reuse:** relief needs the shaded colour in the slot, so `relief > 0` also takes the base-colour path.
- **Lit groups** (`canvas-loop/src/gpu/material.ts:1-10`, `light.ts`, `shader-light.ts`). Material layer 0 holds "surface normal x, y (as 0.5 + n/2), shine, coverage". A brushed mark in a material layer draws one flat material colour at its coverage (`canvas-loop/src/gpu/lower.ts:260`, `mat: a.mat`). Pictures inside a lit group are not kept tiles: `if (v.kind === "picture" && here.lights === undefined && here.mat === undefined)` (`lower.ts:286`) guards the kept-tile path. **Answer to the brief's question:** paint height could feed layer 0 as normals, but not as a height layer; layer 1's height is a shadow caster's height. Making strips write their own normals into layer 0 needs a second output from the mark atlas. It would also make the demo re-lower its 13,778 strokes three times a frame (colour and two material layers), because a picture in a lit group is not kept. That is the follow-up's scene-lit relief, not this plan's.
- **Faint-mark warning** (`canvas-loop/src/headless/scene/faint.ts:44`): it names the call, the picture and the sketch line, `(at ${m.line})`, not where on the canvas the mark is. It is called from `surface.ts:180` (`this.#warnFaint();`). **Reuse:** the dotting warning sits beside it with the same once-per-run shape.
- **`cli zoom`** (`canvas-loop/src/headless/cli/main.ts:108`): `` `${basename(file, ".png")}-crop${index + 1}.png` ``. Each call numbers from 1, so a second call overwrites `crop1.png`.
- **Monotony experiment code** (`scratch/monotony/detect.ts` in this worktree, gitignored, 560 lines). Its mark walk over `hitScene()` is the base for `dotting.ts` (`research/aibrush/monotony-experiment.md`, "Recommendation" 1).

## Prior art (external)

- **aibrush** (https://github.com/neokrasav4ik/aibrush, AGPL-3.0, read at `e6c998a`). *Adopted (modelled on), ideas only.* We took these mechanisms: bristles grouped into strands that share load, length and drift; paint that runs out by switching a bristle off past a steep threshold ("narrower and sparser, not thinner"); a fixed light from the upper left with a low default strength; and a ragged, slanted lift-off end. I verified each in their engine. A reviewer agent read `кисть/пряди.py`, `борозда.py`, `укладка.py` and `свет.py`, and a minimal script rendered four strokes with the engine (`scratchpad/aibrush-run/paint3.py`, about 0.03 s per stroke at 8 px/mm). The key differences from our design: they light one summed height field once per canvas; they rasterize at 2× resolution; and their strokes add thickness on top of earlier paint. The landing commit adds an `ACKNOWLEDGEMENTS.md` entry.
- **Kubelka-Munk pigment mixing** (aibrush `краска.py`; Kubelka and Munk, 1931). *Evaluated only;* it goes to the follow-up.
- No other prior art is needed: the relief model is the standard "normal from a height gradient, Lambert term relative to a flat surface" that `shader-light.ts:232` already uses (`let ndl = max(dot(N, Ld), 0.0);`).

## Ontology

- **Bristle brush** (existing, `types.ts:72`, `kind: "bristle"`): separate bristles that follow the path.
- **Bristle** (existing, `shader-bristle.ts:49`, `struct Bristle`): one strip walker. It gains `start` and `end` (arc length where it touches and lifts) and a strand index.
- **`body`** (new field, `"lines" | "paint"`, default `"lines"`): how the bristles lay paint. `"lines"` is today's separate lines. `"paint"` is one opaque film. It is not an opacity: `opacity` and `flow` keep their meanings.
- **Strand** (new, internal only, not an API word): four neighbouring bristles that share a drift, a paint load and a lift-off length. It is identified by `bristle / 4`.
- **`relief`** (new field, `0..1`, default 0): how strongly the paint body's ridges, furrows and edge pile take a fixed light from the upper left. It is baked into the stroke's colour. It is not `Material.relief` (`core/paint.ts:258`, "How far the surface rises from the page, 0..1; with `bevel` it shapes the normals"), which is read only inside a lit group. The two share a meaning, "how far the surface rises", so they share the word.
- **Stroke height** (new, internal): one function `h(o, along)` in device pixels of the position across the stroke, `o` in −1..1 of the half width, and along it. Every strip that covers a pixel evaluates the same function, so overlapping strips agree.
- **`oil`** (new preset): `{ kind: "bristle", body: "paint", relief: 0.6, bristles: 20, flow: 1, load: 1.3, spread: 0.4, lightJitter: 0.06, opacity: 1, grain: 0 }`. The values are tuned in chunk 4.
- **Dot** (existing term, `research/aibrush/monotony-experiment.md`): a brushed mark shorter than 1.5 of its width.

## Tracks / scope

### Track 1: paint body

- **What.** `body: "paint"` changes the `bristles` entry for that stroke:
  - Bristles tile the width: the strip thickness is `1.35 × width / bristles`, not `2.2 ×`.
  - Every bristle lays at full alpha where it touches; strength and load noise are dropped from alpha.
  - Bristles drift with their strand, so strands part and close.
  - The dry-out is counted in pressure-weighted length, so a light hand lasts longer.
  - Past `0.75 × dryAt` a bristle switches off in streaks and narrows (to 0.45 of its thickness), never fading.
  - Each bristle starts and ends at its own arc length: strand jitter plus a slant across the width, so the end is cut flat and ragged.
  - The bristles that a paint-body stroke uses are `min(bristles, max(3, round(device width / 2)))`, so a strip is never under about 2.7 px. One function, `paintBristles(brush, widthPx)`, gives this count to packing (`bristleUnits`, `scratchNeed`), the stroke record and the shader together. Without it, the `oil` preset's 20 bristles on an 8 px mark make strips 0.54 px wide (`1.35 × 8 / 20`), which take fractional coverage and let the ground show through.
  - Short marks: a one-sample contour stays a stamp dot, as today (`mark-atlas.ts:47-52`). A contour shorter than two widths, or with fewer than four samples, gets no end or start cut, since its only samples may lie outside a trimmed interval and leave an empty strip.
- **Why.** The demo's gaps 2, 3 and 4 (`scratch/night-demo/NOTES.md`). The `wet` body ends round because "Stamp and smear dabs are circles". Bristle alpha is "0.55–1.0 strength, so even `flow: 1` lets the colour beneath show through". The dry-out is "a smooth fade to transparent: a haze".
- **Direction.**
  - `BristleBrush` gains `readonly body?: "lines" | "paint"`. `KIND_FIELDS.bristle` gains `body: undefined` (checked as an enum, as `tip` is at `presets.ts:169-171`).
  - Stroke record word 16 is `body === "paint" ? 1 : 0`.
  - In `shader-bristle.ts`, a `paint` branch in `bpoint` and in the `bristles` main covers strength, thickness, `dryAt`, `start` and `end`, drift, and the gap rule.
  - The pressure-weighted length is a running sum in the main loop's single walk (lines 177-187), passed into `bpoint`. `emitRun` calls `bpoint` only for positions, which do not depend on it.
  - `bristleReach` (`brush-reach.ts:14-19`) uses the paint-body thickness and drift when `body` is `"paint"`, so the mark box still holds every strip.
- **Vocabulary lock-ins.** `body`, with the values `"lines"` and `"paint"`; the preset name `oil`.
- **Depends on.**
  - Words 16-17 of a bristle stroke record are free: `brush-pack.ts:63` (quoted above) writes `0, 0` there. The bristle shader reads words 10-15 and 18-23 only: `grep -o "sf(w*\.*st, [0-9]*u)" shader-bristle.ts | sort -u` lists 10, 11, 12, 13, 14, 15, 18, 19, 20, 21, 22, 23. The `dabs` entry reads words 16-17 as `scatter` and `soft`, but only for stamp records and bristle dots. A bristle dot is a stamp job built by `bristleDots` (`mark-atlas.ts:47-52`) with its own stamp record, so it never sees words 16-17 of a bristle record.
  - The `lines` path is untouched. The branch is taken only when word 16 is 1, and existing strokes write 0. The prototype's edits kept the old path's arithmetic: `select(old, new, oil)`, and an early return in `runFs` when relief is 0. It was not rendered against the old path, so the bristle goldens are the binding check (chunk 1's done-when).
  - Opacity holds: in the prototype, `scratch/oil-plan/proto-out/frame-0000.png` showed no ground through the yellow stroke after `grain: 0` and full alpha. With `grain: 0.35` (the bristle preset's), paper grain cut the coverage and the blue showed through. So the `oil` preset sets `grain: 0`.
  - Determinism: every new random value is `rand1` or `noiseCh` on the stroke's seed, on new channels: 25-28 indexed by strand, and `200u + bristle` and `300u + strand` for the per-bristle and per-strand noise. Today's channels (`grep -o "rand1(…\|noiseCh(…" shader-bristle.ts`) are 13, 14, 21-24, and the per-bristle ranges `30u + b`, `40u + b` and `60u + b`, which reach 123 at 64 bristles. So the new channels collide with none.
- **First implementation chunk.** Add `body` to the types, validation and record; add the `paint` branch for tiling, full alpha, strand drift and the dry-out by breaks (not yet ends or pressure). Test: existing bristle GPU tests are byte-identical, and a new test shows an opaque `body: "paint"` stroke covers ≥ 99% of its inner area at alpha 1.

### Track 2: relief

- **What.** `relief: r` (0..1) shades each covered pixel of a paint-body stroke. The pixel's position across the stroke is `o = o_strip − u / half(p)`. Here `half(p) = width / 2 × (0.35 + 0.65 p)` is the stroke's current half width in device pixels at the sample's pressure `p`, the same factor that spreads the bristles (`shader-bristle.ts:66`, `let spread = ((w.br.offset + drift) * w.width * (0.35 + 0.65 * c.p)) / 2.0;`). `o_strip` is the strip's drifted offset. Both are interpolated along the strip. The height there is `h(o, along)`:
  - **Strand ridges:** smooth value noise over `o`, about `bristles / 4` bumps across, amplitude 2.2 px, and varied along the stroke.
  - **Furrows:** a dip of up to 1.4 px, about 1 px wide, at each bristle boundary, with its depth by hash per boundary.
  - **Edge pile:** +2.5 px rising from `|o| = 0.45` to 0.85, then falling off the edge.
  - **No per-bristle term.** Nothing that differs between bristles (drying, narrowing, strength) enters `h`. Drying shows as breaks in coverage (track 1), so overlapping strips always agree on the height of a point.

  The slope across the stroke comes from a central difference of `h` over one pixel. The shade is `colour × max(0.05, 1 + 0.55 r (n·L / L_z − 1)) + specular`, with `L = normalize(−0.5, −0.6, 0.62)` and a Blinn-Phong highlight (exponent 24, flat highlight subtracted). A flat surface therefore keeps its colour exactly.
- **Why.** Gap 1 ("No relief … every stroke is flat colour") and the boxholder's measure: "ridges with paint height that catch light". Relief cannot be added after the stroke is drawn, because a group or shader effect sees colour only ("Alpha is kept: the shader cannot paint where the group drew nothing", `docs/effect-shader.md`), and no layer holds height.
- **Direction.**
  - New `canvas-loop/src/gpu/relief.ts` exports `RELIEF_WGSL` (the `h` function and the shade) and `reliefShade(...)`, a TS mirror for tests. It ports the random hash as `random.ts` is ported (`shader-brush.ts:57-60`), with no `sin` hash.
  - `shader-mark.ts` includes `RELIEF_WGSL`, and `runFs` shades when the strip's relief is above 0.
  - `RUN_FLOATS` goes from 24 to 28. A paint-body strip vertex gains the relief strength, the bristle count and a seed in the free flat slots (float 3, floats 21-23), plus an interpolated (not flat) `vec4f` holding `o_strip`, `half(p)` and the arc length. Each strip corner writes its own sample's values: the corners at sample i and at sample i + 1 differ, so the values interpolate along the segment. (The prototype wrote sample i at all six vertices of a segment.) A `lines` strip writes zeros in all of them, as today: the bristle test compares floats 3 and 21-23 exactly (`test/gpu/mark-atlas.bristle.gpu.test.ts:133`, `const exact = [3, 8, 9, 10, 11, 21, 22, 23].every(…)`). The stride readers are `brush-pack.ts` (`bristleBytes`, `scratchNeed`), `mark-atlas.ts:96`, `brush-pass.ts`, `renderer.ts:352` (`bristleStrips`, `bytes: RUN_FLOATS * 4`) and the bristle test. All of them read the constant.
  - **The longest bristle stroke shrinks by 1/7.** The per-batch output limit is 64 MiB (`brush-pass.ts:37`). A bristle of n samples needs `(n − 1) × 6 × RUN_FLOATS × 4` bytes (`brush-pack.ts:88-90`), so the most samples one bristle can have falls from about 116,500 to about 99,800. A stroke between those lengths, about 100 to 116 thousand device pixels long, now fails at lowering with the existing message ("split the path into shorter ones", `brush-pack.ts:96`). The risk is accepted: the error is clear, and no sketch draws one stroke that long.
  - `expand.ts`: one predicate, `bakesColour(brush)` (jitter or `relief > 0`), decides both the base colour (line 197) and whether the paint is part of the expansion cache key (line 239-241, `const tinted = brush.kind !== "smear" && jitterOf(brush) !== undefined;`). With only line 197 changed, a red relief stroke and then a blue one with the same geometry, seed and brush (and jitter 0) share a cache key: the blue stroke would reuse the red base colour, and a gradient would hit the cache and skip its error. The gradient error names relief when relief caused it.
  - `presets.ts`: `relief: UNIT`. `resolveBrush` refuses `relief > 0` without `body: "paint"`, with the message `brush relief needs body: "paint"`.
- **Vocabulary lock-ins.** `relief` on the bristle brush; the fixed light direction (upper left), documented as fixed.
- **Depends on.**
  - The expansion cache key leaves the paint out unless the brush is tinted (`expand.ts:241`, `const paint = tinted || brush.kind === "smear" ? JSON.stringify(req.paint) : "";`). Hence the shared predicate above.
  - The colour in a tinted slot is what the screen shows. The draw takes `src: 4` for a tinted mark (`records.ts:88`), and the prototype shows the shading in the final frame (`scratch/oil-plan/stroke-compare.png`).
  - Overlapping strips agree on height only if `o` is the strip's real position across the current width. The prototype showed a zipper pattern while the drift was flat per segment, and it went away when drift was removed (prototype iteration 4). Hence the interpolated `o_strip`. With pressure below 1, dividing `u` by the full half width puts a pixel at the wrong `o`. Take a 40 px stroke at pressure 0.5: a strip at offset 0.5 sits 6.75 px from the centre line, which is 0.34 of the full 20 px half width. Hence `half(p)`. The shading test checks one overlap pixel at pressure 0.5 and one on a bend.
  - The free vertex slots: `shader-bristle.ts:134-135` writes `0.0` at float 3 and floats 21-23. `runVs` (`shader-mark.ts:57-58`) reads them as `ph.w` and `uc.yzw`, and `runFs` does not read them today.
- **First implementation chunk.** `relief.ts` with `h` and the shade in WGSL and TS; the 28-float layout; `runFs` shading; `bakesColour`. Test: with jitter 0, a horizontal paint-body stroke at `relief: 0` equals its colour on every interior pixel, and at `relief: 1` sampled pixels match `reliefShade` within 1/255.

### Track 3: tool fixes

- **What.**
  1. **Dotting.** A `cli run` warning appears once per run when ≥ 30% of a captured frame's brushed marks (at least 30 marks) are dots (shorter than 1.5 of their width) and the dots cover ≥ 2% of the canvas. Coverage is the share of 4 px canvas cells that a dot's box touches, so marks stacked in one place count once. (The experiment summed `length × width`, which counts thirty coincident marks thirty times.) The warning states the share and the coverage, then names `brush-strokes.md` and gesture pressure as tools. It gives no verdict.
  2. **Faint position.** The faint warning adds the mark's centre in its picture's coordinates, beside the picture name it already gives (`` `at (x, y) in picture "canal"` ``). Peaks are one per node, so a picture placed twice has one node and two canvas positions; the picture's own coordinates are the same for both. At the top level, picture coordinates are canvas pixels.
  3. **Zoom names.** `cli zoom` names each crop `-crop-<x>,<y>,<w>,<h>.png`.
- **Why.** These are the three tool problems listed in `NOTES.md` (the dotting warning is recommended by `research/aibrush/monotony-experiment.md`). "the faint-mark warning gives no position, so finding the one off-canvas overlay took a bisection by hand"; "`cli zoom` overwrites `crop1.png` on each call".
- **Direction.**
  - `src/headless/scene/dotting.ts` exports `dottingWarning(marks: readonly { length: number; width: number; box: { x0: number; y0: number; x1: number; y1: number } }[], canvas: { w: number; h: number }): string | undefined` (the box, in canvas pixels, places the mark in the coverage cells), a pure function, plus the scene walk from the experiment (transforms, `place` offsets, the copy dedup). `surface.ts` calls it beside `#warnFaint`, once per run.
  - The faint warning takes the peak's mark box from `renderer.peaks`.
  - Crop names come from the spec.
- **Vocabulary lock-ins.** The dotting fact wording.
- **Depends on.**
  - The scene walk gave 100% dots on the dotted calibration sketch and at most 11% on every real piece (`monotony-experiment.md`, "Per-piece results"). This is UNVERIFIED by me; chunk 6 re-runs it on the night demo, the prototype demo and one calibration sketch before the threshold is fixed.
  - Peaks are one per node (`src/gpu/peaks.ts:86-92`, `best.set(p.node, Math.max(best.get(p.node) ?? 0, alpha));`), and the node's geometry is in its own call's coordinates. UNVERIFIED: whether the node's transform to the picture's coordinates is at hand there. Chunk 6 reads `peaks.ts` and `scene/recorder/audit.ts` first. If the transform is missing, the warning gives the node's own bounds and says so.
- **First implementation chunk.** The zoom names (one line plus a CLI test). Chunk 6 holds the two UNVERIFIED facts and resolves them first.

### Verification

1. **Goldens.** The existing bristle and brush GPU tests (`test/gpu/mark-atlas.bristle.gpu.test.ts`, `brush-pass.gpu.test.ts`) pass byte-identical: the `lines` path is untouched.
2. **New GPU tests** (`test/gpu/mark-atlas.oil.gpu.test.ts`), with reference values:
   All read the mark on a transparent target, so coverage is the mark's own alpha, at widths 8 and 40 px, with jitter 0 wherever a colour is compared. Each test has a control that must fail it.
   - **Opacity:** a 300 px long paint-body stroke. In the inner 80% of the width over the first half of the length, ≥ 99% of pixels have alpha ≥ 254/255. Control: the same stroke with `body: "lines"` fails.
   - **Breaks, not fade:** at `load: 0.3`, the last third has under 60% coverage, and under 5% of covered interior pixels (two pixels in from any coverage edge) have alpha in 0.1-0.9.
   - **Ragged end:** the per-row last covered column, over the rows of the inner 80% of the width, has a spread of ≥ 0.1 × width and is not monotone from the centre row outward. Control: a round-capped `wet` stroke fails the second part.
   - **Short marks:** contours just under, at and just over one sample step, and at 1.5 widths, each lay paint (alpha > 0 somewhere).
   - **Shading:** `relief: 0` gives the base colour exactly on interior pixels. `relief: 1` matches `reliefShade` within 1/255 at 32 sampled pixels, including one overlap pixel at pressure 0.5 and one on a bend. The expected `o` for those pixels comes from the centre line, not from the strips: the pixel's signed distance to the stroke's polyline, divided by `half(p)` at the nearest sample. The mean lightness of the top edge rows exceeds the bottom edge rows (light from the upper left).
   - **Cache:** with one enabled expander, the same relief stroke in red, then in blue, then with a gradient: blue pixels, then the gradient error.
   - **Legacy pixels:** a `lines` bristle frame (the `brushes` example) renders the same bytes before and after the change (`cli run` on both commits, `cli diff`).
   - **Determinism:** two renders give the same bytes.
3. **Night-demo repaint.**
   - Copy `scratch/night-demo/` to `scratch/oil-demo/`. Replace `paintLayered` with one stroke per mark, `{ preset: "oil" }`, keeping each area's own gesture (the quay's lift, the leaves' `taper-out`), and remove the texture pass. Render the bare preset, plus any tuned variant beside it.
   - Run `cli run --frames 2 --timing` with zoom crops at the tree, the quay and the sky. The second frame must redraw no picture tile pixels and give the same image (the kept tile is reused). Time three cold runs of `cli run --frames 1` by wall clock to process exit (the run reads the frame back, so the GPU has finished), and report the transcript's CPU brush preparation for each.
   - Compare with `final.png` side by side and with `cli diff`. Compare counts with the baseline: strokes, draws, passes, encode, GPU.
   - Show the boxholder a labelled exhibit: old and new, full frame and 3× crops, beside the reference image.
   - Get independent eyes per the canvas-loop audit norms: a cross-model visual read of the new frame against the reference, naming what still reads as digital.
4. **aibrush side by side.** `scratch/oil-plan/stroke-compare.png` is rebuilt with the landed brush: their engine's strokes, ours today, ours after.

## Could this be simpler?

- **Simplest version: per-strip shading.** Shade each strip as its own rounded ridge, with no shared height. Prototype runs 1-4 did this. It fails: strips overlap under source-over, so every visible strip shows the same half of its profile, and the stroke reads as combed wire (`scratch/oil-plan/proto-out` runs 2-4, described below). The shared height function costs about 30 lines more and is what makes overlapping strips agree.
- **Paint body without relief.** This would already close gaps 2-4, at no shading cost: opaque, flat ragged ends, breaks. It fails the boxholder's measure ("ridges with paint height that catch light"), so relief is in the plan. The two fields stay separate, so `relief: 0` gives flat paint.
- **A height field shared across strokes, lit once** (aibrush's model, or lit groups). This would give height on height and scene lamps lighting the paint. Against it: a new layer for every picture that paints, and the demo's picture would stop being a kept tile inside a lit group (`lower.ts:286`), so a frame would re-lower 13,778 strokes three times. The baked relief reaches the stroke look at no extra pass and keeps kept tiles working. The cost is that a stroke does not catch the scene's lamp, and a thick stroke over a thick stroke shows only the top one's relief. Opaque paint mostly covers what is under it, so the second loss is small. Scene lighting goes to the follow-up.
- **A new `oil` brush kind** instead of fields. It would touch every `kind` switch (19 lines across 8 files) for one shader branch. Fields keep the change in 3 files.

## Subplans

None. No sub-question needs its own design step. The follow-up plan (scene-lit relief, pigment mixing, weave, glaze, sweep) is separate, later work.

## Failure modes

> **Critical gap (fixed in the plan):** a `relief` stroke with a gradient paint would bake no colour. The shading multiplies the black coverage stand-in (`shader-bristle.ts:146`, `if (sf(w.st, 23u) <= 0.5) { return vec3f(0.0); }`), and the relief silently does nothing. Fixed by taking the base-colour path for `relief > 0`, which refuses a gradient with a message (`expand.ts:168`).

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| A `lines` bristle stroke changes pixels after the branch lands | Yes: bristle goldens | Branch on word 16 only | Clear (test fails) |
| `relief` set without `body: "paint"` | Planned: validation test | `resolveBrush` refuses, naming the fix | Clear |
| `relief` with a gradient stroke | Planned: validation test | Base-colour path throws (`expand.ts:168`) | Clear |
| The mark box misses a drifted paint-body strip, cutting it at the slot edge | Planned: "every strip inside the mark's box" (existing pattern in the bristle test) | `bristleReach` uses the paint thickness and drift | Silent without the test |
| Strips disagree on `o`: zipper shading | Planned: the shading test samples overlap pixels | Interpolated `o_strip` | Visible in frames |
| Very short paint-body marks (under 2 widths) become square chips or empty strips, since start and end cuts scale with width | Planned: short-mark test; the demo's stars and leaves at 3× | No cut under two widths; 15% cap elsewhere; one-sample contours stay dots | Clear (test) |
| A relief stroke reuses another colour's cached expansion | Planned: cache test | One `bakesColour` predicate for base colour and cache key | Silent without it |
| Strips disagree on `o` under partial pressure | Planned: shading test at pressure 0.5 | `half(p)` per vertex | Visible in frames |
| A paint-body mark under about 2 px per bristle lets the ground through | Planned: opacity test at 8 px | `paintBristles` clamps the count | Clear (test) |
| A bristle stroke of about 100-116 thousand device pixels, which fit before, now fails | No | Existing lowering error naming the call | Clear; accepted |
| Narrow marks (under 8 px) get stripy relief, with furrows closer than about 2 px | Planned: the demo at 3× | Furrow amplitude scales with `width / bristles`; the preset's bristle count is chosen by width in the demo | Visible; judged in the repaint |
| The dotting threshold flags a real piece | Planned: the dotting test on varied and dotted scenes | Gate at ≥ 30 marks and ≥ 2% coverage | Clear (a warning line) |
| A brush field used inside a lit group's material layer | Not needed | The mark draws flat material at its coverage (`lower.ts:260`), as today | Silent by design: documented in the relief fact |

## Agent-flow / user-flow edge cases

**Walk: an agent paints a field of oil marks.**
1. The agent reads `docs/brush-strokes.md` (produced from `facts/brush-strokes.yaml`), sees the `oil` row, and writes `v.curve(pts, false, { stroke: c, weight: 24, brush: "oil", gesture: { pressure: "even", seed } })`.
2. The recorder copies the style. `resolveBrush` (`presets.ts:179-191`) merges and checks the fields.
3. `brushDraw` (`marks.ts:102-124`) expands the stroke. `expand.ts:197` takes the base colour (relief > 0). `gpuMark` boxes it with `bristleReach`.
4. The mark atlas packs it. `strokeWords` writes words 16-17. The `bristles` entry writes paint-body strips, and `runFs` shades them into the slot.
5. The draw composites the slot with the brush opacity (`records.ts:88`, src 4). The picture keeps the tile. The next frame reuses it (`lower.ts:286`, no lit group).
6. `cli run` captures the frame. The faint and dotting checks run (`surface.ts:180`), and the transcript shows the frame.
7. **The way out:** the agent changes `relief` to 0 or `body` to `"lines"`. The picture's deps change its version, and the old tile is dropped by the existing raster cache. No stored state.

Edge cases:
- **Wrong field:** the agent sets `relief` on `wet` or `pencil`. ADDRESSED: `checkField` refuses fields of another kind (`presets.ts:162-164`, `does not apply to a ${kind} brush (fields: …)`).
- **Wrong one of two similar things:** `Material.relief` versus brush `relief`. ADDRESSED: the brush-strokes fact states that the brush field bakes a fixed light and works anywhere, while a lit group's `material.relief` shapes bevel normals under the group's lights. Outside a lit group, `material` does nothing (`core/paint.ts:136`, "How the shape takes light (only inside a lit group)").
- **Stale ref:** none. Brushes are plain data copied at the call (`presets.ts:188`).
- **Two agents on one card:** none. Sketches have no shared state.
- **Hand-edit drift:** `body: "Paint"` is refused by the enum check, which lists the allowed values.
- **Fabricated free-form value:** none. Every value is a closed enum or a checked number range.
- **Validation error UX:** the messages follow the existing pattern ("brush relief needs body: \"paint\"").
- **Partial transition:** none. No stored data changes shape. Old sketches keep `body` absent, so `"lines"` applies.
- **Stored state that never clears:** the dotting warning's once-per-run flag lives in the surface and ends with the run, as `#faint` does.

## NOT in scope

- **Scene-lit relief** (strokes write normals into lit-group material layer 0, so lamps light the paint). Follow-up. It needs a second mark-atlas output, and it makes a lit picture re-lower every frame (`lower.ts:286`).
- **Height on height** (a shared height field that strokes add to, lit once). Follow-up, with the above. Opaque paint mostly hides what is under it.
- **Pigment mixing** (Kubelka-Munk in `wet` and `smudge`). Follow-up. The reference's broken colour comes from side-by-side opaque strokes, not from wet mixing, and the night demo used `color: 0.9` to avoid mixing.
- **Canvas weave** (`v.paper` woven option). Follow-up. Opaque paint hides the ground; weave shows only in breaks.
- **Glaze** (coverage from film thickness). Follow-up. The demo's glow can use `effects.glow` meanwhile.
- **Param sweep** (`run --sweep`, aibrush candidate 3). Not cheap: it needs a params override path in the runner, one render per value, and a labelled sheet writer, about 300 lines with tests. Each recipe variant can still be a cell in a fragment sketch, as `fragments-tea.ts` did.
- **Ink outlines that pick up wet paint** (gap 8). They need wet pickup from a non-smear brush. Out of scope.
- **Chisel angle as a field.** The end slant is fixed with a random sign per stroke. See the open question.
- **The full monotony mirror** (`run --mirror`). Deferred by its own experiment.

## Open design questions

- **API shape: `body` plus `relief`, or `relief` alone implying the paint body?** Lean: both. `relief: 0` with `body: "paint"` is flat opaque paint, which an agent may want for flat colour blocks. One field would do two jobs.
- **Chisel end:** expose `chisel: 0..1` (slant of the cut) now, or keep a fixed random slant? Lean: fixed now. Add a field after the repaint shows a need.
- **Default relief in the `oil` preset:** 0.6 (tuned in chunk 4) or the prototype's 0.85? Lean: the lowest value that still reads as paint at 1:1 in the repaint. aibrush's own default strength is deliberately low ("thin paint barely shows relief, impasto reads").

- **Dotting warning always on or opt-in:** the review asked for a human decision before an always-on aesthetic warning. Lean: always on, as the brief asks. It is gated (≥ 30 marks, ≥ 30% dots, ≥ 2% of the canvas), and the experiment found it silent on every real piece.

## Knowledge audits

No new box-agent concept. canvas-loop sketch guidance is produced from `canvas-loop/facts/` and checked by the docs fidelity pass in `facts/PRODUCE.md`, not by `beebox/src/dev/knowledge-audits.yaml`. The new facts are the `oil` preset row, the `body` and `relief` field rows, and the dotting warning.

## What will hold this after it ships

- The GPU tests in `test/gpu/mark-atlas.oil.gpu.test.ts`: opacity, breaks, ragged end, closed-form shading against `reliefShade`, determinism.
- The shading decision is the pure `h` and shade in `relief.ts`, mirrored in TS. A test compares GPU pixels to it, so a WGSL edit that drifts from the documented model fails.
- The existing bristle goldens hold the `lines` path.
- `dottingWarning` is a pure function with a recorder-level test on a dotted scene (warns) and a varied scene (silent).
- `pnpm --dir canvas-loop run examples:check` covers the `brushes` example with the `oil` option.
- No new test tier and no mock.

## Implementation order

0. **Gate: the boxholder judges the look.** Show `scratch/oil-plan/stroke-compare.png` and `demo-compare.png` (original gestures kept, bristle count by width, tree and quay crops) beside the reference painting, before any tracked code. The bare `oil` preset and a sky crop are first seen in step 4. If the answer is "not paint yet", revise the height model here, in the prototype, where it costs minutes.
1. **Body, first cut** (track 1 chunk): `body` field, validation, record word 16; tiling, full alpha, strand drift, dry-out as breaks. Tests: goldens unchanged, opacity, breaks.
2. **Body ends, pressure, width:** start and end per bristle (strand jitter, slant, capped at 15% of the length, none under two widths), pressure-weighted dry-out, `paintBristles`, `bristleReach`. Tests: ragged end, short marks, every strip inside its box.
3. **Relief** (track 2): `relief.ts` (WGSL and TS), `RUN_FLOATS` 28 with the interpolated `o_strip`, `half(p)` and arc length, `runFs` shading, `bakesColour`, validation. Tests: relief 0 exact, closed-form match (with pressure 0.5 and a bend), top edge brighter than bottom, cache, legacy pixels, determinism.
4. **`oil` preset and repaint:** add the preset; repaint the night demo in `scratch/oil-demo/`; tune the preset defaults from the 1:1 and 3× crops; exhibit; cross-model visual read. The `ACKNOWLEDGEMENTS.md` entry for aibrush lands in this commit.
5. **Docs:** `facts/brush-strokes.yaml` (preset row, field rows, a five-line painting-advice fact from the aibrush survey's points 1-3 and 6, the relief versus `material.relief` sentence); produce the docs; `brushes` example option. Run `pnpm doc-check` from `beebox/`.
6. **Tool fixes** (track 3): resolve the two UNVERIFIED facts; zoom names, faint position, dotting warning with tests; the `facts/perf.yaml` and `facts/brush-strokes.yaml` rows.

Layout: `pnpm --dir beebox layout-check --explain canvas-loop/src/gpu` shows one entry (`renderer.ts`), with every `src/gpu` module as a helper. A new `relief.ts` imported by `shader-mark.ts` is one more helper. `--explain canvas-loop/src/headless/scene` shows `surface.ts` as the entry with `faint.ts` as a helper, so `dotting.ts` imported by `surface.ts` fits the same way.

## Rollout shape

- **Tests first:** each chunk's tests are named above, and a chunk is done when they pass.
- **No data migration.** Fields are optional, and absent means today's behaviour.
- **The boxholder judges the look** from the chunk 4 exhibit before the docs chunk.

## Review

Cross-model plan review, round 1: `codex gpt-6.2-astra` (`--hard`), answer at `scratch/cross-model/oil-paint.r1.md`. Findings and adjudication:

1. **The repaint forced even pressure on every mark**, so the square leaves came from the test, not the brush. Accepted. Re-ran with each area's gesture kept (`demo-out2/`); the repaint step keeps gestures and shows the bare preset; a boxholder gate (step 0) comes before tracked code.
2. **`o = o_strip − u / half` disagrees across strips under pressure.** Accepted and checked against `shader-bristle.ts:66`. Uses `half(p)`, keeps per-bristle terms out of `h`, and the shading test covers pressure 0.5 and a bend. The prototype now passes `half(p)` too.
3. **The expansion cache key leaves the paint out for an untinted brush** (`expand.ts:239-241`), so a relief stroke could reuse another colour, or skip the gradient error. Accepted, verified. One `bakesColour` predicate, plus a cache test.
4. **The proposed tests could pass the defects they target** (opaque ground, no controls, jitter in exact-colour checks, 0.54 px strips at 8 px). Accepted. Transparent target, controls that must fail, jitter 0, both widths, and `paintBristles` to clamp the count by width.
5. **Short marks can produce empty strips.** Accepted. No end cut under two widths; one-sample dots kept; a short-mark test.
6. **Vertex padding floats are compared exactly in the bristle test, and 28 floats lower the longest bristle.** Accepted, verified (`mark-atlas.bristle.gpu.test.ts:133`). `lines` strips keep zeros; `renderer.ts:352` added to the readers; the limit shift accepted with its existing clear error; a legacy-pixels test.
7. **The GPU figure is a lower bound, and the warm-frame claim lacked evidence.** Accepted. The baseline's 39,024 untimed passes are noted; verification adds a second frame and repeated cold runs.
8. **Cut track 3.** Rejected for dotting: the brief asks for it as a small track. Accepted in part: coverage now counts cells, not summed areas, and the faint position is given in picture coordinates, since one peak node can be placed twice. The zoom fix stays (a few lines).

Round 2 (verification, same engine): findings 3 and 4 hold. Partial fixes were completed: each strip corner writes its own sample's values, and the bend test derives `o` from the centre line (2); no end cut under four samples (5); the CPU brush-preparation claim was corrected, and the timing endpoint named (7); `dottingWarning` takes each mark's box (8). The limit shift (6) stays an accepted risk.

## Evidence: the prototype

A prototype ran against a scratch copy of canvas-loop (`scratch/oil-plan/proto/`, with tracked `src/` unchanged). It added a `relief` field to the bristle brush, the paint-body branch in `shader-bristle.ts` and shading in `runFs`, gated by the stroke record's word 16. The sketches are `scratch/oil-plan/current-tea.ts` (today's recipe) and `proto-tea.ts` (one oil stroke each), with shared geometry in `strokes.ts`.

**Stroke close-ups:** `scratch/oil-plan/stroke-compare.png`. Each row shows three panels: aibrush's engine (their flat, round and dry presets, lit), canvas-loop today (the demo's wet body plus bristle texture), and the prototype. Rows are 1:1, 3× and 3× again.

| | aibrush | Today | Prototype |
|---|---|---|---|
| Body | Opaque, heavy edges | Opaque, flat colour | Opaque |
| Strands | Bands with bare gaps | None | Strands that part and close |
| Furrows | Fine furrow lines | Faint lighter streaks | Fine dark furrows |
| Edges | Ridge highlights on the upper-left edges | No light | A lit pile on the upper edge |
| End | Ragged, notched | Round cap | Cut flat and ragged |
| Dry brush | Narrower and sparser, in strands | Dashes and blocks | Breaks into strands that stop short |

Iterations, so the next implementer does not repeat them:
1. **Per-strip rounded ridges:** combed wire. Overlapping strips each showed one half of their profile.
2. **Paper grain on (`grain: 0.35`):** the stroke was see-through. Hence `grain: 0` in the preset.
3. **One height function across the stroke:** the stroke reads as paint.
4. **Drift flat per segment:** a zipper pattern where strips overlap. Hence the interpolated `o_strip`.

**Night-demo repaint with the prototype:** `scratch/oil-plan/demo-compare.png` shows the full frame and 3× crops of the tree and the quay, old and new. Every `paintLayered` call became one prototype oil stroke, with each area's original gesture kept and the bristle count chosen by width. The outlines, wood and lamp stayed as they were. A first repaint (`scratch/oil-plan/demo-out/`) forced `pressure: "even"` on every mark and turned the leaves into square chips. With the leaves' `taper-out` kept (`demo-out2/`), they narrow toward the tip. The counts below are the same for both runs.

| | Demo today | Prototype |
|---|---|---|
| Brushed strokes | 26,580 | 13,778 |
| Draws | 12,897 | 5,338 |
| Render passes | 13,697 | 62 |
| CPU lower (brush prep) | 371 ms (354) | 204 ms (224) |
| Encode | 1,902 ms | 57 ms |
| GPU (timed passes) | 209 ms, with 39,024 passes untimed | 100 ms, all passes timed |
| Brush dab pixels | 337.5 M | 128.0 M |

The demo's GPU figure covers only the timed prefix: the timer ran out of query slots and left 39,024 passes untimed (`scratch/night-demo/r5/transcript.md`, "39024 passes untimed"). So the GPU speed-up is a lower bound, not a ratio. `NOTES.md`'s 375 M dab pixels is wrong; its own transcript says 337.5 M. The passes and encode time fall because the `wet` body was a smear: one compute dispatch and a texture copy per stroke (`smear.ts:82-88`). Bristle strips are batched. So one stroke does replace the two layers. The frame is cheaper in strokes, draws, passes, encode time and timed GPU time. CPU brush preparation is not settled: it was 224 ms in the first prototype run and 563 ms in the gesture-preserving run, against 354 ms for the demo, with the same stroke count. Chunk 4 measures it over three runs. The dab pixels are still about 13× the 10 M per-frame budget. Inside a kept picture that is paid once, as before.

What the repaint shows, and what chunk 4 must fix:
- Strokes read as thick, ridged paint with cut ends.
- With even pressure, short leaf and star marks became square chips. With their own taper they narrow, but the bristle ends are still cut square. Hence no end cut on marks under two widths, and the 15% cap elsewhere.
- The relief at 0.85 is busy on narrow marks.
- Edges stair-step at 3× (1:1 pixels shaded per pixel), which is expected at 3× nearest-neighbour.

Judged against the reference image: the prototype reaches "paint applied" at 1:1. It is busier and more uniformly striped than the reference, whose strokes have fewer, broader ridges.

What the existing pipeline lacks for the rest of the aibrush look: height that persists across strokes, and lighting by the scene. Both are in the follow-up.
