# From a moving body to a drawn character

Start with **one action, one interruption and one difficult view**. For a
runner, try a full leap, steering past the intended landing, and a rear
three-quarter view. Use the same pose and camera when comparing drawing
styles. Use the same drawing when comparing timing. Save the inputs.

Read [the figure contract](../docs/start.md), [captured motion](../docs/helpers.md#start-with-a-captured-stride),
[mesh projection](../docs/helpers.md#paint-a-projected-mesh) and
[animation principles](../docs/animation-principles.md). The examples describe poses to try in your own figure. The named studies
are local experiments. No study downloads or Three.js install are required.

Starting with a scan or a set of drawings? See [Animate a drawing from paper](hand-drawn-animation.md)
for cutouts, key poses and registration.

## Choose the least machinery that answers the question

- **Does the gesture read?** Draw a stick figure and mark the planted foot.
  Use `movement("forward")` from `@ianb/dapple/movements`, then
  `sampleCycle(walk.cycle, stridePhase(seconds, walk))` from
  `@ianb/dapple/performance`. For a moving root and turns use
  `walker`, `advanceWalker` and `walkingBody`. Check the ankle in world
  coordinates throughout support. If it slides on a turn, inspect where
  the swing aimed *before* contact.
- **Does the hand meet the object?** Let one thing lead. For two hands
  on a newspaper, place the paper and use [named grips](../docs/helpers.md)
  with `attachments` and `twoBone`. For a swinging bag, let the hand lead.
  Check the approach, grip and release in adjacent frames at viewing size.
  Zoom in if a hand slips. Check which thumb should cover the page.
- **Does the outline work?** For a fixed side view, draw directly around
  the joints first. When a hip, sleeve or crossing limb looks wrong from
  different directions, build a continuous surface and rotate the same pose.
  Flat color per material exposes the outline without lighting seams.
- **Can the camera move?** Keep sampled vertices and shared triangles if
  the figure needs arbitrary angles. Headland does this. For a small set
  of views, bake finished sprites and select a frame at runtime like
  Breakwater. Both can share motion while keeping the drawing specific.

## Direct a speaking portrait

Start with a short interruption. Decide what the character wants to
show and what slips through anyway. In The Night Watch
the same call interrupts two takes. Watch with captions hidden and
sound off first. Can you tell when attention changes, where it goes
and when the character decides to answer?

1. Draw the listening face and the extremes at actual display size.
   A painted sheet can suggest poses. Check whether head angle, feature
   spacing or lighting changed along with the expression. Keep the
   chin distinct from the neck when the jaw opens. Check the shadow
   side too, where equal colors can erase the boundary.
2. Give gaze, lids, brow ends, head, mouth corners and jaw separate
   timing. Try the eyes moving first, then the head. Hold the gaze
   through a blink. A smile can start in one corner while the character
   tries to keep the rest of the face still. Compare a held expression
   with the approach to it.
3. Share the performance between painters. Let each choose its marks.
   Try a new shape when interpolation changes the meaning, as when a
   continuous strip of exposed teeth makes a snarl look like a grin.
   At sprite scale check single-pixel changes in gaze and align the
   mouth with the tilt of the eyes.
4. For speech, start with the actual recording. Mark lip contacts
   for m, b and p, then the strongest open and rounded vowels. Allow
   the lips to prepare before the sound. Set width, opening and teeth
   independently. Preserve the expression in the cheeks, eyes and
   corners. Let a closure shut the mouth even during a laugh.
5. During voiced playback derive the pose from audio time. Use the
   same time-to-frame mapping for both painters and for seeking.
   Check a closure and its release frame by frame, then listen at
   normal speed. Test pause, resume, rate changes and a take boundary.
   Judge the quality of the voice separately from the synchronization.

The example uses hand-timed cues for recorded lines. Its frame offsets
and feature dimensions belong to this character.

## Fit clothing to the pose

Start from the body shape used by the painter. A garment defines a cut,
the interval it covers and the body parts it must contain. Decide which
side of the fabric is visible. For a profile, see
[fitting and painting cloth](../docs/helpers.md#fitting-and-painting-cloth).

1. Work in a common space. A horizontal row can only describe one
   interval. When the cuff comes back toward the shoulder, use
   [a chain of disks](../docs/helpers.md#fitting-around-bends). Match each
   disk in the body to a disk in the cut. Use separate panels for openings.
2. Give trousers two profiles, a skirt one covering both legs. Build the
   boot shaft around the shin **and** tucked trouser cuff. Overlap the
   shaft with the foot at the ankle pivot through the whole foot roll.
   Test both ends of every seam. Horizontal expansion cannot bridge a
   vertical gap.
3. Let motion, extra room at the joint and wind propose a shape.
   Use `springStep` to delay release. Apply `coverRows` after the spring
   and after any smoothing. A fast knee must displace the garment on
   this frame. Keep the spring state outside the body too.
4. For a print, retain material coordinates. A patch follows a particular
   place on the cloth. A cast shadow follows light and geometry. On a
   line, pin the cloth at the pegs, let the top sag between them and
   check the far hem under a gust. A narrow sock can share a single
   delayed response across its width.
5. Fit from the inside out. For a lined coat the shell needs to clear
   the fitted lining. Let the fabric stretch even if `maxGrowth` raises a
   warning. A rigid shoe might instead move with the heel. If you change
   the pose, recompute every layer. Watch the outline and the seams too.
   Coverage alone can pass with an enormous sleeve.
6. Give loose cloth its own outline beyond the minimum fit. At a bend,
   track where the fabric pulls against the body separately from where
   its edges meet on screen. In the sleeve study
   the visible gap moves up the arm as it closes. Keeping one end of
   the crease near the crook lets the elbow stay visible. Compare the
   bare limb, silhouette and shaded garment through the deepest bend.

### Test hidden skin

Mark only the covered part, leaving a bare hand or an open collar alone.
Render the same inputs twice with the same seed, camera and renderer.
Change just the hidden paint from opaque magenta to opaque green. Keep
legends and visible reflections fixed. Compare the two output directories
from the repository root with `node for-agents/coverage.mjs out-pink out-green`.
For a detail use `--crop 20,355,300,231` (left, top, width, height in
output pixels). The command fails on any changed pixel by default and
prints the worst frame and inclusive bounds. This catches mixed edge
colors that never match either paint exactly.

Show the uncovered body once to prove the region actually changes.
Disable fitting and confirm a known bad pose fails. Then sweep through
the whole action including reversals. Leave room at the final display
scale and repeat after pixel snapping. Check the result in ordinary
colors for bulges, drifting details and lost gaps.

The Windward studies
include a walking dress, fitted trousers, boots and laundry. These are
projected drawing constraints. A rear view or a hand coming through an
opening needs its own visibility and depth choices.

## Use Three.js during development

Keep the rig, pose editor, imported assets and inspection camera outside
the figure. At a chosen time, evaluate the pose and take a CPU snapshot.
Pass plain geometry or finished pictures across the boundary. No live
scene object, WebGL context or Three.js imports belong in the figure.

Assign stable material numbers for cloth, skin and boots. Start by
projecting a single triangle to verify the camera and scale. Replace
its packed XYZ positions, vertex indices and one ink ID per triangle
with the corresponding arrays from your posed mesh.

```js
import { projectInks } from "@ianb/dapple/body";

const mesh = {
  positions: [-0.3, 0, 0, 0.3, 0, 0, 0, 1, 0],
  indices: [0, 1, 2],
  inks: [1],
};
const view = { width: 96, height: 144, origin: [48, 136], scale: 68, yaw: Math.PI / 4 };
const ids = projectInks(mesh, view);
const inkAt = (x, y) => ids[y * view.width + x];
```

- Turn off wireframes, bone markers and duplicate preview surfaces. The
  export step should visit visible meshes and their geometry groups. Material indices
  are local to each mesh. Use the part and group index too if needed.
  Evaluate transforms, morphs and skinning. Expand instances before
  exporting. Texture cutouts, shader
  displacement and lighting don't transfer. Expand or re-author them.
- Keep topology and vertex order fixed to interpolate poses. Check triangle
  indices and inks before sharing them across frames. XYZ means right, up,
  toward camera. Convert depth once if the source uses the opposite sign.
  Hold scale and foot origin fixed across the whole clip. Auto-fitting each
  frame makes standing feet float.
- `projectInks` returns a fresh row-major Uint32Array of visible ink IDs,
  zero for empty space. Resolve overlaps before deciding color. For paths
  use `projectSilhouette` instead and preserve holes in each region.
  For pixels, paint the IDs directly, merge small noisy patches and draw
  critical accents by hand. Use `pixelPen` from `@ianb/dapple/pixel` to
  stamp the result with a shared anchor. Snap once at the final grid.
- Build hips as one waist surface dividing into thighs. Give trousers a
  lower joining seam. Check a high step from behind. For a coat, let the
  leading thigh displace the front hem and allow the back to settle.
  Inspect the shoulder cap during a bent reach. Shading can hide a kink,
  and even a closed mesh can fold through itself.
- Look for the moment a far eye appears, a hand merges into the coat or
  both shoes occupy one pixel cluster. Redraw the head in a few linked
  views, turning face and hair together. Keep toe direction and the
  supporting sole legible. Check both facings at actual size.

## Make a fast action feel earned

Keep the controller responsive. Let the drawing carry the preparation,
weight transfer and recovery. Record speed, support side, phase, pose
index and predicted contact alongside the input trace.

1. Start from a push. Match the outgoing stride when starting a stop or
   leap. A walking release needs little braking. Reserve a deep plant and
   torso recovery for speed. Try releasing two ticks into the push.
2. Carry the knees and ankles together through a continuous gathering
   gesture. Keep some change through the apex. Hold the lead side from
   takeoff through contact. Let scarf or coat trail the body.
3. Forecast the first reachable landing by advancing a copy of physical
   state with the same movement and collision rules under held input.
   Recompute each tick. Ignore effects and rewards in the probe. Bound
   the search. Breakwater uses 80 ticks and treats an unknown landing as
   distant. Actual collisions alone decide support.
4. Time the opening of the pose to that forecast. In Breakwater the last
   launch pose, gathered pose and first contact pose are frames 6, 22
   and 36 of its flight clip. Replace these numbers for your own art.

```ts
import { landingFrame } from "@ianb/dapple/performance";

const flight = { first: 6, gathered: 22, contact: 36, prepareTicks: 15 };
function airborne(elapsed: number, remaining: number, previous: number) {
  return landingFrame(flight, { elapsed, remaining, previous });
}
```

Use whole ticks since the launch pose and ticks until collision. One
remaining tick is the final airborne drawing. Start with `flight.first`,
then pass the previous flight result. Omit `previous` for a direct seek.
A later target can unwind one frame per tick. An early one can compress
the gesture. A ledge drop can enter midway. On collision continue from
the same foot into compression and either a renewed push or a settle.
Keep steering, gravity, clip selection and interruption rules in the game.

## Review an action from a fresh checkout

Run `node --import tsx --test test/exports/{body,landing,silhouette,containment}.test.ts`
from the repository root with dependencies installed. These tests check
geometry and timing. To judge a drawing, render a figure with its own
scripted inputs using the [render loop](../USING.md). Pin the last
grounded pose, first airborne pose, first change of direction and frames
just before and after contact. Compare the skeleton and the finished
drawing at the same scale and camera angle. Also watch the action at
normal speed to check whether the character seems to anticipate contact.

When changing only the painter, keep pose data and input times fixed.
When changing only the motion, compare foot contact in world coordinates
as well as in the cropped sprites. A centered sprite can hide sliding.
