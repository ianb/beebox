# Depth without a paper doll

Study names and paths marked local refer to an optional experiments
workspace. Use the test descriptions to build new examples in a fresh
checkout. The [measurement log](../EXPERIMENTS.md) records the results.


[Queue](README.md) · [Original brief](../history/2026-12-17-illustration/2026-12-17-original-brief.md)
· [Spatial rig proposal](../history/2026-12-17-illustration/2026-12-17-motion.md)

**Goal.** A drawing can turn, bend, cross itself and carry weight while
retaining the artist's choices about outline and detail.

## What to reuse

The original ten steps have different amounts of evidence. These are
starting points for comparison, with the agent's suggested disposition.

| Brief | Current evidence | Remaining question |
| --- | --- | --- |
| 1–2 · audit, transforms and angles | [Degrees at the interface](../src/core/angles.ts), [body projection](../src/core/body.ts), Three.js studies (local figure-study/README.md). [WASM measurements](../EXPERIMENTS.md#rustwasm-geometry) concerned strokes. | Profile a real workload before opening D6. |
| 3–5 · ordering, foreshortening, bend guides | [Visible material grid](../src/core/silhouette.ts), spatial reach and planar [attachments](../src/core/rig.ts). | D1 tests a crossing inside a single prop. D2 tests continuity. |
| 6 · cloth | Hip and coat studies (local figure-study/README.md) deform geometry from the pose. | D4 tests free motion and contact. |
| 7 · view swaps | Courier portrait (local figure-study/portrait.js) coordinates features over a limited turn. | D5 tests the missing angles and reversals. |
| 8–9 · skinning and corrective poses | Arm surfaces (local figure-study/anatomy.js) and whole body (local figure-study/whole-body.js) build contours from the pose. | D3 and [R1](process.md#r1) test alternatives on the same difficult bend. |
| 10 · captured movement | CMU and wearable studies (local figure-study/README.md) and [reusable cycles](../src/core/movements.ts). | [M2](motion.md#m2) tests which variation matters. A new file format needs a specific missing performance. |

## D1

**Ready · Reach toward the viewer.** Predict that a spatial arm helps
most when the wrist barely moves on screen and the elbow passes the torso.

- Use the mouse (local tea-study/mouse.html) and a pot with a
  readable handle. Start large if [P1](pixels.md#p1) is pending. Freeze
  the pot path, grip positions, camera, shoulder endpoints, palette and
  timing. Save gather, first touch, weight transfer, presentation and return.
- A uses a planar two-link solve with authored overlaps. B uses spatial
  reach with an elbow guide, then projection. Both use the same painter
  with separate back and front handle arcs. Allow both to hide the
  forearm end-on. Count any per-frame drawing overrides.
- Compare a profile as a control and a three-quarter reach toward us.
  Show the loop at speed, then matching rows of flat silhouettes and
  colored drawings. Ask which paw is behind the handle and when the pot
  leaves the table. Check grip error only while grasped. Watch a slow
  reversal for a one-frame depth flip.
- Keep spatial staging if it resolves an ambiguous crossing or saves
  repeated manual corrections. If both read, use A for [M1](motion.md#m1).
  If both fail, test a split mask on one frame before changing the rig.
  If only the small grid fails, continue with [P4](pixels.md#p4).

## D2

**Ready · Limits of reach and grasp.** In the hand and arm studies (local figure-study/README.md),
drive a pinch through an end-on view. Separately reverse a wrist through
full extension, a collinear guide and a target at the shoulder. Compare
the current bend fallback to a remembered bend plane. Replay from the
middle as well as from rest. Flag an elbow flip, different seek results
or a fingertip crossing the prop. Use history only if it eliminates a
visible flip and can be reproduced on seek. A closed silhouette with
correct fingertip contact calls for a new viewing angle first.

## D3

**Ready · Continuous skin.** Revisit the hip at 1.15 s and reaching
shoulder at 1.60 s in the drape study (local figure-study/drape.html).
Hold the motion and camera fixed. Compare the procedural surface to one
pose-local contour correction. Inspect neighboring poses, reverse motion
and a second view, first flat, then shaded. Keep a correction if it
removes the bulge without moving the crease elsewhere. If many nearby
points need manual edits, compare weighted skinning with an as-rigid-as-
possible patch on the elbow. Reserve dual quaternions for a demonstrated
twist collapse. [R1](process.md#r1) tests a different source of corrections.

## D4

**Ready · Clothing independent of skin.** Start with the same high step,
turn and stop. Compare fitted trousers to a lower crotch seam with a
separate waistband. Check the back view for a leg piercing the seat.
Then use the same body to compare the existing coat hem to a short
chain of constrained 3D points pinned at the waist. Hold fabric length
and motion fixed. Check front clearance, side lag, settling after the
stop and repeatability after a seek. Keep simulation only where it adds
readable motion that the pose-driven hem missed. Try a textured border
on a cloak next if sliding or folding remains hard to see.

### D4a

**Decided · Wind on a stationary figure.** Windward (local figure-study/wind.html)
compares the same dress, flag and ribbons in illustration, pixels and
silhouette. [Run and limitations](../EXPERIMENTS.md#2026-12-18--d4a-windward).
Keep independent bends and draw the border in fabric coordinates for this
study. [The follow-up](../EXPERIMENTS.md#2026-12-18--d4a-windward-in-a-lull-and-a-gust)
adds folded slack fabric and contact with a fixed leg.

### D4b

**Decided · Coverage in a side view.** [Walking dress and trousers](../EXPERIMENTS.md#2026-12-18--d4b-clothes-around-a-moving-leg)
compare contact on and off over a recorded walk. Keep [profile fitting](../docs/helpers.md#fitting-and-painting-cloth)
for fitted layers as well as loose ones. A shared ankle and overlapping
cuff close the boot. Next, repeat the D4 turn from behind and try a
limited stretch budget. When a cut runs out of room, can it restrict
the stride or redirect a joint without losing foot contact?

### D4c

**Decided · Hanging textiles.** [Wash Day](../EXPERIMENTS.md#2026-12-18--d4c-wind-across-a-clothesline)
supports reusing material coordinates across garments. Keep the shared
swing for narrow pieces. Next, move one peg toward the other and check
whether a folded towel retains width as well as vertical length.

### D4d

**Decided · Stretch around a bend.** The fitting room (local fit-study/README.md)
compares a sleeve, a boot and a lined mitt. Fit each layer around the last
one and allow extra radius under load. Test at output scale by changing
only the hidden paint. A flush geometric fit can still leak edge color.

**Next experiment.** Hold the boot sole rigid and move the heel socket,
then let only the upper stretch. Measure sole length and heel coverage
through toe-off. Compare the inner gap of a bent elbow with an asymmetric
cut. Symmetric growth can close the gap even when coverage is perfect.

### D4e

**Decided for coverage · Open for appearance.** [Ease at the elbow](../EXPERIMENTS.md#2026-12-18--d4e-ease-at-the-elbow)
showed why adding room in every direction can look inflated. Preserve
a coverage layer. Test the drawn fold separately at maximum bend.

### D4f

**Preliminary · The Return.** A falconer catches a bird, turns her wrist
toward us and lets it go. The glove and bird share a contact landmark.
The painter combines an illustrated profile with an arm made of projected
rings. Compare a bare arm, fitted sleeve and wool sleeve on identical poses.
The wool hangs below the arm and responds later than the wrist.

- Seek to 2.07 and 2.34 seconds. Does the bend read as accepting weight?
  Watch it again at normal speed. Could the same movement be a wave?
- At contact, follow one dark feather tip through the balance stroke
  and into the closed wing. In Glove close-up, step across Fold with
  the arrow keys. Compare Rig and Silhouette for gaps or abrupt changes.
  [Wing measurements and references](../EXPERIMENTS.md#2026-12-18--d4f-wing-fold).
- At 4.75 seconds, turn the arm from −24° to +25°. Check the outline
  before enabling the rig. The steepest turn merges the bird with the
  face. Try changing the shoulder and head staging together before
  building a more detailed surface.
- Compare the bare arm mask against both garments, including the cuff.
  [Measured result](../EXPERIMENTS.md#2026-12-18--d4f-the-return).
  This study does not decide D1's spatial versus planar comparison.
  The next test should hold the arm fixed and vary only the delay of
  the fabric to separate it from the effect of extra width.

#### What to test again

Agent interpretation of this one drawing. None of these trials establishes
a general drawing rule or a reason to add a library routine.

- **Sleeve.** Both cuts covered the arm in all 970 comparisons. Even so,
  extra width just before the gauntlet made the forearm look swollen.
  Compare silhouettes at the same angle with and without the extra width.
  Check taper from shoulder through cuff before adding fold shadows.
- **Local visual bugs.** In this portrait the wrap crossed the chin
  during a nod. A cheek highlight also left a beard-shaped area below
  it. Check these poses when editing this drawing. Neither observation
  rules out the underlying shading or layering technique.
- **Bird.** Keep the contact beat as a baseline. Fixed lengths rule out
  feathers shrinking into the body, yet the flight still reads as hinged.
  Compare an isolated approach against side-view footage of a falcon.
  Match the path of the chest, wrist and wingtip through one stroke
  before adding plumage. The [current references](credits.md#flight)
  cover hawk perching and pigeon joints, leaving that comparison open.

## D5

**Ready · Head turns.** Sweep yaw slowly through front, profile, back
and the reverse. Compare continuous feature placement with a short set
of authored views. Use the same neutral expression. Check eyes, nose
or beak, ears, hair and hat against one another at every transition.
Repeat on the pixel courier (local tide-road/README.md) and
a birdlike head. Prefer the fewest views that preserve facing direction
without features blinking into existence. Keep expression separate
until [M4](motion.md#m4).

### D5a

**Decided · Sharing a performance.** Mara (local portrait-study/README.md)
uses one set of acting and speech cues for an ink portrait and a 60 × 60
sprite. Keep separate painters. Preserve lip closures, gaze and the
jaw boundary at the target scale. See the [review and evidence](../EXPERIMENTS.md#d5a-review--what-survived-the-change-of-style).
The fixed painted sheet helped explore the character. The six poses
haven't had a blind recognition test. Broad rotation remains in D5.

**Next comparison · A different voice.** Record a second reading of
the same short reply. Keep the drawings fixed. Compare a uniform retiming
of the original cues with fresh placement of lip contacts and vowel
peaks on the new recording. Judge both versions against that same audio.
Keep the simpler method if the difference disappears at dialogue size.
Use the closure frames (local portrait-study/README.md)
as a baseline before trying automatic alignment.

### D5b

**Moving hair.** Start with [fixed-length guides](../docs/helpers.md#fixed-length-guides-for-hair-and-ribbons)
and the [drawing and motion references](credits.md#hair). These are the
agent's recommendations for long, loose hair in stylized animation.

1. **Design the resting shape.** Block in the skull, hairline and large
   masses before adding strands. Draw the paths that gravity and contact
   with the neck, shoulders or clothing suggest. Group hair by what it
   passes in front of or behind. Decide where each group can change sides.
2. **Build the painted shapes from a few curves.** Attach the roots to
   the head. Fill across neighboring guides and follow the roots when
   closing the shape. Use the same grid for broad shadows, highlights
   and finer strands. Taper both edges of a band together where the
   tips separate. Check that adjacent guides stay in order.
3. **Animate one influence at a time.** Try a turn in still air, then a
   gust with the head at rest. Keep nearby curves moving together. Vary
   the wind strength with exposure. Give the onset of lift, travel of
   a bend and return to rest separate timing.
4. **Let the free length follow through.** For a seekable animation,
   sample the head angle now, one delay ago and two delays ago. Unwrap
   the angle across full rotations. Subtract a fraction of the earlier
   change from the most recent change to get a swing that reverses after
   a stop. Add it to the resting heading. Increase the delay and influence
   toward the tips. Compare a slow movement and a quick one before tuning.
5. **Check the result at display size.** Use the silhouette to judge
   weight and volume, color to check overlaps, and guides to isolate
   geometry from paint. Scrub through intermediate views and watch the
   recovery at normal speed. Track the hairline against facial landmarks
   as the head turns. Check where hair crosses a garment or changes depth.

**Scope.** Fixed guide length leaves spacing between guides, contact
and visibility to the artist. For a new hairstyle, test the simplest
motion that challenges its attachments. A ponytail turning across a
collar tests both the tie and the change in drawing order. At sprite
size, add detail only where it stays legible in motion.

## D6

**Parked · Cost of depth and drawn edges.** Reopen bulk WASM only if a
profile shows vertex work dominates a target scene. Compare identical
TypeScript and batched implementations including transfer time, full
frame time and output parity. Keep Three.js in the development tools
for this comparison. Separately, if material boundaries lose an important
fold, compare a depth or normal edge pass with selected hand-drawn creases.
Reject lines that crawl during a slow turn.
