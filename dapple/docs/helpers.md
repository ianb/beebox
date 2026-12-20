[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Helper modules
<!-- Produced from dapple/facts/helpers.yaml at threshold topic; edit the base, not this file. -->

Covers `/random`: `rng(seed)`, `hash`, `noise1`; `/geometry`: `polar`, `ring`, `wobble`, `twoBone`, vectors, point-in-shape tests, `segmentIntersection`, `fitCurve`, `poseRig`; `/color`: `oklch`, `mix`, `shift`, `toSrgb`; `/creature`: `gait`, `blink`, `breath`, `strike`, `trail`.

## The four modules

Four more pure modules, importable as values like `/motion`. Box figures may
use them too.

- **`/random`.** `hash(x, y?, salt?)` is a repeatable 0..1 for a point: use it
  for random-access choices (this tree's height). `rng(seed)` is a seeded
  stream; it keeps state between calls, so make one where you use it and use
  it up there (`const r = rng(12); const stars = Array.from({ length: 40 }, () => [r() * W, r() * H])`),
  never from `draw` across draws. `noise1(x, salt)` is smooth noise, -1..1,
  one bump per unit.
- **`/geometry`.** `dist`, `angle` (degrees; y points down), `lerpPoint`,
  `arcPoint(a, b, u, bend)` (along an arc that bows `bend` × the distance
  off the straight line, left of travel when positive), `polar(center, r, a)`, `ring(center, { r, n, start?, ry? })` (points round a
  circle or ellipse, `a` and `start` in degrees), `box(x, y, w, h)` (corners), and
  `wobble(points, { seed, amp?, step?, closed? })`: an outline resampled and
  nudged by smooth noise, so edges waver like a hand's.
  `twoBone(root, target, { upper, lower, bend })`: where a knee or elbow goes
  for a limb reaching from `root` to `target` (`bend: -1` points the knee
  forward for a walker facing right). Returns `{ joint, end, reached }`.
  When the target is unreachable, use the constrained `end`.
  Geometry also exports `FitCurveOptions`, `RigMatrix`, `RigPiece` and `RigPose`
  as types. The color module exports `Oklch` and the creature module
  exports `Foot` and `Gait`.
  - Vectors: `add`, `sub`, `scale(a, k)`, `dot`, `cross` (positive when the
    second turns clockwise on screen from the first), `length`, `normalize`,
    `rotate(a, degrees, about?)`, `project(a, onto)`, `reflect(a, normal)`.
    A zero vector has an answer, not a NaN: `normalize([0, 0])` and
    `project(a, [0, 0])` are `[0, 0]`; `reflect` normalizes `normal` itself
    and returns `a` for a zero one.
  - Point tests for collisions and snapping in `update`, the point first and
    then the `DrawTools` call's arguments: `inRect(p, x, y, w, h)`,
    `inCircle(p, x, y, r)`, `inEllipse(p, x, y, rx, ry)`,
    `inRoundRect(p, x, y, w, h, radius)` (one radius), `inPolygon(p, points, fillRule?)`,
    `inPath(p, data, fillRule?)` (an SVG path string or path commands, as in
    `d.path`). Both take `"nonzero"` (default) or `"evenodd"`. Use
    `onStroke(p, { points, strokeWidth, closed? })` (within `strokeWidth / 2`, round
    ends). Rectangles are `Rect`, `{ x, y, w, h }`, as `d.bounds` returns:
    `rectUnion(a, b)`, and `rectOverlap(a, b)`, the overlap or `undefined`
    (touching rectangles give a zero-width one).
  - `segmentIntersection(a1, a2, b1, b2)`: where two segments cross, ends
    included; `undefined` for parallel or collinear ones.
- **`/color`.** Colors as OKLCH triples, `[lightness 0..1, chroma, hue°]`:
  `oklch(c, alpha?)` writes the CSS, `mix(a, b, u)` mixes in OKLab (no gray
  hue sweep between neighbors, a clean gray between opposites), and
  `shift(c, { l?, c?, h? })` adjusts. `toSrgb(c)` gives `[r, g, b]`, 0..1,
  gamma-encoded and clamped to sRGB, for shader constants.
- **`/creature`.** Motion that reads as alive rather than as sine waves:
  - `gait({ distance, stepLength, amp })`: a walk cycle from distance walked.
    `feet` gives each foot's place relative to the hip and its lift: a
    planted foot holds still in the world while the body passes over it,
    then swings forward in an arc. Draw each leg from the hip to its foot
    with `twoBone`. Also `legs`, `arms` (opposite, a quarter step behind),
    `bob` (lowest just after each contact) and `lean`.
    `walkGait(walk, t, { stepLength })` does it for a `/motion` walk, growing
    the stride after each departure and shrinking it before each arrival.
  - `blink(t, { seed })`: 0 open .. 1 shut, irregular, now and then double.
  - `breath(t, { seed })`: in faster than out. `sway(t, { seed })`: an idle
    wander, -1..1, that never repeats.
  - `strike(u)`: one blow over `u` 0..1, with wind-up, a hang at the top, a
    fast fall past contact and a recoil; `impact` peaks at contact.
  - `trail(t, { head, links, lag })`: a chain whose links are where the head
    was a little earlier: tails, scarves, ducklings.
  Give each creature its own `seed`. For a pose that changes at a known moment
  (an arm raised when an errand starts), ease into it with
  `spring(t - changedAt)` from `/motion`.

## Curves from traced points, and posed characters

More in **`/geometry`**, for outlines traced from images and characters cut into pieces:
- `fitCurve(points, { closed?, tolerance?, reach?, cornerAngle? })`: dense
  points (a traced outline, sampled data) as few smooth curves, path
  commands for `d.path` or a clip. It splits where the outline really turns
  (a turn above `cornerAngle` degrees, default about 51.57, judged `reach` pixels
  before and after, default 14) and keeps every point within `tolerance`
  pixels (default 2.5), so small bumps never become lines. Repeated points
  are dropped; fewer than two points give no commands.
- `poseRig(rig, { angles?, offset? })`: a character made of pieces on a parent
  tree (`{ id, parent, pivot }`, one piece with parent `null`) posed by
  angles in degrees, each relative to its parent and turning about its
  pivot; the root turns about its own pivot, then everything moves by
  `offset`. It returns the pieces in the rig's order, each with its matrix
  for `d.group({ matrix })`; an empty pose leaves every piece in place. `blendPose(a, b, t)` blends two poses,
  angles the shorter way round. `rigPoint(matrix, p)` is where point `p`
  of a piece (source pixels) lands posed: hang a prop on a hand, or root a
  `twoBone` limb at a hip. `dapple partmap` cuts a
  character from a part map and measures its rig.

- `attachments(points, containers)` from `@ianb/dapple/geometry` places named
  local points in the same space as the drawing. Pass the same group
  transforms, outermost first. Stop at the space where the shoulder lives.
  For example, a newspaper can define both grips in its own coordinates.

  ```ts
  const place = { translate: [30, 20], rotate: 8 } as const;
  const grips = attachments({ left: [-8, 1], right: [8, 1] }, [place]);
  const arm = twoBone([12, 10], grips.left, { upper: 9, lower: 8, bend: 1 });
  // Draw the paper with d.group(place, paper).
  ```

  Draw through `arm.joint` to `arm.end`. If `arm.reached` is false, move the
  paper or lean the body to close the gap. For a single posed piece use
  `[{ matrix: piece.matrix }]` as the containers.

Example: [`creature`](../src/examples/creature/figure.ts) — walkers with a gait from distance, blinking and breathing, a hammer, and a tail.

## Fitting and painting cloth

Use `coverRows` and `fabricPoint` from `@ianb/dapple/geometry` for a
garment drawn around a pose or a pattern printed on a moving surface.

A `FabricRow` is `[y, left, right]` in one drawing space. Give each
profile at least two finite rows in increasing y order with left ≤ right.
`coverRows(cloth, { body, clearance?, keepRows? })` returns a fresh
profile. It expands the cloth horizontally around every body profile
within the cloth's height. The nonnegative clearance defaults to 0.

```ts
const leg = [[0, 4, 14], [30, -5, 8], [60, 3, 11]] as const;
const cut = [[0, 1, 18], [60, 0, 16]] as const;
const fit = coverRows(cut, { body: [leg], clearance: 2, keepRows: true });
const left = fit.map(([y, x]) => [x, y] as const);
const right = fit.map(([y, , x]) => [x, y] as const);
const badge = fabricPoint([left, right], [0.5, 0.25]);
return [
  d.polygon([...left, ...right.toReversed()], { fill: "#b53f31" }),
  d.circle(badge[0], badge[1], 2, { fill: "#ffe5a6" }),
];
```

The default includes intermediate body rows, so the knee at y = 30
pushes the left edge to −7. With `keepRows: true`, the two neighboring
cloth rows widen enough to enclose that knee. Use this for a stable
row count across frames. A coarse grid can add room near the waist.
Draw straight segments between rows. Smoothing inward or rounding
the edges separately can lose coverage. Use one fit per trouser leg
and a single fit over both legs for a skirt.

`fabricPoint(grid, [u, v])` returns a bilinearly interpolated 2D point.
A `FabricGrid` has at least two columns of equal length, each with at
least two points. Points can be 2D or 3D. Depth is ignored. Both
coordinates run from 0 to 1 by index, u across columns and v down rows.
Sample along a stripe at each crossed grid line so it bends with the
cloth. Draw overlapping folds in the intended order.

## Fixed-length guides for hair and ribbons

For hair, tassels and ribbons, use `traceGuide` from
`@ianb/dapple/geometry` when the length should stay the same as the
root slows down or stops. Use `trail` from `@ianb/dapple/creature`
for a record of where a moving point has been.

`traceGuide(root, { length, segments, heading })` returns the finite
root point followed by one point per equal step. Supply a positive
finite length and a positive integer segment count. For segment i
starting at 0, `heading` receives `(i + 0.5) / segments` in increasing
order. Return an absolute direction in finite degrees, 0 right and
90 down. A bend changes the distance between endpoints while the
sum of the segment lengths stays fixed.

```ts
import { fabricPoint, traceGuide } from "@ianb/dapple/geometry";

function ribbon(seconds: number) {
  const edges = [30, 42].map(x => traceGuide([x, 10], {
    length: 100, segments: 24,
    heading: u => 90 + 36 * u * Math.sin(4 * seconds - 5 * u),
  }));
  const stripe = Array.from({ length: 25 }, (_, i) =>
    fabricPoint(edges, [0.35, i / 24]));
  return { edges, stripe };
}
```

Fill between consecutive guides, walking the second edge in reverse.
Paint highlights across the same grid. For hair, draw a broad mass
first and separate the tips last. Keep the roots on the head and let
neighboring guides share a wave. To show a quick turn, sample the head
angle slightly earlier as you move toward the ends. Check the frame
after the head stops. Guides can cross, the paint between them can
stretch, and contact with a shoulder still needs a drawn path.

## Fitting around bends

A sleeve can double back through the same horizontal row. Use a chain
of disks along the limb so the space inside the bend can stay open.
Each `Section` is a finite `[x, y, radius]` with positive radius.
Match the cut and each inner layer section for section in the same
drawing space, from shoulder to elbow to cuff in this example.

```ts
import { chainPanels, coverChain, type Section } from "@ianb/dapple/geometry";

const arm: Section[] = [[40, 20, 10], [45, 85, 12], [90, 40, 7]];
const cut: Section[] = [[40, 20, 15], [42, 81, 13], [90, 40, 11]];
const sleeve = coverChain(cut, { body: [arm], clearance: 3, maxGrowth: 5 });
return chainPanels(sleeve.chain).map(points => d.polygon(points, { fill: "#963c32" }));
```

`coverChain` keeps the cut centers. Each radius grows enough to
cover every corresponding inner disk plus `clearance` (default 0).
`growth` gives the added radius per section and `peak` the largest.
Optional `maxGrowth` sets the warning threshold for `withinBudget`.
Both options use nonnegative drawing units. Here the elbow needs
5 + 12 + 3 = 20 units, so it grows by 7 and `withinBudget` is false.
Draw the stretched result or change the pose and fit again. Clamping
the radius would expose the elbow. Fit each successive layer around
the previous result, for example `body: [sleeve.chain]`.

`chainPanels` returns one enclosing polygon per adjacent pair of disks,
or one polygon for a single disk. Paint all panels of a layer opaquely
before the next layer. Use the same construction for the covered body.
End the covered chain inside a cuff and draw the exposed hand separately.
Allow room for antialiasing at the smallest output scale. Check again
after rounding, smoothing or adding texture with transparent gaps.

## Projecting an articulated body

`@ianb/dapple/body` works on joint positions. A `Body` has `root`, `neck`,
`head`, a forward `face` point, and left and right `Hip`, `Knee`, `Ankle`,
`Toe`, `Shoulder`, `Elbow`, `Wrist` with prefixes `l` and `r`. A `Point3`
is [x, y, z]. World axes point right, up and away. Keep z positive.
`blendBody(base, { pose, weight })` interpolates only the specified joints.
Linear blends can change bone lengths. Use `reach(start, { target, guide,
lengths: [a, b] })` to get a bent `joint` toward the guide and an `end`
clamped to the reachable distance. Supply positive lengths.
A `Camera` has `center`, `horizon`, `focal` in drawing units and `eye`
in meters. `projectPoint(camera, point)` gives a drawing position.
`floorPoint(camera, { point: [x, y], near, far })` maps a click back to
the floor. `projectBody(pose, { camera, ground, units })` returns local
`points` to draw inside a group translated by `origin` and scaled by
`scale`. Choose `units` per meter, default 1. Use `depth`, `nearArm` and
`nearLeg` to order parts. `face` and `torso` are signed radians from looking
toward the viewer, positive toward screen right.

## Walking and steering

`@ianb/dapple/performance` advances a human-sized walker in meters.
Start with `walker({ x: 0, z: 6, yaw: 0 })`. Zero yaw looks away, positive
turns right in radians. Keep the returned state in the model. On a tick
call `advanceWalker(state, { drive, steer, dt: 1 / TICKS_PER_SECOND })`
with drive and steer in −1..1. An optional `bounds` function maps an
attempted { x, z } to a legal position. Set `target` on the state for
automatic steering. Manual input cancels the target.
`sampleCycle(clip, phase)` wraps at 1. A `WalkCycle` stores one nonempty
track per joint in local millimeters [left, up, forward], equally spaced
from left support to just before the next left support.
`walkingBody(state, { forward, reverse, time })` places the two cycles in
the world with foot anchors and a head lead. Time is in seconds. Pass
`alternate` and `weight` in 0..1 to blend a second forward gait in phase.

## Start with a captured stride

The three clips in `@ianb/dapple/movements` share the same 18 joints.
Each comes from a 720-frame window of 100STYLE, rotated into local
coordinates, aligned at the ankles and sampled at 40 phases. The phase
landmarks in `support` are a convention inferred from the stride.
Check the foot against a fixed floor mark before claiming contact.

| Name | Take | First frame (zero-based) | Seconds per stride |
| --- | --- | ---: | ---: |
| forward | Neutral_FW | 465 | 1.350 |
| reverse | Neutral_BW | 530 | 1.325 |
| weary | Depressed_FW | 647 | 1.550 |

```ts
import { movement } from "@ianb/dapple/movements";
import { sampleCycle, stridePhase } from "@ianb/dapple/performance";
import { composeBody, pinLimb } from "@ianb/dapple/body";

const walk = movement("forward");
const tired = movement("weary");
function study(seconds: number, weight: number) {
  const phase = stridePhase(seconds, walk);
  const a = sampleCycle(walk.cycle, phase);
  const b = sampleCycle(tired.cycle, phase);
  const pose = composeBody(a, {
    pose: b, weight, weights: { legs: 0 },
    proportions: { arms: 1.2 },
  });
  return pinLimb(pose, { side: "r", limb: "arm", target: a.rWrist });
}
```

`stridePhase` restores the unequal step durations using `seconds` and
`split`. To mix takes, sample both at the same phase. For steering use
the walker's phase. Include the returned `credit`, `sourceUrl` and
`license` in work using these clips and describe further edits.
Derived from [100STYLE](https://www.ianxmason.com/100style/) by Ian Mason,
Sebastian Starke and Taku Komura, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Compose a performance

`composeBody` attaches each bone to its new parent. It interpolates
directions separately from lengths. Supply a common `weight` (default 1)
and optional `weights` for `head`, `torso`, `arms` and `legs` in 0..1.
The legs control root travel. `proportions` multiplies link lengths
by region around that root. Changing leg length can move the soles.
Place the pelvis first, then use `pinLimb` on the supporting leg.
A target outside the reachable range stops at the limit. A `guide`
point chooses the elbow or knee bend. Supply an intermediate pose for
opposing directions, where a straight blend can flip.

Try a change of mind over half a stride. Let the gaze go first, then
the chest, finally the feet. Reverse the order and watch what changes.
A hand entering a pocket needs an authored approach, a hold relative
to the coat and a release. Check those moments separately.

## Draw at sprite resolution

`pixelPen` from `@ianb/dapple/pixel` writes opaque RGB marks into a
supplied RGBA buffer. Use a fresh buffer per moving frame or the image
supplied inside `d.pixels` for a reusable strip. Pass true as the
second argument to wrap horizontally. Use `dot`, `rect`, `line`
(optional final width), `oval` (center and radii) or `poly` (vertices).
An oval of integer radius r spans 2r + 1 pixels on its center line. Use
packed RGB colors such as `0xffcc77`.

```ts
const image = { width: 16, height: 16, data: new Uint8ClampedArray(16 * 16 * 4) };
const pen = pixelPen(image);
pen.stamp([".###.", "#s#ss", ".sss.", "..s.."], {
  at: [8, 9], anchor: [2, 3], flip: true,
  palette: { "#": 0x23334a, s: 0xffcc77 },
});
return pixelPaths(image).map(({ path, fill }) => d.path(path, { fill }));
```

The anchor is a column and row in the stamp. It stays at the same
rounded destination under reflection. A dot or an unmapped character
leaves the underlying pixel alone. Optional `scale` enlarges the cells
by a whole number. `pixelPaths` groups horizontal runs by ink, treating
every nonzero alpha as opaque. Reserve it for small moving layers with
few colors. Display at an integer multiple and check the final output.

## Paint a projected mesh

`projectSilhouette(mesh, view)` from `@ianb/dapple/body` returns 2D
contours. Use `outline` to see the whole pose. Use `regions`, a map
from ink numbers to loops, to paint the visible part of each material.
A loop contains coordinate pairs around a closed shape, without a
repeated endpoint. Holes wind in the opposite direction. Combine all
the loops of an ink in a single compound path to preserve those holes.

```ts
const mesh = {
  positions: [-1, 0, 0, 1, 0, 0, 1, 2, 0, -1, 2, 0],
  indices: [0, 1, 2, 0, 2, 3],
  inks: [1, 2],
};
const view = { width: 240, height: 240, origin: [120, 220] as const, scale: 96 };
const { regions } = projectSilhouette(mesh, view);
return Array.from(regions, ([ink, loops]) => {
  const path = loops.map(loop => "M" + loop.join("L") + "Z").join("");
  return d.path(path, { fill: ink === 1 ? "#d75435" : "#164055" });
});
```

In a `TriangleMesh`, pack positions as consecutive x, y, z numbers
(right, up, **toward** the viewer). For a body in the walker's world
coordinates reverse the depth axis first. Supply three zero-based
vertex indices and one positive unsigned 32-bit ink per triangle.
`SilhouetteView` uses orthographic projection, with optional `yaw`
followed by `pitch` in radians. Positive yaw turns the front toward
screen right. Scale is samples per world unit. Origin is in samples
from the top left. The grid clips at its boundaries and is limited to
4,194,304 cells. Use a tight grid around the subject.

Depth resolves crossings before tracing. Optional `shade(ink, [dx, dy])`
returns a positive ink for each visible sample. The slopes approximate
depth change toward screen right and down, including depth jumps where
surfaces overlap. Combine nearby tones for quieter shapes. At low
resolution thin marks can disappear. Keep the raw steps for pixel art
or smooth the loops before using them as brush and hatch masks.
