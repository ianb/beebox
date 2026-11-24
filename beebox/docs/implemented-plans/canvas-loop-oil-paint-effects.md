---
title: "canvas-loop: oil paint strokes"
status: implemented
workstream: canvas-brushes
issues: []
---
# canvas-loop: oil paint strokes

This plan lands the round-5 prototype brush as three presets of the `bristle` brush: `oil`, `acrylic` and `gouache`. A stroke drawn with one of them reads as physical paint: an opaque body with displaced-paint rims, irregular grooves, highlights on the crests only, and colour picked up from the stroke under its start. An agent writes `brush: "oil"`.

**Status:** implemented (both tracks, with their docs, and two rounds of cross-model code review). Renders: `scratch/oil-impl/night-oil.png`, `night-acrylic.png`, `night-gouache.png`, `presets-sheet.png`.

**Accepted decisions (boxholder):**

- Pickup takes the latest eligible stroke under a stroke's start. Clips and masks are never sources, and erasers are not tracked.
- The longest bristle stroke falls from 116,509 to 87,382 samples. A longer path fails with the existing "split the path" error.

**Accepted residuals (near nil):** a stroke start within about half a pixel of a curved source's edge can miss it; a nested lit group's emissive replay does no pickup for its own top-level strokes.

**Not done:** the shared height layer, deferred to a later plan.

**Issues addressed:** none. I searched `issues/` (open and closed) for `oil`, `impasto`, `aibrush`, `bristle`, `pickup`, `gouache` and `acrylic`. The hits were unrelated (todo "pickup" items, and closed items that use "oil" or "bristle" in other senses).

## Design

No design section: this changes what a canvas-loop sketch can draw, not what a person meets in the box. The audience is the sketch agent; its interface is the brush docs produced from `canvas-loop/facts/brush-strokes.yaml`.

The success measure is the boxholder's verdict on round 5 (`scratch/oil-plan/round5/final-b.png`): "that is much better! I think we could mostly call this success." The `oil` preset uses the prototype's values, and `final-b.png` is the visual reference for the night demo repainted with it. It cannot be pixel-identical: the port renumbers random channels, and real pickup also takes colour from strokes the prototype's sketch did not register (the ink outlines).

## Smallest fix and budget

**Smallest fix.** Keep the night demo's two-layer recipe (`wet` body plus a `bristle` overlay) and tune it. That was tried and fails: the `wet` body ends round and flat, and the bristle overlay is see-through (`scratch/night-demo/NOTES.md`, gap 4). No parameter adds height, rims or a cut end.

**Chosen design.** Port the round-5 prototype (`scratch/oil-plan/round5/proto/`, diff against tracked source in `round3/proto-vs-tracked.diff` plus `round5/proto-vs-round3.diff`) into tracked code without its variant switches, in two tracks:

1. **The paint body** (a `medium` on the bristle brush, three presets): round 2's opaque body and cut ends, round 3's relief and 4-sample shading, round 5's irregular grooves, and the pickup shading.
2. **Pickup selection** on the CPU, per picture, in lowering.

**Estimate (changed lines, additions plus deletions):**

| Part | Source | Tests |
|---|---|---|
| Types, presets, validation, bristle count by width, reach (`types.ts`, `presets.ts`, `brush-reach.ts`) | 65 | 10 |
| Record words, base colour and cache key (`brush-pack.ts`, `shader-brush.ts`, `expand.ts`) | 30 | — |
| Paint body in the `bristles` entry (`shader-bristle.ts`) | 100 | — |
| Relief, grooves, pickup mask, medium table, `runFs` (`shader-mark.ts`, `mark-atlas.ts`) | 170 | — |
| Pickup index and wiring (new `scene/pickup.ts`, `lower.ts`, `marks.ts`) | 100 | 50 |
| GPU checks (new `test/gpu/mark-atlas.paint.gpu.test.ts`) | — | 140 |
| `brushes` example | 5 | — |
| **Total** | **470** | **210** → **680** |

- Authored docs: about 70 lines (`facts/brush-strokes.yaml`: the three presets, the two fields, the painting-approach fact; an `ACKNOWLEDGEMENTS.md` entry).
- Generated output: about 50 lines (`docs/brush-strokes.md`, one line of `docs/start.md`).
- Total against the 2,000-line rule: about 750. The source is above the boxholder's 300-450 for the brush because the pickup index (about 100) is counted with it; the brush alone is about 370. Not a BIG CHANGE.

**Spread of changed signatures.**
- `BristleBrush` (`src/core/brush/types.ts:72`) gains two optional fields. Optional fields change no existing reader.
- `RUN_FLOATS` (`src/gpu/shader-bristle.ts:10`, `export const RUN_FLOATS = 24;`) becomes 32. Readers, from `grep -rn RUN_FLOATS src test`: `brush-pass.ts:298,314`, `brush-pack.ts:89,138`, `mark-atlas.ts:96`, `renderer.ts:352`, and the bristle test. All read the constant.
- `STROKE_WORDS` (`src/gpu/shader-brush.ts:36`, `export const STROKE_WORDS = 24;`) becomes 25. Readers: `brush-pack.ts:70,108,211,240,259,273`. All read the constant.

