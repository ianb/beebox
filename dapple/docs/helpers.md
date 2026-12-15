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

Example: [`creature`](../src/examples/creature/figure.ts) — walkers with a gait from distance, blinking and breathing, a hammer, and a tail.
