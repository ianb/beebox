# Technique decisions

A study asks a question. A technique is something another drawing might use.
One study can keep the geometry and reject the shading. The decisions below
are the agent's working synthesis, scoped to the uses named here.

Search with `rg 'tech:.*:uninvestigated' research`, `rg 'tech:.*:discarded' research`
or `rg 'credit:100style' research`. Run `node research/check.mjs` for counts
and broken references. A tag is a current assessment, not a publication clearance.

## Keeping the record

- Before trying a technique, give it one stable, lower-case name and a row
  in the relevant section below. Start at **uninvestigated**. Include the
  question or prediction and a credit even when the source is our own work.
- Change the tag in place. Use **testing** for a trial awaiting evidence,
  **adopted** for a repeatable choice within a named scope, **discarded**
  when a comparison rules it out for that use, and **parked** for a deliberate
  pause with a condition for retrying. Keep rejected rows searchable.
- Link the test, code or decision. Record measurements and earlier outcomes
  in [the log](../EXPERIMENTS.md). Preserve the earlier reason there when
  reversing a decision. Record subjective judgments separately.
- Give each source one entry in [Credits](credits.md). Distinguish an idea
  from code, a tool, data, generated imagery or an asset actually reused.
  Record author, URL, version or clip, modifications, terms and uncertainties
  where applicable. Carry required credits into the distributing artifact.
  Keep prompts, inputs and specific output filenames in the local study README
  when they are private. A missing credit is a gap to resolve before sharing.

## Depth and clothes