## Stated preferences this plan trades against

- **Boxholder, settled:** the brush is the round-5 prototype; three presets of one brush; painting-approach advice in the facts; tool fixes and the shared height layer out of this plan; lean tests. "Keep it minimal and agent-friendly. An agent should mostly write `brush: "oil"`."
- **Boxholder, on size:** the earlier plan had 340 test lines, and the boxholder asked why the plan was so many lines for a brush. Tests here are five checks plus one pure-function test.
- **Principle 8 (one way to do each thing).** Relief also exists as `material.relief` in a lit group. This plan bakes relief with a fixed light into the stroke; scene-lit paint is a later plan (NOT in scope).
- **Principle 3 (validate at boundaries).** `pickup` without a `medium`, and a `medium` with a gradient stroke, are refused when the brush resolves or expands, with a message naming the fix.
- **Determinism** (`canvas-loop/AGENTS.md`: "A re-run reproduces the exact pixels"): every random value hashes the stroke's seed; pickup is a pure function of the recorded scene.
- **Precedent:** the colour-jitter fields bake the colour and refuse a gradient (`src/scene/brush/expand.ts:168`, `"hueJitter and lightJitter need a solid stroke colour, not a gradient"`). The paint body follows the same path.
- **AGPL source.** aibrush is AGPL-3.0. No code is copied; the shader is our own (`research/aibrush/README.md` describes their mechanisms in our words).

## What already exists

- **The `bristles` compute entry** (`src/gpu/shader-bristle.ts:151-189`): one thread per bristle walks the contour's samples and writes runs as mitred strips. `bpoint` (lines 56-70) sets each point's alpha, and `emitRun` (lines 94-142) writes six vertices per segment, with floats 3 and 21-23 zero: `us[t].x, us[t].y, us[t].z, 0.0, 0.0, 0.0`. **Reuse:** the paint body is a branch in these functions, taken only when the record's medium word is above 0. The `lines` path keeps its arithmetic, so the bristle goldens (`test/fixtures/brush-golden/bristles-*.f32.gz`) hold.
- **`runFs`** (`src/gpu/shader-mark.ts:61-74`) box-filters coverage across the strip: `let cov = max(0.0, min(u + 0.5, hw) - max(u - 0.5, -hw));`. **Reuse:** the paint branch adds the height function and shading after it.
- **The stroke record** (`src/gpu/brush-pack.ts:63`): `if (b.kind === "bristle") return [...head, Math.round(b.bristles), b.flow, b.load, b.spread, 0, 0, ...colour];`. Words 16 and 17 are zero for a bristle stroke; the shader reads words 10-15 and 18-23 (`grep -o "sf(w*\.*st, [0-9]*u)" src/gpu/shader-bristle.ts | sort -u`).
- **Baked colour** (`expand.ts:197`): `const base = brush.kind !== "smear" && jitterOf(brush) !== undefined ? baseColour(req.paint, req.colors) : undefined;`, and the cache key leaves the paint out unless tinted (`expand.ts:239-241`). A tinted mark is drawn from its slot's own colour (`src/gpu/records.ts:88`, `src: it.tinted ? 4 : 3`). **Reuse:** one predicate, "bakes its colour" (jitter or a medium), decides both.
- **Bristle reach** (`src/scene/brush-reach.ts:14-19`) bounds a bristle mark's box from `bristles`, `spread` and a drift of 0.12. **Extend:** a paint body drifts up to 0.145, swells 12% at the start, and reaches up to 0.25 width past the path's ends.
- **Lowering** (`src/gpu/lower.ts`): `lower(scene)` walks `scene.children` (line 112); a kept picture's tile lowers `v.children` (line 84); a picture in a lit group lowers them in place (line 297). Every brushed shape goes through `#brushed` (line 248) to `brushDraw` (`src/gpu/marks.ts:118`). **Reuse:** pickup is indexed per children array at those three places.
- **The prototype's pickup choice** (`scratch/oil-plan/round5/pickup.ts`, 56 lines): a 32 px grid of marks in draw order; the latest earlier mark whose centre polyline passes within its half width of the start. It ran in the sketch. **Rebuild** in `scene/pickup.ts` over scene nodes, with a draw ordinal and string cell keys.

## Prior art (external)

