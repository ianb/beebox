# Animation principles
<!-- Produced from canvas-loop/facts/animation-principles.yaml at threshold topic; edit the base, not this file. -->

Covers `cli sheet`; the liveliness rubric.

Work in progress: add to this page after each animation session. A fact
names the pattern, why it reads as alive, and the code or default to start
from.

## Start from the helpers

Many of these patterns are already helpers; reach for them before writing
the curve by hand. From `/motion`: `spring` for a settle with overshoot,
`jiggle` for a struck or landing wobble, `wave` and `cycle` with a phase per
item so a crowd does not move in step. From `/creature`: `gait` for a walk
cycle, `strike` for a wind-up and blow, `trail` for parts that lag,
`blink` and `breath`. The sketches this page came from wrote all of these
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
everyone turns to watch (a comet crossing) ties a scene together.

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
- Slow a busy scene down so a viewer can follow one character at a time:
  a solar system of seven characters read better at half the speed.

## Paths

Constant speed along a path reads as a rail. Vary the speed (faster where
it matters, as an orbit speeds up in front of the sun), drift a little off
the path, and lean or stretch a fast thing along its direction of travel.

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
  as the robot sketch did, gives a softer squash.
- **A hop:** a wind-up squash (about 5 frames at 24 fps, `sy` down to
  0.8), a flight stretched along the motion, a landing squash that settles
  as above.
- **Squash from the feet:** `v.at({ scale: [sx, sy], pivot: [0, bottom] })`
  keeps the feet on the ground.
- **A crowd moving up:** each member starts its hop two frames after the
  one ahead of it, so the motion runs through the line as a wave.

## Seamless loops

A loop exported with `cli animate` is seamless only when every periodic
term completes a whole number of cycles per loop. An orbit whose speed
varies stays periodic as `a = θ + e·sin(θ)`. A crowd loops when each
member's state (pose, mood, breathing phase, blink time) is a function of
its place, so one loop is everyone moving up one place. `sway` from
`/creature` never repeats, so it shows a seam in a loop.

## Review

Review motion with `cli sheet <out> --count 8` (one image of eight evenly
spaced frames; on a run that captured fewer, all its captures) or `--frames 86,90,94,98` around a moment, and
`--crop x,y,w,h` for one region across frames. Then ask a fresh reviewer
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
contrast, camera moves. Record what a session learns here.