| Technique | Decision or next test | Origin |
| --- | --- | --- |
| `tech:spatial-reach:adopted` | [Two links and a bend guide](../src/core/body.ts) preserve lengths. The [D1](depth.md#d1) comparison against a planar drawing is still open. | `credit:dapple` |
| `tech:visible-inks:adopted` | [Project labeled triangles](../src/core/silhouette.ts) to settle crossings before painting. Useful for overlaps, insufficient for a readable end-on pose. | `credit:dapple` |
| `tech:cloth-profile:adopted` | [D4b](depth.md#d4b) widens a garment around the moving leg. Keep the material rows stable when attaching a pattern. | `credit:dapple` |
| `tech:panel-containment:adopted` | [D4d](depth.md#d4d) encloses a bent limb with overlapping panels. Compare covered pixels with and without skin, including mirrored poses. | `credit:dapple` |
| `tech:uniform-elbow-expansion:discarded` | [D4e](depth.md#d4e) inflated the sleeve. Keep a coverage layer under an asymmetric cut instead. | `credit:dapple` |
| `tech:laundry-shear:discarded` | [D4c](depth.md#d4c) did not convey pinned fabric convincingly. Try independent corners and tension before revisiting. | `credit:dapple` |
| `tech:rooted-hair:discarded` | [D5b](depth.md#d5b) Group neighboring curves into larger shapes and anchor them along the hairline. | `credit:dapple` |
| `tech:shared-hair-guides:adopted` | [D5b](depth.md#d5b) For long illustrated hair, fill across neighboring guides and taper at the tips. | `credit:hair-volume` `credit:hair-wind` `credit:hair-drawing` |
| `tech:hair-gust:testing` | [D5b](depth.md#d5b) Separate wind onset from wave travel. Compare the first half second with the slower fall. | `credit:hair-wind` `credit:dapple` |
| `tech:hair-depth:testing` | [D5b](depth.md#d5b) Separate near and far paths work in profile. Test a change in draw order behind the shoulder. | `credit:dapple` `credit:hair-wind` |
| `tech:fixed-guide:adopted` | [D5b](depth.md#d5b) Use [traceGuide](../docs/helpers.md#fixed-length-guides-for-hair-and-ribbons) for fixed-length paths with authored headings. | `credit:dapple` |
| `tech:hair-turn:testing` | [D5b](depth.md#d5b) Test the delayed response on tied hair after a stop. Check overlaps in color at intermediate angles. | `credit:dapple` |
| `tech:scaled-crown:discarded` | [D5b](depth.md#d5b) For turns, wrap the outer guides around the head and check the projected hairline against facial landmarks. | `credit:dapple` |
| `tech:temple-reference:testing` | [D5b](depth.md#d5b) Redraw the part and temple curl from a generated close-up. Check the join during a tilt. | `credit:night-tide-reference` |
| `tech:jaw-following-wrap:parked` | [D4f](depth.md#d4f) Local overlap bug. Reopen if jaw contact fails in a second drawing. | `credit:dapple` |
| `tech:face-light-shape:parked` | [D4f](depth.md#d4f) Local shading bug. Reopen if a different portrait shows the same accidental beard. | `credit:dapple` |
| `tech:swept-sleeve:testing` | [D4f](depth.md#d4f) compares a fitted tube with extra material below the elbow. Judge the moving contour and cuff from several directions. | `credit:dapple` |
| `tech:retracting-wing:discarded` | [D4f](depth.md#d4f) Scaling an open wing onto a painted folded wing makes the tips disappear into the bird. | `credit:dapple` |
| `tech:folding-feather-fan:testing` | [D4f](depth.md#d4f) The same feathers persist through the fold. Check their overlap from another angle. | `credit:wingfold` `credit:perching` |
| `tech:wing-stroke-delay:testing` | [D4f](depth.md#d4f) Bank and delayed tips still leave a hinged stroke. Compare against a falcon in profile. | `credit:perching` `credit:dapple` |
| `tech:pose-space-corrections:uninvestigated` | [D3](depth.md#d3) interpolate artist-drawn corrections near a difficult pose. A procedural bend function alone does not test this. | `credit:psd` |
| `tech:rigid-patch:uninvestigated` | Compare an as-rigid-as-possible elbow patch with a local correction on the same bend. | `credit:arap` |
| `tech:collar-contact:testing` | [Contact](../EXPERIMENTS.md#2026-12-19--estuary) Project contact after the last length pass. Check both node penetration and stretch before judging the painted outline. | `credit:pbd` `credit:dapple` |
| `tech:turn-contour:testing` | [Turning](../EXPERIMENTS.md#2026-12-19--estuary-staging) Clip facial features to one changing outline. Check both turn directions through the in-between poses. | `credit:dapple` |
| `tech:shared-action:testing` | [Staging](../EXPERIMENTS.md#2026-12-19--estuary-staging) Share a moving target across gaze, reach and contact. Check the silhouette of the gesture in each style. | `credit:dapple` |
| `tech:river-flight:testing` | Can a moving camera hold a continuous articulated figure through submersion, coils and a close pass? | `credit:dapple` `credit:three` |
| `tech:tree-portraits:testing` | Choose a branching habit from the inventory label and seed variation by location. Compare neighbors at a common scale, then check the map. | `credit:east-shore` |
| `tech:paired-seasons:testing` | Align the same months across years. Show both counts and rates when the population changes. | `credit:two-winters` |
| `tech:music-anchors:testing` | [MV1](music-visuals.md) Compare sustained changes at candidate downbeats with simple peak snapping. | `credit:music-timing` `credit:music-recordings` |
| `tech:live-pulse:testing` | [MV2](music-visuals.md) Separate pulse availability from forecast agreement. | `credit:music-timing` `credit:music-recordings` |
| `tech:branching-energy:testing` | Show population shares before offering paths through individual cases. Change narrators when absorption ends an individual journey. | `credit:photon` |
| `tech:witness:testing` | [S1–S2](storytelling.md) Let a narrator describe what reached a witness. Leave the interpretation to that witness. | `credit:story-craft` |
| `tech:audience-model:testing` | [S4](audience.md) Track what a reader can infer at each stop, then compare predictions with an unprompted reading. | `credit:story-craft` |
| `tech:scale-models:testing` | [S3](storytelling.md) Carry one familiar measure through a change of scale and offer a reversible zoom. | `credit:scale-models` `credit:photon` |
| `tech:swimming-wave:testing` | [Swimming](../EXPERIMENTS.md#2026-12-19--estuary) Hold the nose path and fin beats fixed while comparing a traveling bend with simultaneous motion. | `credit:dapple` |
| `tech:cloth-constraints:uninvestigated` | Compare a 3D chain with iterative constraints against the authored scarf. | `credit:pbd` |
| `tech:bulk-wasm:parked` | [D6](depth.md#d6) needs a measured bottleneck in an actual scene before another port. | `credit:dapple` |

## Acting and making pictures

| Technique | Decision or next test | Origin |
| --- | --- | --- |
| `tech:decoded-gait:adopted` | Compare ground contact with decoded source motion before judging the costume. [M2](motion.md#m2) still asks how far a blend can go. | `credit:cmu` `credit:100style` |
| `tech:sampled-stride:adopted` | Use the [three resampled cycles](../src/core/movements.ts) with their unequal step durations. | `credit:100style` |
| `tech:landing-prediction:adopted` | [Landing preparation](../src/core/landing.ts) can precede contact. [M3](motion.md#m3) still needs a moving destination. | `credit:dapple` |
| `tech:authored-mouth-cues:adopted` | [D5a](depth.md#d5a) uses the audio clock for both ink and pixel mouths. Each new reading needs alignment. | `credit:portraits` |
| `tech:paper-cutout:adopted` | [Pack and align drawings](../for-agents/hand-drawn-animation.md). The full animation test still needs a cleared drawing. | `credit:rumpus` |
| `tech:generated-pose-guide:uninvestigated` | [R1](process.md#r1) isolate the benefit of a generated correction on the same pose and rig. | `credit:controlnet` `credit:generated` |
| `tech:screen-print:adopted` | [Print presets](../docs/print-styles.md) work as a starting treatment. [R5](process.md#r5) asks how much texture a whole scene tolerates. | `credit:dapple` `credit:generated` |
| `tech:contact-measurement:testing` | [R3](process.md#r3) found a small slide, but geometry alone missed an invisible hand. Keep the rendered strip. | `credit:dapple` |
| `tech:matched-sheets:adopted` | Hold framing and sample times constant across alternatives. Compare the full-speed loop as well. | `credit:tufte` |

## Pixels and places

| Technique | Decision or next test | Origin |
| --- | --- | --- |
| `tech:direct-downsampling:discarded` | For the smallest tea sprites, shrinking detailed art lost openings. [P1](pixels.md#p1) still needs a fixed-design control. | `credit:generated` |
| `tech:pixel-facing:adopted` | [Directional palette lighting](../docs/pixel-art.md#light-a-pixel-surface) lets the glint move independently of the motif. Material recognition remains open. | `credit:pixelcore` `credit:dapple` |
| `tech:procedural-botany:testing` | [E2](places.md#e2) Keep the scaffold independent of foliage. Compare the same branch pattern at several scales. | `credit:emberwick` |
| `tech:environment-layering:uninvestigated` | [E3](places.md#e3) test whether a moving figure stays legible across a densely planted screen. | `credit:tufte` `credit:emberwick` |
| `tech:building-families:uninvestigated` | [E4](places.md#e4) compare related buildings with independently drawn silhouettes. | `credit:hietala` |