- **aibrush** (https://github.com/neokrasav4ik/aibrush, AGPL-3.0). *Adopted (modelled on), ideas only:* strands that share load and lift-off, paint that runs out as breaks rather than a fade, a fixed upper-left light. The landing commit adds an `ACKNOWLEDGEMENTS.md` entry.
- **IMPaSTo** (Baxter, Wendt, Lin, NPAR 2004, https://gamma.cs.unc.edu/IMPASTO/publications/Baxter-IMPaSTo_Print-NPAR04.pdf). *Adopted (modelled on):* the rims come from displaced paint, here as a closed-form profile, not a simulation.
- **Pickup** as in Procreate's Pull and Krita's smudge dulling (`research/oil-stroke-rendering/README.md`, the tools table). *Adapted:* chosen per stroke on the CPU, not by reading the canvas.

## Ontology

- **Bristle brush** (existing, `types.ts:72`, `kind: "bristle"`).
- **`medium`** (new field, `"oil" | "acrylic" | "gouache"`, absent by default): the brush lays one opaque paint body with that medium's rims and sheen. Absent means today's separate bristle lines. It is not a preset name, although each preset sets its own medium.
- **`pickup`** (new field, 0..1): how much of the colour under the stroke's start it drags along.
- **Under colour** (internal): the solid colour of the topmost earlier brushed stroke whose centre line passes within its half width of this stroke's start, in the same picture. Not a field; the renderer chooses it.
- **Medium table** (internal, WGSL): per medium, relief height, rim sharpness and crest highlight strength. Oil: relief 1, soft rims, highlight 0.8 (round 5's values). Acrylic: crisper rims, a low highlight. Gouache: relief near 0, no highlight. Relief is not a public field: it would be a second word beside `material.relief` (`src/core/paint.ts:258`) for a value that the medium already decides.
- **Presets** `oil`, `acrylic`, `gouache` (new): bristle brushes with a medium, `grain: 0`, `flow: 1`, `opacity: 1`, and their own `pickup` and `load` (how fast paint runs out). Oil is the prototype's brush exactly: `bristles: 22, flow: 1, load: 1.4, spread: 0.45, pickup: 0.5` (`scratch/oil-plan/round5/brushwork-tea.ts:97-101`). Acrylic: pickup 0.1, a lower load. Gouache: pickup 0, a higher load. Final acrylic and gouache values come from the preset sheet in chunk 4.
- **Bristle count by width** (internal): a paint body uses `min(bristles, max(3, round(width / 2)))` bristles, `width` in brush space, as the prototype sketch chose them. One function, used by expansion and reach.

## Tracks / scope

### Track 1: the paint body

- **What.** A bristle brush with a `medium` lays the round-5 paint body. In the `bristles` entry: bristles tile the width, grouped in strands of four that drift together; each bristle's paint film runs out with length and breaks in streaks; each bristle starts and ends at its own arc length, so the start swells and the end is cut ragged; run ends are faded by their distance along the strip. In `runFs`: the pixel's position across the stroke `o` and along it `t` (in widths) give one height function for every strip, so overlapping strips agree: a trough, an asymmetric bead along each edge (round 3), irregular grooves and hairlines (round 5), strand ridges, grain and a start blob. Four rotated-grid subsamples shade it with the fixed light, a crest-only highlight and cavity darkening. The colour first gets the round-3 tone field and, when the stroke has an under colour, the round-5 pickup mask.
- **Why.** The boxholder accepted this look (round 5). Each part has its reason in `round3/NOTES.md` ("What changed") and `round5/NOTES.md` ("What changed"): the bead removes the outline look, detail scaled by width makes 10 px dabs read as paint, grooves made irregular remove the combed look.
- **Direction.**
  - `BristleBrush` gains `medium?` and `pickup?`. `KIND_FIELDS.bristle` gains `medium: undefined` (checked as an enum, as `tip` is at `presets.ts:169-171`) and `pickup: UNIT`. `resolveBrush` refuses `pickup` without a medium: `brush pickup needs a medium ("oil", "acrylic" or "gouache")`.
  - Expansion: a bristle brush with a medium bakes its colour (the base-colour path and the cache key), and its `BristleSet.brush` carries the bristle count by width. `bristleReach` takes the paint-body drift, swell and thickness.
  - Record words: 16 the medium (0 none, 1 oil, 2 acrylic, 3 gouache), 17 the pickup amount, 24 the under colour as `0xRRGGBB` (exact in f32, below 2^24). The pickup amount is written as 0 when the stroke has no under colour, so a miss never mixes toward black and a real black hit still does. `STROKE_WORDS` 25.
  - Strip vertices: `RUN_FLOATS` 32. Flat floats 3 (seed, low 24 bits), 21 (medium), 22 (pickup amount), 23 (under colour). Floats 24-27 and 28-31 are two interpolated `vec4f`: the drifted offset, the half width at that sample (device px), the distance along the stroke in stroke widths (`t`, divided in `emitRun` in brush space, so it does not change with the pixel ratio), the film; and the width taper, the distance from the run's end, the stroke width in device px, the bristle count. Each strip corner writes its own sample's values. A `lines` strip writes zero in all of them. The producer (`emitRun`) and the consumer (`runVs`, `runFs`) are changed in one commit with this layout as a comment in both; the prototype read the stroke width from `uc.w` and the end distance from `iw.w`, which move.
  - The prototype's variant switches go: no lip, no 1-sample path, no strand tone or flecks, no debug outputs. Grooves are always the irregular ones.
- **Vocabulary lock-ins.** `medium` with `"oil"`, `"acrylic"`, `"gouache"`; `pickup`; the preset names.
- **One-sample marks.** A contour of one sample stays a stamp dot (`bristleDots`, `mark-atlas.ts:39-52`), flat, with no relief or pickup. Such a one-sample dot comes from a path under about one sample step long (0.75-3 brush units for a bristle brush, `prepare.ts:29`, `Math.max(0.75, Math.min(3, width / 8))`). Documented in the medium fact; accepted.
- **Depends on.**
  - The `lines` path is untouched. Every new branch tests the medium word, and existing strokes write 0 there (`brush-pack.ts:63`). The bristle test compares floats 3 and 21-23 exactly (`test/gpu/mark-atlas.bristle.gpu.test.ts:133`, `const exact = [3, 8, 9, 10, 11, 21, 22, 23].every(…)`), and `stripOf` (lines 95-111) fills floats past 20 with zeros, so a `lines` strip must keep zeros in floats 21-31. The existing test checks it.
  - New random channels must not collide. `rand1(seed, ch, idx)` takes the channel second. Today's channels are 13, 14, 21-24 and `30u + b`, `40u + b`, `60u + b` (up to 123 at 64 bristles). The prototype adds channels 25, 27-29 and 31-33, and per-bristle or per-strand ranges `200u +`, `280u +`, `360u +`, `440u +` and `600u +` (the highest, `440u + b`, reaches 503). Channels 31, 32 and 33 are also `30u + b` for bristles 1, 2 and 3, so those bristles' gap hashes would correlate with their lengths. **Fixed in the port:** the prototype's single channels (25, 27-29, 31-33) move to 700-709.
  - The longest bristle shrinks, for `lines` strokes too: one stride serves both. The per-batch output limit is 64 MiB (`brush-pass.ts:37`); a bristle of n samples needs `(n − 1) × 6 × RUN_FLOATS × 4` bytes (`brush-pack.ts:88-90`). The most samples one bristle can have falls from 116,509 to 87,382. Samples are 0.75-3 brush units apart (`prepare.ts:29`), so the shortest stroke that now fails is about 65,000 brush units long. It fails at lowering with the existing message ("split the path into shorter ones", `brush-pack.ts:96`). Accepted: no sketch draws one stroke that long.
  - Two test helpers hard-code the 24-word stroke record (`test/gpu/mark-atlas.bristle.gpu.test.ts:275`, `test/gpu/brush-pass.gpu.test.ts:434`, `4 + 16 + 24`); they move to the constants. The golden comparison checks floats 3 and 21-23 exactly (line 133); it extends to 24-31, so a `lines` strip with garbage in the new floats fails.
  - A gradient stroke with a medium would bake no colour: the shader multiplies the black coverage stand-in (`shader-bristle.ts:146`, `if (sf(w.st, 23u) <= 0.5) { return vec3f(0.0); }`). Taking the base-colour path refuses it (`expand.ts:168`), with the message generalised to name the medium.
- **First implementation chunk.** Types, presets, validation, record words, `RUN_FLOATS` 32 with zeros for `lines`, the paint branch in both shaders, bakes-colour, reach. Tests: the bristle goldens unchanged; opacity; the rim profile; the presets differ.

### Track 2: pickup selection

- **What.** Lowering chooses each paint-body stroke's under colour as it lowers the stroke, in draw order. Each scope (the top level, each kept picture's tile, a picture in a lit group) gets a fresh pickup index in `Here`. In `#brushed`, before `brushDraw`: a stroke with `pickup > 0` asks the index for the latest source whose centre line passes within that source's half width of the stroke's first point; then the stroke is added as a source if it is paint. Positions are device pixels under `here.matrix`, so transforms and repeated occurrences of one `ShapeNode` are handled by the walk itself. Lowering is deterministic, so every tile of a picture makes the same choices.
- **Sources** are brushed strokes that leave paint of their own colour: weight above 0, a solid `stroke` colour with alpha above 0, not a smear, `n.style.erase` false, brush opacity and (for stamp and bristle) flow above 0, and not inside a clip node, a mask, a group with a `clip` option or a group with opacity 0 (a flag in `Here`, set false there and inherited). Flat fills, backgrounds, text and images are not sources. The test is the centre polyline at full half width; a tapered or dry end can count where little paint lies. Closed contours include their closing edge; a one-point contour tests its point.
- **What "under" means.** Pickup is the latest *eligible* brushed stroke under the start, in draw order. It does not model visibility: an eraser does not remove an earlier source, and a visible stroke inside a clip is not a source. This is the boxholder's rule ("the colour of the topmost earlier stroke under the stroke's start") with its exclusions stated in the pickup fact. One drawing has one under colour, taken at its first contour's first point, which all its contours share.
- **Scope.** A pickup index is made fresh, with sources allowed, at `lower(scene)` and at each picture tile's lowering, whatever `Here` the caller had. Lowering a tile walks every child of the picture through `#brushed` whatever the tile's window (visibility is checked inside `brushDraw`), and the index step comes before that check, so every tile makes the same choices. Every picture starts its own index wherever it is lowered: as a kept tile, or in place inside a lit group (`lower.ts:286`). A lit group's colour pass keeps pickup; its material layers get none (`Here.pickup` undefined), since a mark there draws flat material whatever its colour. (Changed after code review round 1: the first version turned pickup off in lit groups, so one picture picked up differently placed in a lit group and in a nested group's emissive replay.) Residual: a nested lit group's emissive replay lowers its own top-level strokes under the outer material pass, so they pick up nothing there while its colour pass picks up; accepted as a near-nil case.
- **Why.** The boxholder: real code chooses pickup "in the renderer, deterministically: the colour of the topmost earlier stroke under the stroke's start, chosen on the CPU per picture". Choosing it during the lowering walk keys it by draw occurrence, not by node object: the recorder can put one `ShapeNode` in two places (`src/scene/recorder/children.ts:69`, `a.out.push(x);` pushes the drawing value it is given, so one value placed twice is one node), and a `Map<ShapeNode, …>` would give both the same colour.
- **Direction.**
  - New `src/scene/pickup.ts`: `class PickupIndex { add(source): void; under(point): number | undefined }`. `add` only queues the source (its geometry, matrix, half width, colour) with the next draw ordinal. Every `under` call first flattens the queued sources (`geomContours`) into a 32 px grid; a source whose box spans more than 64 cells goes into a broad list instead, so a huge stroke costs one entry, not millions of cells. A query takes the highest ordinal that hits among the point's cell and the broad list (broad sources rejected by their box first). A scope with no pickup stroke never flattens anything.
  - `Here` gains `pickup: PickupIndex | undefined` and `source: boolean`. `#brushed` passes the under colour to `brushDraw`, which passes it in the `ExpandRequest`; it is part of the expansion cache key and of `Prepared`; `strokeWords` writes it.
- **Vocabulary lock-ins.** None public.
- **Depends on.**
  - Every brushed stroke goes through `#brushed` (`lower.ts:248-251`), in draw order within its job; `at` composes `here.matrix` (`lower.ts:146`); a clip and a mask lower their children under new `Here` values (`lower.ts:151-162`), where the flag is set.
  - A kept picture's tile is lowered only when drawn afresh (`src/gpu/place-pictures.ts:142-145`: `const kept = this.#rasters.kept(v, key); if (kept !== undefined) { … return {…} }` before `this.#lower(v, a)`), so the pickup cost is paid once per kept tile. Top-level strokes pay it every frame, and only when some stroke asks for pickup.
  - Cost: the prototype's choice took 21-24 ms for 13,778 marks with string keys (`round5/bench-pickup.txt`). Chunk 3 measures the renderer's version on the night demo, flattening included. (Measured: on the night demo, 12,838 strokes, cold CPU lowering is 256-258 ms with `oil` against 200-229 ms with `gouache`, which asks for no pickup, over three runs each; offline, the index's flush and queries take 33-47 ms and finding the starts 2-3 ms. Sources are flattened every half of their half width.)
- **First implementation chunk.** `PickupIndex` with a pure-function test (add broad red, query, add local blue, query, add broad green, query: red, blue, green; no hit gives none; a closed contour's closing edge counts); the lowering wiring and source flag; the pickup GPU check.

### Verification

1. **Goldens.** `test/gpu/mark-atlas.bristle.gpu.test.ts` and `brush-pass.gpu.test.ts` pass unchanged.
2. **New GPU checks** (`test/gpu/mark-atlas.paint.gpu.test.ts`), each on a transparent target, with even pressure and a fixed seed, each with a control that must fail it:
   - **Opacity:** a 300 px `oil` stroke, weight 24. Between 20% and 50% of its length (away from the loaded start and the cut end), in the inner 80% of the width, at least 99% of pixels have alpha ≥ 230. (Implementation finding: neighbouring strips meet in faint seams down to alpha 234, in the prototype too; the ground does not show through.) Control: the `bristle` preset fails.
   - **Rim profile:** a horizontal `oil` stroke, light from the upper left. The three outermost rows on top (the rim's outer face, toward the light) are lighter than the middle by at least 12 levels, and the three outermost rows at the bottom darker by at least 12. (Implementation finding: the inner slope of each bead faces the other way, so a band one row further in measures the opposite.) Control: the same stroke in `gouache` fails (its relief is near 0; its tone field alone moves the bands by less).
   - **Pickup:** a red `bristle` slab, then a blue `bristle` slab inside a clip that hides it, then a yellow `oil` stroke starting on both. The first width of the yellow stroke is redder than the same stroke with `pickup: 0`, and two renders give the same bytes. Control: the yellow stroke drawn first (no earlier source) shows no shift. A black slab in place of the red one darkens the start: a black hit is not a miss.
   - **Presets differ:** the same long neutral stroke in `oil`, `acrylic`, `gouache`. Each pair differs in more than 20% of covered pixels; the brightest pixel is brightest in oil and darkest in gouache; the last third of the acrylic stroke has less coverage than oil's (it runs dry sooner). Control: `oil` against `oil` fails the first check.
3. **Visual checks** (`scratch/oil-impl/`): the night demo repainted with the real API, `scratch/oil-plan/round5/canal-ref-approach-tea.ts` adapted, once per preset (`night-oil.png`, `night-acrylic.png`, `night-gouache.png`); `night-oil.png` compared with `round5/final-b.png`. A preset sheet with the same dabs and long strokes in each preset at 1:1 and 4× (`presets-sheet.png`).
4. **Checks per commit:** the canvas-loop suite (GPU tests through `bin/with-gpu`), `examples:check`, the facts, coverage and citations tests, lint and typecheck; from `beebox/`: `pnpm typecheck`, `layout-check`, `doc-check`. `docs/start.md` stays at or below 15,000 characters.

## Could this be simpler?

- **Simplest version: relief without pickup or the medium table**, one `oil` preset. This is round 3. The boxholder chose round 5 over it and asked for three media. Pickup is one CPU module and a 12-line mask; the medium table is two numbers per medium.
- **Per-preset fields instead of a medium** (`rim`, `gloss` as public fields). Five new fields for one brush, against the boxholder's "minimal and agent-friendly". Rim sharpness and sheen are what distinguish the media, so the medium carries them.
- **Pickup in the sketch**, as the prototype did. Every sketch would need the grid and the bookkeeping, and the docs would teach it. The boxholder settled that the renderer chooses it.
- **A new brush kind.** It would touch every `kind` switch for one shader branch; fields keep the change in the bristle path.

## Subplans

None. No sub-question needs its own design step.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| A `lines` bristle stroke changes after the branch lands | Yes: bristle goldens | Branch on the medium word only | Clear |
| `pickup` set without a medium | Validation in the recorder test | `resolveBrush` refuses, naming the media | Clear |
| A medium with a gradient stroke | No | Base-colour path throws, naming the medium | Clear |
| A paint-body stroke reuses another colour's or another under colour's cached expansion | No (structural: one predicate builds both the base colour and the key) | Paint and under colour in the key | Silent without the predicate |
| The mark box misses a drifted, swollen or extended strip | Existing pattern: every strip inside the mark's box (bristle test) | `bristleReach` paint branch | Visible as a cut edge |
| Pickup picks a different stroke on a re-run | Pickup check: two renders, same bytes | Deterministic lowering walk | Clear |
| Pickup takes a stroke that leaves no paint (clipped, transparent, zero flow, zero weight) | Pickup check: the clipped blue slab | Source rules exclude them | Silent without the rule |
| Pickup takes a colour an eraser removed, or skips a visible stroke inside a clip | No | None; documented in the pickup fact | Visible; accepted |
| A tile lowers with a different index state and a stroke crossing two tiles picks two colours | No | Fresh index per tile, built before the visibility check | Visible as a seam |
| A stroke with no under colour mixes toward black | Pickup check: the black slab against no slab | Pickup amount written as 0 on a miss | Silent without it |
| A huge source makes the grid insert millions of cells | `PickupIndex` test: a huge source is found | Over 64 cells: the direct-test list | Slow, not wrong |
| A pickup source's dry or tapered end counts where little paint lies | No | None; documented | Visible; accepted |
| A bristle of 87,383-116,509 samples (about 65,000-350,000 brush units), which fit before, fails | No | Existing lowering error naming the call | Clear; accepted |
| Pickup of dark into a light stroke reads as a soft, out-of-focus start (`round5/NOTES.md`, "Weak spots") | No | None; `pickup` lowers it | Visible; accepted |

## Agent-flow / user-flow edge cases

**Walk: an agent paints a field of oil dabs.**
1. The agent reads `docs/brush-strokes.md`, sees the `oil` row and the painting-approach fact, and writes `v.curve(pts, false, { stroke: c, weight: 14, brush: "oil", gesture: { seed } })`.
2. The recorder resolves the brush (`presets.ts:179-191`): the `oil` preset with its medium, pickup and load.
3. Lowering: `#brushed` asks the scope's `PickupIndex` for the under colour, then adds the stroke as a source; it passes the colour to `brushDraw`; expansion bakes the colour, sets the bristle count by width, and keys the cache on the paint and under colour.
4. The mark atlas packs it; `strokeWords` writes words 16, 17 and 24; the `bristles` entry writes paint strips; `runFs` shades them into the slot.
5. The draw composites the slot with the brush opacity (`records.ts:88`, src 4). The kept picture reuses its tile next frame.
6. **The way out:** the agent sets `brush: "bristle"`, or `{ preset: "oil", pickup: 0 }`. The picture's version changes, the old tile is dropped by the raster cache, No stored state: the pickup index lives for one lowering.

Edge cases:
- **Wrong field:** `medium` on `wet` or `pencil`. ADDRESSED: `checkField` refuses fields of another kind (`presets.ts:162-164`).
- **Wrong one of two similar things:** a paint medium's built-in relief against `material.relief`. ADDRESSED: the medium fact says the brush bakes a fixed light and works anywhere; `material` works only in a lit group (`src/core/paint.ts:136`). No brush field is named `relief`.
- **Pickup expected from a flat fill:** ADDRESSED in the pickup fact: only brushed strokes are sources, so an underpainting meant to be picked up is painted with a brush.
- **Stale ref, two agents, partial transition:** none. Brushes are plain data copied at the call (`presets.ts:188`); old sketches have no medium.
- **Hand-edit drift:** `medium: "Oil"` is refused by the enum check, which lists the values.
- **Fabricated free-form value:** none; every value is an enum or a checked range.
- **Stored state that never clears:** none; the pickup index is made per scope per lowering.

## NOT in scope

- **Tool fixes** (a dotting warning, the faint-mark warning's position, `cli zoom` naming each crop by its rectangle). A separate follow-up; filed as one issue.
- **The shared height layer** (strokes write colour and height to one layer, lit once: overlap lines, height on height). A later plan; `research/oil-stroke-rendering/README.md` has the design.
- **Strand tone and dry flecks.** Tried in round 5 and dropped: invisible at 1:1 (`round5/NOTES.md`, "What changed" 3).
- **Scene-lit paint, pigment mixing, canvas weave, glaze, a parameter sweep.** Later work, as before.
- **Pickup from flat fills, images or several colours.** One colour from one point, as the prototype.

## Open design questions

- **Gouache pickup:** 0 (flat opaque shapes) or a little (gouache re-wets)? Lean 0; the preset sheet decides.

## Knowledge audits

No new box-agent concept. canvas-loop guidance is produced from `canvas-loop/facts/` and checked by the fidelity pass in `facts/PRODUCE.md`.

## What will hold this after it ships

- The four GPU checks above, each with a control that fails.
- `PickupIndex` is a pure data structure with a unit test.
- The bristle goldens hold the `lines` path.
- `examples:check` runs the `brushes` example with the presets.
- No new test tier, no mock.

## Implementation order

1. **Track 1 code:** fields, presets, validation, record, both shaders, bakes-colour, reach; opacity, rim, presets-differ checks. Commit.
2. **Track 1 docs:** `facts/brush-strokes.yaml` (preset rows, field rows, one line per medium on how painters use it, the painting-approach fact from `round5/NOTES.md`), produce the docs, the `brushes` example's presets, `ACKNOWLEDGEMENTS.md`. Commit.
3. **Track 2 code:** `pickup.ts`, the lowering wiring and source flag, the cache key; the unit test and the pickup check; the pickup cost on the night demo. Commit.
4. **Track 2 docs and tuning:** the pickup fact; the preset sheet (with one swatch at the default `taper` pressure, to judge the plain `brush: "oil"` call) and the three night renders; tune the acrylic and gouache values. Commit.

Layout (implementation finding): a second entry in `src/scene/brush` made `expand.ts` and `prepare.ts` a unit that would need its own directory. So `pickup.ts` lives in `src/scene/` (a flat directory of entries), and `geomContours` moves from `src/scene/brush/contours.ts` to `src/scene/geom-contours.ts`, which both `expand.ts` and `pickup.ts` import.

## Rollout shape

- Tests first per chunk, as named above.
- No data migration: the fields are optional, and absent means today's behaviour.
- The boxholder judges the three presets from the renders in `scratch/oil-impl/`.

## Evidence: the prototype

- **Round 3** (`scratch/oil-plan/round3/NOTES.md`): the displaced-paint height profile, detail that scales with mark width, 4-sample shading, crest-only highlights. Cost on the night demo (13,778 strokes): mark-atlas strips 144-147 ms GPU per cold picture, paid once while the picture is kept.
- **Round 5** (`scratch/oil-plan/round5/NOTES.md`): irregular grooves, pickup at 0.5, and the repaint in the reference's manner. Pickup and grooves add about 5 ms to the strip pass; the CPU choice about 22 ms per cold picture. The painting approach (dark underpainting with gaps, slabs then dabs, dark accents, rare thin long strokes) gave the largest visible gain.
- **Verdict:** `round5/final-b.png`, "that is much better! I think we could mostly call this success."

## Review

Cross-model plan review, round 1: `codex gpt-6.2-sol`, answer at `scratch/cross-model/oil-r5-plan.r1.md`. Adjudication:

1. **Pickup could take a stroke that left no paint** (clipped, erased, transparent). Accepted: the source rules in track 2, and the pickup check uses a clipped slab.
2. **A `ShapeNode` can occur twice, so a node-keyed map gives both occurrences one colour.** Accepted, verified (`children.ts:69`). Pickup is chosen during the lowering walk, per occurrence; the per-children cache is gone.
3. **"Reproduce `final-b.png`" overstated.** Accepted: oil uses the prototype's values; `final-b.png` is a visual reference.
4. **A miss would mix toward black; the vertex layout moves fields the prototype read elsewhere.** Accepted: pickup written as 0 on a miss; producer and consumer change together.
5. **Unbounded grid insertion for a huge source.** Accepted: the over-64-cells list.
6. **The stride lowers the `lines` limit too; the device-pixel range was wrong; two test helpers hard-code 24 words; the golden comparison stops at float 23.** Accepted. The limit is restated in samples and accepted as a risk; helpers use the constants; the comparison extends to 31.
7. **One-sample marks stay flat dots; source hit tests must honour closed contours.** Accepted: the dot fallback is documented; closed contours and one-point contours are handled.
8. **The checks could fail the prototype or miss acrylic.** Accepted: even pressure away from the ends, minimum band differences, and acrylic must run dry sooner than oil.
9. **Cut the public `medium` and `relief` fields.** Accepted for `relief`: it moves into the medium table, so the bristle brush gains two fields. Rejected for `medium`: presets are plain data validated per field (`presets.ts:149`), so a preset's medium must be a field, and `{ preset: "oil", pickup: 0 }` is how an agent changes one value.

Round 2 (`codex gpt-6.2-sol`, `scratch/cross-model/oil-r5-plan.r2.md`) confirmed fixes 2-9 and raised seven findings, all accepted:
1. The source rules did not match "visible": they skip a visible clipped stroke and keep an erased one. Decided without a gate, since the boxholder's rule names the topmost earlier stroke: pickup is the latest eligible brushed stroke, and the exclusions are documented.
2. One width slot served both `t` (brush space) and the groove count (device px). `t` is now divided in `emitRun`.
3. Lit-group replays would reuse one index across passes, and a tile inherited its caller's flags. Pickup is off in lit groups; each tile starts a fresh index.
4. Zero flow, zero weight, group clips and an erased shape with effects slipped past the source rules. Added.
5. The default `taper` pressure was never judged. A default-pressure swatch joins the preset sheet.
6. `PickupIndex` ordering across the grid and the broad list was undefined. One ordinal, flushed on every query, with a test of the order.
7. A multi-contour drawing has one under colour, documented.

## Code review

Cross-model code review, round 1: `codex gpt-6.2-sol`, `scratch/cross-model/oil-r5-impl.r1.md`, on the diff from the plan commit. Adjudication:
1. **Pickup skips a visible clipped stroke and keeps an erased one.** Rejected: the plan's decided rule (latest eligible stroke), documented in the pickup fact. Left to the boxholder as a residual.
2. **Pickup differed for one picture placed in a lit group.** Accepted: every picture starts its own index wherever it is lowered; lit groups keep pickup in their colour pass; material layers get none.
3. **A mirroring transform made overlapping strips reconstruct different positions across.** Accepted: the offset is mirrored with the transform (`cornerAt`); checked on a mirrored stroke at 3×.
4. **Acrylic's narrower rim had no effect below about 22 px**, where the one-pixel floor won. Accepted: the medium's rim factor scales the floor too.
5. **A source translated near 2^58 px could hang the grid insertion.** Accepted: sources with cell numbers past 2^30 go to the broad list.
6. **Tiny curved sources flattened coarser than their half width could be missed.** Accepted: the flattening step has a floor of half a pixel instead of two.

Round 2 (`codex gpt-6.2-sol`, `scratch/cross-model/oil-r5-impl.r2.md`) confirmed fixes 2-6 by tracing them, and raised four findings:
1. **A start within about half a pixel of a curved source's edge can miss it** (the index flattens every half of the half width; brush preparation flattens finer), and a tiny source can hit at 2× and miss at 1×. Accepted as a residual: sharing preparation's 0.5-unit flattening brings back most of the 100 ms the coarse step removed, for a difference only at the edge.
2. **The swollen start was in the strip geometry but not in the shading offset**, so strips disagreed slightly over the first third of a width. Accepted: `cornerAt` writes the swollen offset (one shared `swellAt`). The look change is under 0.02 of the width.
3. **A turned kept picture turns its baked light.** Accepted as a docs clarification in the paint-limits fact.
4. **`spread` does nothing on a paint body.** Accepted as a docs clarification in the field table.

