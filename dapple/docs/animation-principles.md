[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Animation principles
<!-- Produced from dapple/facts/animation-principles.yaml at threshold topic; edit the base, not this file. -->

Covers `dapple sheet`; the liveliness rubric.

This guide is a work in progress. Each pattern explains what makes the
motion read as alive and gives you a starting point.

## Start from the helpers

Many of these patterns are already helpers; reach for them before writing
the curve by hand. From `/motion`: `spring` for a settle with overshoot,
`jiggle` for a struck or landing wobble, `wave` and `cycle` with a phase per
item so a crowd does not move in step. From `/creature`: `gait` for a walk
cycle, `strike` for a wind-up and blow, `trail` for parts that lag,
`blink` and `breath`. The figures this page came from wrote all of these
by hand.

## Motivation and attention

Every motion needs a cause. A sun that pulses for no reason reads as a
machine; the same sun turning its eyes to a planet crossing in front of it
reads as alive. Tie each movement to a reaction, an intention or physics.
Give each character one signature behavior (one hops, one laughs until it
jiggles, one somersaults), so a group reads as individuals.

Attention is the cheapest liveliness: eyes and a head turned to a specific
target. Give each character a priority: a big event first, then a
neighbor passing close, then its home target. One shared event that
everyone turns to watch (a comet crossing) ties an animation together.

## Timing

- Draw on ones (a new drawing every frame) for fluid character motion.
  Drawing on twos, with each piece shifted a pixel between drawings, reads
  as handmade stop motion: a style, not a saving.
- Hold a pose, then snap to the next with a wind-up and an overshoot:
  ```ts
  // s: 0..1 over the move. Pull back 16%, whip past the target, settle.
  function snapCurve(s: number): number {
    if (s < 0.28) return -0.16 * Math.sin((s / 0.28) * (Math.PI / 2));
    const x = (s - 0.28) / 0.72;
    return -0.16 + 1.16 * (1 - Math.exp(-6 * x) * Math.cos(8.5 * x));
  }
  ```
  Six frames at 24 fps is a snap; a hold that lasts much longer than the
  moves around it reads as a stall unless something else moves meanwhile.
- Slow a busy animation down so a viewer can follow one character at a time:
  a solar system of seven characters read better at half the speed.

## Paths

Constant speed along a path reads as a rail. Vary the speed (faster where
it matters, as an orbit speeds up in front of the sun), drift a little off
the path, and lean or stretch a fast thing along its direction of travel.

## Arcs

A move from one point to another travels on an arc, not a straight line:
a hand reaching, a head turning to look, a thing tossed onto a pile, a
character stepping aside. `arcPoint(a, b, u, bend)` from `/geometry` is
the point `u` of the way along a circular arc, at an even pace, so ease
`u` first: `arcPoint(from, to, ease("in-out", u), 0.2)`. `bend` is how far
the middle stands off the straight line, as a fraction of the distance
(0.1 to 0.3 for most moves; 0 is `lerpPoint`, 0.5 a half circle); a
positive bend bows to the left of travel (up, for a move to the right),
so flip its sign for a move to the left that should also rise. For a
throw under gravity, lift a straight move by `hump(u)` instead.

## Settle and follow-through

A landing or an arrival settles with a damped spring,
`1 − A·e^(−t/τ)·cos(ωt)`: a squash of `A` (0.2 to 0.25) that rings out in
two or three bounces. A part that hangs off a body (an antenna, an ear, a
tail) follows through: it lags the body's motion and wobbles a beat after
the body stops. `spring` and `jiggle` from `/motion` give both.

## Bodies

- **One curve.** Bend a whole body along one curve (its line of action),
  head included, and narrow it as it stretches: dividing its width by the
  stretch keeps its area exactly; dividing by the stretch's square root,
  as the robot figure did, gives a softer squash.
- **A hop:** a wind-up squash (about 5 frames at 24 fps, `sy` down to
  0.8), a flight stretched along the motion, a landing squash that settles
  as above.
- **Squash from the feet:** `d.group({ scale: [sx, sy], pivot: [0, bottom] })`
  keeps the feet on the ground.
- **A crowd moving up:** each member starts its hop two frames after the
  one ahead of it, so the motion runs through the line as a wave.

## Seamless loops

A loop exported with `dapple animate` is seamless only when every periodic
term completes a whole number of cycles per loop. An orbit whose speed
varies stays periodic as `a = θ + e·sin(θ)`. A crowd loops when each
member's state (pose, mood, breathing phase, blink time) is a function of
its place, so one loop is everyone moving up one place. `sway` from
`/creature` never repeats, so it shows a seam in a loop.

## Review

For untimed inputs `dapple sheet <out>` shows captures in order. Select a few
with `--inputs 0,1,3`. Input 0 is the initial drawing.

Review motion with `dapple sheet <out> --count 8` (one image of eight evenly
spaced ticks; on a run that captured fewer, all its captures) or `--ticks 86,90,94,98` around a moment, and
`--crop x,y,w,h` for one region across snapshots. Then ask a fresh reviewer
to judge it against this rubric, which finds what a correctness check
misses: silhouette and line of action (pushed, or upright and neutral?);
staging (diagonals, depth, scale contrast, or flat and centered?); timing
(holds and snaps, or an even pace?); acting (do faces and bodies sell
each beat?); effects (do marks and smears feel gestural?).

## Pitfall: effects under a squash

An effect such as a `shadow` inside a rotated non-uniform scale (a squash
on a tilted body) is an error. Put the effect on a group outside the
squash, one per character.

## Open question: cute or awesome

Open question: gentle, happy motion tops out at "cute". "Awesome" likely
needs stakes and contrast: a build-up and a payoff, near misses, scale
contrast, camera moves.

## Directing an illustrated walk

1. Give the actor a destination, a stop and a reason to turn. Establish
   the resting pose separately. A frozen passing step can look like a
   stumble. Let one leg take the weight and give the hands a resting place.
2. Compare the skeleton, filled silhouette and finished drawing at the
   same instant. If only the drawing looks awkward, inspect the neck,
   sleeve ends, wrists, shoe pitch and overlap before changing the gait.
3. Hold time still and turn the camera through eight directions. Also
   inspect frames just to either side of front and back. Sort arms by
   shoulders and legs by hips independently. Turn hair, ears and face
   together. Preserve left and right identity through the back view.
4. Run both directions past a fixed mark. During support, track the sole
   in world coordinates. Check the toe through lift and landing. Mirror
   shoe rotation with heading. Inspect a turn at speed and a pivot at rest.
5. Choose a consistent degree of stretch, drawing cadence and follow-through
   for the piece. To convey fatigue try shorter travel, a longer transfer
   of weight and a lower gaze together. Compare unlabelled versions at
   normal speed before deciding whether the difference reads.

For a small sprite, draw front, three-quarter and profile heads around
the same neck pixel. Move the whole cluster as one. Blink by exchanging
marks within it. Inspect at native scale for recognition and enlarged
for stray pixels. See [the stamp example](helpers.md#draw-at-sprite-resolution)
and [the stride example](helpers.md#start-with-a-captured-stride).
