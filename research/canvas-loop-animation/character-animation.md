# Procedural character animation for canvas-loop

Dated snapshot, 2026-11-21. Written for the boxholder's remark that character motion in canvas-loop sketches "isn't always the best" and the request for helpers that animate people and creatures. This note supersedes nothing.

**Source status.** First draft written from recall; the main citations were then checked against the web on 2026-11-21 (same day). A claim with a URL was confirmed on that page. A claim marked *(unverified)* could not be confirmed: the author's recall, or a secondary source only. Talk videos were not watched, so talk contents beyond the official descriptions stay unverified. Corrections from the check: the Rain World talk's co-presenter is James Therrien (the draft said Adam Roberts); Rory Driscoll's 2016 post could not be found, so the frame-rate-independent formula now cites Scott Lembcke; the Rosen talk's technique list is cut back to what its description supports.

## 1. Summary

- The current busy-square characters use one tool: `sin(frame * k)`. Fixed frequency, symmetric left/right, no state change between "moving" and "idle". That is the cause of the stiff look.
- Four ideas fix most of it: drive the walk cycle from **distance travelled** (no foot skating), add **overlap** (lagged secondary parts), add **anticipation and settle** to every pose change, and make idle events **seeded-irregular** (blinks, glances, fidgets).
- Almost all of this is a pure function of time. The two exceptions (springs that follow a moving target, stepping feet) can also be made pure by replaying a short window of simulation inside `draw`. That keeps looping and seeking intact.
- Recommendation: build a small `creature` module of pure functions in seconds, plus one optional model-state mode for step-triggered legs. Section 5 lists signatures.
- Section 4 critiques the existing code. The worst offenders are instant pose switches on `p.moving`, fixed-cadence legs, a `frame % 190 < 7` blink, and hammer strokes with no anticipation.

## 2. The principles, in code

Source: Thomas and Johnston, *The Illusion of Life* (1981); Richard Williams, *The Animator's Survival Kit* (2001) *(books; not re-read)*. `u` is 0..1 progress, `t` is seconds. All snippets are pure.

- **Anticipation.** A small opposite move before the main move. Frame counts of 3 to 8 at 24 fps (0.12 to 0.3 s) are *(unverified)*; bigger action, longer wind-up.
  ```ts
  function anticipate(u: number, a = 0.2, dip = 0.15): number {   // a = wind-up fraction
    if (u < a) return -dip * ease("in-out", u / a);
    const k = (u - a) / (1 - a);
    return -dip * (1 - k) + ease("out-back", k) * (1 + dip);
  }
  ```
- **Follow-through and overlap.** Parts start late and stop late. Two forms: delay, `part(t) = lead(t - lag)` (pure, grows along a chain); or a damped spring chasing `lead` (section 3.3). Start values: head 2 to 3 frames behind the torso, hands 4 to 6 *(unverified; tune by eye)*.
- **Squash and stretch.** Keep area: `sx = 1/(1+k)`, `sy = 1+k`, with `k = 0.25 * clamp(|vy|/vmax, 0, 1)` for stretch, or a landing impulse for squash. Scale about the feet: `v.at({ translate: feet, scale: [sx, sy] }, ...)`, as `person()` already draws.
- **Arcs.** Interpolate joint **angles** and use forward kinematics. Lerping a hand's x and y gives a straight path, and `v.curve` through three hand points does not change that.
- **Slow in and slow out.** `ease("in-out", u)` exists. `ease.ts` has no settle (damped overshoot) ease; a spring is the better settle.
- **Secondary action.** An independent layer with its own phase, added to the pose, at a non-integer period ratio to the main cycle (section 3.2).
- **Timing and spacing.** Weight lives in timing: heavy things start slowly and stop fast. Give each character `weight` and `snap` constants that scale durations.
- **Pose-to-pose and straight-ahead.** Pose-to-pose is `tween` keyframes (contact, passing). Straight-ahead is simulation for the overlap on top.

## 3. Techniques by area

### 3.1 Walk and run cycles in 2D

**Williams' walk.** Secondary sources confirm the key poses: contact, down, passing, up, and Williams' "contact method" of eight poses per cycle, each step beginning and ending on a contact ([University of Washington animation principles page](https://courses.cs.washington.edu/courses/cse490j/09wi/490j_assignment4/index.html)). Monmouth's tutorial, adapted from the book, puts contacts at frames 1, 13 and 25, passing between them, downs at 4 and 16, and push-offs at 10 and 22, so 12 frames per step and about 1 s per cycle at 24 fps ([Monmouth walk cycle](https://animation.monmouth.edu/instruct/?p=351)). Pose descriptions below (heel strike at widest stance, body lowest at down, highest at passing) are standard walk-cycle teaching; the primary book was not read, so exact frame counts stay unverified.

**Drive the cycle by distance, not time.** If the character's path is a function of time, `s(t)` is the arc length travelled. Then:

```ts
const phase = s / (2 * stepLength);          // 1.0 = one full cycle (two steps)
```

Because phase advances only when the body does, feet do not skate and the walk eases in and out with the motion for free. Stride length scales with leg length: `stepLength ≈ 0.4 * legLength` for a walk, higher for a run *(unverified rule of thumb; tune by eye)*. Cadence follows: `cadence = speed / stepLength` steps per second.

**Leg angles** from the phase `φ = 2π * phase`:

```ts
thigh(side) = A * sin(φ + side * π)                 // side = 0 | 1
knee(side)  = K * max(0, sin(φ + side * π + 0.8))   // bends only in swing; the 0.8 offset times the bend after contact
```

**Foot planting** (needs no IK for a side view). During stance (duty factor 0.6 for a walk, under 0.5 for a run) the foot moves backward at exactly body speed relative to the body. During swing it moves forward on an arc:

```ts
function foot(phase: number, stride: number, lift: number, duty = 0.6) {
  const c = phase - Math.floor(phase);                       // 0..1 within this leg's cycle
  if (c < duty) { const u = c / duty; return [stride * (0.5 - u), 0]; }          // planted: slides back in body space
  const u = (c - duty) / (1 - duty);
  return [stride * (-0.5 + ease("in-out", u)), -lift * Math.sin(Math.PI * u)];   // swing: forward, lifted on an arc
}
```

For a foot-position approach, solve the leg with two-bone IK (section 3.5).

**Bob.** The body is lowest at contact/down and highest at passing, so it bobs **twice per cycle**: `y = -h * cos(2φ)`, with `h` about 3 to 5% of body height for a walk. For a run or a hop use the ballistic shape `y = -h * |sin(φ)|`, which has sharp lows at contact and round highs in flight. The existing code uses `|cos|` for walking, which gives run-style sharp contacts.

**Lean and sway.** Lean the torso into motion by `lean = clamp(speed / vref, 0, 1) * 0.12` rad (walk) to 0.25 (run). Add side sway at half the bob frequency (once per cycle, not twice), and a small head counter-rotation.

**Arms.** Opposite to the legs, at about 60 to 70% of leg amplitude, with the elbow bending more on the forward swing. Hands lag the shoulders by a quarter beat *(unverified; tune by eye)*: `hand = A * sin(φ + side*π - 0.5)`. A symmetric `sin` for arms and legs together looks like a marching toy.

**Start and stop.** With distance-driven phase this is free. Amplitudes must also ease in: multiply swing, lean and bob by `smoothstep(0, vref, speed)`. On a stop, add a **settle**: a spring on lean and a one-step "plant and shift" (the trailing foot closes up over about 0.2 s). Without it the character freezes mid-stride.

Foot-skate removal and stride-from-speed articles: no specific source verified.

### 3.2 Idle life

Breathing, blinks, weight shifts, glances and fidgets are what separate "paused" from "alive".

**Breathing.** A slow signal at 12 to 16 breaths per minute (period 4 to 5 s), with a sharper inhale than exhale:

```ts
const breath = (t: number, period = 4.2) => { const u = (t / period) % 1; return u < 0.4 ? ease("in-out", u / 0.4) : 1 - ease("in-out", (u - 0.4) / 0.6); };
```

Scale chest by `1 + 0.02 * breath`, lift shoulders by about 1% of height. `quillAsleep` uses a pure `sin(frame/30)`, which is symmetric and has a period of about 6.3 s.

**Why a plain sine looks mechanical.** One exact period, one exact amplitude, and every character in phase. Four fixes:

1. **Incommensurate periods.** Sum two or three sines whose periods have an irrational ratio, e.g. `sin(t/3.1) + 0.5 sin(t/1.7 + 1.3)`. The combined signal does not repeat on a human timescale.
2. **Noise.** `v.noise(x)` is seeded value noise in 0..1. Use `v.noise(t * rate, seed) * 2 - 1`. It is continuous and cheap, and random-looking. It is the standard answer for wandering motion *(Perlin, "An Image Synthesizer", SIGGRAPH 1985, and Perlin and Goldberg, "Improv", SIGGRAPH 1996: citations from recall, unverified)*.
3. **Per-character phase and rate.** Seed `phase` and a rate multiplier (`0.9 + 0.2 * rand`) from the character's id.
4. **Jittered grids for discrete events.** See blinks below.

**Blinks.** Adults blink every 2 to 10 s, about 17 per minute in a lab (Bentivoglio et al. 1997, via [Wikipedia "Blink"](https://en.wikipedia.org/wiki/Blink)); reading drops it to 4 to 5 per minute (same page). Average duration is 100 to 150 ms (a UCL researcher, 2005, same page); the Harvard Database of Useful Biological Numbers gives 100 to 400 ms. Rate varies a lot between people: a Malawian study reports mean 16 per minute, range 4 to 33 ([PMC9899223](https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9899223/)). The close/open split (about 70 ms and 120 ms) and the 20% double-blink share are *(unverified)*; they are tuning values, not sourced figures. A pure, stateless generator uses a jittered grid:

```ts
// Event k happens somewhere inside slot k, so no accumulated state is needed.
function blinkAmount(t: number, seed: number, mean = 4): number {
  const k = Math.floor(t / mean);
  for (const j of [k - 1, k]) {                              // the previous slot's blink may still be open
    const start = (j + 0.15 + 0.7 * hash(seed, j)) * mean;
    const dbl = hash(seed, j, 1) < 0.2 ? 0.28 : null;        // 20% double blinks
    for (const s of dbl === null ? [start] : [start, start + dbl]) {
      const u = t - s;
      if (u >= 0 && u < 0.19) return u < 0.07 ? u / 0.07 : 1 - ease("in-out", (u - 0.07) / 0.12);
    }
  }
  return 0;
}
```

The return value is 0 (open) to 1 (closed). Draw the eyelid by amount, not by swapping to a closed-eye curve: an eye at 0.5 reads as a blink in motion. (`hash` is a seeded integer hash. The sketch contract has `v.noise` in `draw` and `u.random` in `update`, but no hash. The helper needs its own, see section 5.)

**Weight shifts.** Every 3 to 8 s, shift hip and shoulders sideways by 1 to 2% of height over 0.5 s with an `in-out` ease, with the shoulders counter-rotating and the head following 0.1 s later. Same jittered-grid generator as blinks.

**Glances and look-at.** Head, then eyes, with lag. In human gaze shifts the eyes move first *(unverified)*, but cartoon animation reads better with the **head leading and eyes arriving slightly after** or the eyes leading the head by a few frames. Either way, use a different spring per layer: eyes half-life 0.05 s, head 0.15 s, torso 0.3 s, each chasing the layer above. Clamp: eyes ±25°, head ±60°. Beyond the clamp, the torso turns. Pick glance targets with the jittered grid.

**Fidgets.** A rare event (every 10 to 25 s): scratch, shrug, look around, tap a foot. Model it as a short keyframed clip (`tween`) triggered from the jittered grid, then layered additively.

### 3.3 Springs, follow-through and smoothing

**Frame-rate independent smoothing.** `x += (goal - x) * 0.1` per frame depends on the frame rate. The fix is exponential decay. Scott Lembcke's post gives `value = lerp(target, value, exp2(-rate * deltaTime))` ([Improved lerp smoothing](https://www.gamedeveloper.com/programming/improved-lerp-smoothing-), 2018). Freya Holmér's talk "Lerp smoothing is broken" (Guadalindie 2024) covers the same problem ([her post announcing it](https://acegikmo.substack.com/p/lerp-smoothing-is-broken)); that page does not state the formula, and the video was not watched. Rory Driscoll's 2016 post could not be confirmed *(unverified)*. In the form `x += (goal - x) * (1 - exp(-λ dt))` with `λ = ln2 / halflife`, the remaining distance halves every `halflife` seconds, and it equals Lembcke's `exp2(-dt / halflife)`. canvas-loop is fixed 60 Hz, so this matters little for stepping. It matters because **half-life is a human-meaningful unit**, and the closed form `goal + (x0 - goal) * 2^(-t/halflife)` is a pure function of time.

**Critically damped spring** (Holden, ["Spring-It-On: The Game Developer's Spring-Roll-Call"](https://theorangeduck.com/page/spring-roll-call), checked 2026-11-21). The page defines `damping = 4·ln2 / halflife` (the 4 is a fudge factor) and `y = damping / 2 = 2·ln2 / halflife`. Its exact update is `j0 = x - c`, `j1 = v + j0·y`, `eydt = exp(-y·dt)`, `x' = eydt·(j0 + j1·dt) + c`, `v' = eydt·(v - j1·y·dt)`, where `c` is the goal (plus `damping·goalVelocity/stiffness`, zero for a still goal). That matches the code below with `t` in place of `dt`:

```ts
const y = (2 * Math.LN2) / h;
// closed form from state (x0, v0) toward constant goal, after time t:
const j0 = x0 - goal, j1 = v0 + j0 * y, e = Math.exp(-y * t);
const x = e * (j0 + j1 * t) + goal;
const v = e * (v0 - j1 * y * t);
```

It never overshoots. For overshoot use the underdamped form `x = goal + e^(-ζωt) (A cos(ω_d t) + B sin(ω_d t))`, `ω_d = ω √(1-ζ²)`, with `A = x0 - goal`, `B = (v0 + ζω A) / ω_d` (Ryan Juckett, ["Damped Springs"](https://www.ryanjuckett.com/damped-springs/): same closed form, checked 2026-11-21; he uses `c1 = x0`, `c2 = (v0 + ωζ x0)/α` with `α = ω√(1-ζ²)`). Pick `ζ` 0.3 to 0.6 for visible follow-through. `ζ` and the period (not a stiffness constant) are the controls to expose.

**A spring is a closed-form function of time if the goal is constant.** That makes event reactions pure: store `(t0, x0, v0, goal)` at the event, then evaluate with `t - t0`.

**Following a moving goal.** No closed form in general. Two options:

1. **Delay line** (pure): `part(t) = lead(t - lag)`.
2. **Window replay** (pure, proposed here, not from a source): critically damped springs forget their history. After `6h` the old state has under 2% effect. Step the spring at 60 Hz from `t - 6h` to `t`, starting from the goal at that time. Cost is `6h * 60` steps per spring per draw: about 20 steps at `h = 0.05 s`, 100 at `h = 0.25 s`. Cheap for a handful of springs. The result matches a live simulation closely. (Whether to draw from a replay or keep state in `update` is Section 6.)

**Chains: tails, hair, scarves, ears.** *(Verlet: Thomas Jakobsen, "Advanced Character Physics", GDC 2001. FABRIK for IK chains: Aristidou and Lasenby 2011. Both citations from recall, unverified.)*

```ts
// verlet step then relax distance constraints a few times
p[i] = p[i] + (p[i] - prev[i]) * damping + gravity * dt * dt;
for (iter of 1..4) for (i of 1..n) pull p[i] toward p[i-1] to restore length[i]
```

Needs state. The pure alternative for a tail is **follow-the-leader by delay**: `joint_i(t) = root(t - i * lag)` plus a travelling wave `sin(ωt - i k)` whose amplitude grows toward the tip. For a scarf or ear on a body that moves along a known path, delay gives the right look (it trails the path) without integration.

**Jiggle.** A body part attached by a spring to the body. Feed the body's acceleration in as the force: `jiggle'' = -k jiggle - c jiggle' - a_body`. Pure version: `jiggle(t) ≈ -spring_response(body velocity change)`, using the window replay on `body.v(t)`.

### 3.4 Reacting to events

Layering model: **pose = base(t) + Σ additive_i(t - t_i)**. Each reaction is a short clip of offsets (not absolute poses) multiplied by an envelope. Base cycles are not interrupted.

- **Startle.** Anticipation then overshoot: a quick 0.06 s crouch, then a jump up and back with `out-back` overshoot over 0.15 s, eyes wide (eye scale 1.3), then a spring settle. Total about 0.6 s.
- **Hop.** Ballistic: `y = h * 4u(1-u)` (a parabola) over `u = (t - t0) / T`, with `T = 2 * sqrt(2h/g)`. Anticipate with a crouch of `0.1 * height` for 0.1 s. Stretch on the way up (velocity-driven), squash on landing.
- **Landing squash.** `k = impact * spring(t - t_land)` using an underdamped spring, so the squash rebounds into a small stretch and settles. Impact is proportional to fall speed.
- **Head turn toward a stimulus.** Set the look-at target at the event time. The layered springs of section 3.2 produce eyes, head, torso lag with no extra code.

Events in canvas-loop arrive as messages in `update` (`mousedown`, `trigger`, errand starts). The model stores `{ kind, t0 }` in an event list; `draw` reads it. Prune an event once its envelope is finished.

### 3.5 Procedural creatures and legs

**Rosen (Wolfire Games) (Wolfire), "Animation Bootcamp: An Indie Approach to Procedural Animation", GDC 2014** ([GDC Vault](https://gdcvault.com/play/1020049/Animation-Bootcamp-An-Indie-Approach)). The official description says it shows simple procedural techniques for interactive, fluid animation with only a few keyframes, with examples from Overgrowth, Receiver and Black Shades. A Polycount commenter notes Overgrowth is largely keyed poses, not purely procedural (secondary, via search). The talk's specific techniques (pose blending, foot IK on terrain) were not confirmed *(unverified; video not watched)*. The takeaway for code-drawn characters follows the description only: **few key poses plus procedural layers.**

**Rain World.** Joar Jakobsson and James Therrien gave "Animating Rain World and its many squishy, stretchy creatures" at the GDC 2016 Animation Bootcamp ([Game Developer page](https://gamedeveloper.com/art/video-animating-i-rain-world-i-and-its-many-squishy-stretchy-creatures); it lists the talk but not its techniques). Jakobsson says in a Unity interview that creatures are built from points in space with a paper-doll set of drawn parts, and that he moved from mixed classical and procedural animation toward mostly procedural ([Unity blog](https://unity.com/blog/exploring-procedural-design-rain-world)). Chain and step-logic details (reused limb and chain code across creatures) are *(unverified)*. The takeaway: build a few reusable parts (a chain, a limb that steps, a head that looks) and compose.

**Step triggering.** A leg owns a foot position in world space. Each tick:

```ts
const rest = bodyPoint(leg.anchor) + bodyVelocity * lead;       // where the foot wants to be
if (!leg.stepping && dist(leg.foot, rest) > threshold && partnersPlanted(leg)) {
  leg.stepping = true; leg.from = leg.foot; leg.to = rest; leg.u = 0;
}
if (leg.stepping) {
  leg.u += dt / stepTime;                                       // stepTime shortens with speed
  leg.foot = lerp(leg.from, leg.to, ease("in-out", leg.u)) + [0, -lift * Math.sin(Math.PI * leg.u)];
  if (leg.u >= 1) leg.stepping = false;
}
```

`partnersPlanted` enforces gait: in a diagonal-pair gait (dog, cat), a leg may step only while its diagonal partner steps too, and not while an adjacent leg is mid-step. This is **model state** (the foot position persists). It is deterministic in canvas-loop because `update` runs every tick.

**Two-bone IK in 2D** (law of cosines):

```ts
function twoBone(root: Vec2, target: Vec2, l1: number, l2: number, bend: 1 | -1): { knee: Vec2; foot: Vec2 } {
  const dx = target[0] - root[0], dy = target[1] - root[1];
  const d = clamp(Math.hypot(dx, dy), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
  const base = Math.atan2(dy, dx);
  const a = Math.acos((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)) * bend;
  const knee: Vec2 = [root[0] + l1 * Math.cos(base + a), root[1] + l1 * Math.sin(base + a)];
  return { knee, foot: [root[0] + d * Math.cos(base), root[1] + d * Math.sin(base)] };
}
```

Pure. Use `bend` to point knees forward (humans) or backward (dog hind legs, birds).

**Spider and centipede legs.** N legs, each with a rest target around the body and the step trigger above. Spider: 8 legs in alternating tetrapods (1,4,5,8 then 2,3,6,7). Centipede: a chain of segments, each with a leg pair, and a **travelling wave** of steps from head to tail (phase `i * 0.1` per segment). Because the wave version is a function of distance, it can be pure; the trigger version is stateful.

**Tails, snakes, fish.** A follow-the-leader chain: head path `P(t)`, segment i at `P(t - i * spacing / speed)`, or sample along the head's recent path by arc length. Add the lateral wave `a(i) * sin(ωt - k i)`, with amplitude `a(i)` growing toward the tail (a fish: small at the head, large at the caudal fin). Render with `v.tube` for thickness varying along the chain. All pure if `P` is.

### 3.6 Ideas from 2D rig tools

Spine, Rive, DragonBones and Unity Mecanim docs were not re-read *(unverified)*. From recall, the ideas worth borrowing:

- **Tracks with alpha and additive blend** (Spine): base on track 0, reactions on higher tracks.
- **A number input as the blend control, and crossfade on every state change** (Rive state machines, Unity blend trees). That removes instant pose switches, and blends idle to walk by speed with the walk phase fixed by distance.

Code-drawn characters have no clips. A "clip" is `(t) => Pose`, a blend is `lerpPose(a, b, w)`, and `Pose` is a record of numbers.

## 4. Critique of the current busy-square characters

Files: `~/src/workstream-exhibits/canvas-brushes/canvas-loop-pieces/busy-square/` (`folk-tea.ts`, `quill-tea.ts`, `house-tea.ts`). Line numbers are from the checkout read on 2026-11-21.

| Where | Weakness | Fix |
|---|---|---|
| `folk-tea.ts` `person()` L79-L80 | `swing = p.moving ? sin(p.stride) : 0`: legs snap from rest to full swing the instant `moving` flips, and snap back on stop. | `gait` with speed-scaled amplitude and settle spring. |
| `person()` L80 | `lift = abs(cos(stride)) * 0.35` bounces with sharp lows and is tied to the leg phase at the wrong frequency ratio for a walk. | `gait.bob` (double-frequency smooth for walk, `abs(sin)` for run). |
| `person()` L97-L100 | Arms swing as the exact mirror of the legs, with no elbow and no lag. Hands move in straight lines. | `gait.arm`: opposite phase, 65% amplitude, quarter-beat lag, FK on angles. |
| `person()` scarf L117 | `p.moving ? 2.4 : 0.2` flips the scarf's trail length instantly. | `trail`/`follow` chain, spring-driven. |
| `person()` feet | `p.stride` is passed in; whether it comes from distance or time was not checked. If it comes from time, feet skate. *(unverified)* | Derive phase from `s(t)` in `gait`. |
| `dog()` L198, `cat()` L223 | `sin(frame * 0.6)`, `sin(frame * 0.4)`: fixed cadence at any speed (skating), two legs only, one shared phase for legs, body bounce and tail. | `gait` for quadrupeds with diagonal pairs and a cadence from speed; tail on `follow`. |
| birds L269-L270, L297, L335 | `peck` triggers on `sin(frame/13 + i*2) > 0.7`: a fixed period, so every bird pecks on the same rhythm. Flap is a fixed frequency. | `idle` jittered-grid events; flap rate from `speed`. |
| `quill-tea.ts` L47 | `blink = frame % 190 < 7`: one exact period for every character, 7 frames long, and a hard swap to a closed-eye curve (L54). | `blink(t, seed)` returning closure 0..1, with doubles. |
| `quill()` L142 | Bob `abs(sin(f * 0.3)) * -2`: same sharp-low shape, period fixed in frames. Idle bob `sin(f/40) * 0.4`: tiny single sine. | `gait` and `idle`. |
| `quill()` L151-L155 | Arm angle is set directly from `arms`/`front`/`back`. Any change of `arms` is a pose pop. Wave is `sin(f/5 + side*2)`, a metronome. | `springTo` per arm angle (half-life 0.08 s); wave as a noisy-rate oscillator. |
| `quillAsleep()` L208 | Breath is `sin(frame/30)`, symmetric, same for all. | `breath(t, seed)`. |
| `house-tea.ts` `swing()` L1229 | Hammer: piecewise linear, lift then strike. No anticipation hold at the top, no hit recoil, no squash. The body does not move with the arm. | `strike(u)` with anticipation, impact hold and recoil; body leans with it. |
| `house-tea.ts` L1253 | Resting expression picks `beam`/`smile` by `sin(f/70) > 0.3`: a periodic flip. | A seeded event from `idle`, with a crossfade. |
| `house-tea.ts` radio L1264 | Dance hop `abs(sin(f/6)) * 5`: no squash, no anticipation, arms fixed at 0.6. | `hop` with squash, and arms by spring. |
| Phase changes (`going`, `there`) | Expression and arm values switch in one frame (L1262-L1275). | Crossfade or spring on every pose parameter. |

`cascade()` (juggling) is already a closed-form function of time and reads well. It needs no change.

## 5. Proposed `creature` helper set

Module: `canvas-loop/src/core/creature.ts`, with `View` exposing the pure parts like `v.tween` does. Time is in **seconds**. A sketch computes `t = model.frame / 60`. **Pure** means a function of its arguments only. **State** means it reads or writes the model.

```ts
// ── Pure of time ──────────────────────────────────────────────────────────
type Gait = { phase: number; bob: number; sway: number; lean: number; leg(side: 0|1): { thigh: number; knee: number; foot: Vec2 };
              arm(side: 0|1): { shoulder: number; elbow: number }; plant(side: 0|1): boolean };
function gait(a: { distance: number; speed: number; stride: number; kind?: "walk" | "run" | "trot"; legs?: 2 | 4 }): Gait;      // pure: distance and speed from the path at t
function idle(a: { seed: number }, t: number): { breath: number; shiftX: number; sway: number; lookYaw: number; fidget: { kind: string; u: number } | null }; // pure
function blink(t: number, seed: number, opt?: { mean?: number; double?: number }): number;                                        // 0 open .. 1 closed; pure
function wobble(t: number, seed: number, opt?: { rate?: number }): number;                                                       // -1..1 incommensurate sines plus noise; pure
function hash(...n: number[]): number;                                                                                            // 0..1 seeded; pure

function spring(a: { x0: number; v0: number; goal: number; halfLife: number; damping?: number /* 1 = critical */ }, t: number): { x: number; v: number }; // closed form; pure
function react(event: { kind: ReactKind; t0: number; strength?: number }, t: number): Partial<Pose>;     // additive offsets; pure given the event
function addPose(base: Pose, ...layers: Partial<Pose>[]): Pose;                                          // layering
function lerpPose(a: Pose, b: Pose, w: number): Pose;

function twoBone(root: Vec2, target: Vec2, l1: number, l2: number, bend: 1 | -1): { knee: Vec2; foot: Vec2 };    // pure
function trail(a: { path: (t: number) => Vec2; lag: number; n: number; wave?: { amp: number; k: number; w: number } }, t: number): Vec2[];  // delay-line chain; pure if `path` is
function follow(a: { target: (t: number) => number; halfLife: number; damping?: number; window?: number }, t: number): number;  // window replay; pure
function lookAt(a: { target: Vec2; eyes: Vec2; layers?: readonly { halfLife: number; limit: number }[] }, t: number): number[];   // eyes/head/torso lag; pure with `follow`

// ── Model state (stepped in `update`) ─────────────────────────────────────
type Feet = { feet: readonly Vec2[]; stepping: readonly (number | null)[] };
function initFeet(anchors: readonly Vec2[]): Feet;
function stepFeet(feet: Feet, a: { anchors: readonly Vec2[]; velocity: Vec2; threshold: number; gait: "diagonal" | "alternate" | "tetrapod" }, dt: number): Feet;  // state; deterministic
function stepChain(chain: Verlet, a: { root: Vec2; gravity: Vec2; damping: number }, dt: number): Verlet;                                 // state; verlet tail/scarf
```

`ReactKind` starts with `"startle" | "hop" | "land" | "nod" | "wave"`. Each is a named clip: a `Pose` of offsets and an envelope.

**When to use which.**

- **Default to pure-of-time.** Gait from distance, idle, blink, springs from a stored event, delay-line tails, window-replay `follow`. A pure `draw` means looping, seeking to frame N and a re-run give identical pixels. `AGENTS.md` for canvas-loop relies on that ("use determinism to verify... spot-check chosen frames against the closed form").
- **Use model state** only when the behaviour depends on history that cannot be replayed from a short window: step-triggered feet on arbitrary terrain, verlet chains that collide, ragdoll. Both are deterministic here (fixed 60 Hz `update`), but they cannot be sought without re-running every tick from frame 0.
- **A looping sketch** that must tile at its loop length should stay pure. If it uses state, the sim must be warmed up for a full loop and then verified to return to its start state, or it will pop at the seam.
- **Path-following characters** (errands in `house-tea.ts`) already have `doing(eps, f)` as a pure function of frame. Use `gait` with `distance = ∫speed` sampled from it. The code already samples `f-4` and `f+4` for velocity; arc length can be sampled the same way, or summed once per errand.

## 6. Dispositions

| Idea | Disposition | Why, tied to canvas-loop |
|---|---|---|
| Distance-driven gait phase | **Adopt** | Fixes foot skating in `person()`, `dog()`, `cat()`, `quill()`. Pure, and `doing(eps, f)` already gives a path. |
| Speed-scaled amplitude and settle on stop | **Adopt** | Fixes the instant `p.moving` snap in `person()` and `quill()`. |
| Seeded irregular blink, double blink | **Adopt** | Replaces `frame % 190 < 7`. Stateless jittered grid. Pure. |
| Breathing with asymmetric envelope, noise-based sway | **Adopt** | Replaces `sin(frame/30)` and `sin(f/40)`. Small effort. |
| Critically damped and underdamped springs, closed form | **Adopt** | Pose changes (arms, expression) and follow-through. Pure from a stored event. |
| Delay-line chains for tails, scarves, snakes, fish | **Adopt** | Pure replacement for the scarf `p.moving` flag and dog/cat tails. |
| Window-replay `follow` for springs on moving targets | **Adapt** | Proposed here, not from a source. Build, then compare to a live-stepped spring in a test before trusting it. |
| Additive reaction layers (startle, hop, land) | **Adapt** | Events already arrive as `Msg`s and errand phases. Store `{kind, t0}` in the model. Start with startle, hop, land. |
| Hammer `strike` with anticipation and recoil | **Adapt** | Replaces `swing()` in `house-tea.ts`. One function; try it first as the exemplar. |
| Two-bone IK, step-triggered feet | **Adapt** | Needed for creatures on uneven ground and many-legged bugs. Pure `twoBone` now; stateful `stepFeet` later. |
| Verlet chains with constraints | **Later** | Only when delay lines fail to read (long hair in wind, collisions). Needs model state. |
| Spine-style tracks with alpha/additive | **Adapt (idea only)** | Becomes `addPose` and `lerpPose` over a numeric `Pose`. No file format. |
| Rive-style state machine, blend-by-number | **Adapt (idea only)** | Crossfade on state change plus idle to walk blend by speed. A full state machine runtime would be a new concept. |
| Rain World / Overgrowth full systems | **Reject** | Scale and goals differ. Take the "few parts, composed" lesson only. |
| Spine, DragonBones, Rive as dependencies | **Reject** | Characters here are code-drawn. A skeleton asset pipeline adds setup for no gain. |
| Full ragdoll or physics character | **Reject** | Out of scope for canvas-loop's deterministic 2D sketches. |
| Perlin gradient noise (vs. `v.noise` value noise) | **Later** | Value noise is enough for wobble. Revisit if banding shows. |

**Next step, if the boxholder wants it.** File an issue under `issues/features/` for `creature.ts` with `gait`, `blink`, `idle`, `spring`, `trail`, `strike`, then rework `person()` as the first consumer and compare frames of before and after. This note does not authorise implementation.

If an adopt or adapt disposition ships, add credit to `ACKNOWLEDGEMENTS.md` per `research/AGENTS.md`.

## 7. Sources

Confirmed by fetch on 2026-11-21:

- Holden, Spring-It-On: https://theorangeduck.com/page/spring-roll-call
- Ryan Juckett, Damped Springs: https://www.ryanjuckett.com/damped-springs/
- Scott Lembcke, Improved lerp smoothing (2018): https://www.gamedeveloper.com/programming/improved-lerp-smoothing-
- Freya Holmér, post announcing "Lerp smoothing is broken" (Guadalindie 2024; formula not on the page): https://acegikmo.substack.com/p/lerp-smoothing-is-broken
- Rosen (Wolfire Games), GDC 2014 talk page (description only): https://gdcvault.com/play/1020049/Animation-Bootcamp-An-Indie-Approach
- Jakobsson and Therrien, GDC 2016 talk page (title and speakers only): https://gamedeveloper.com/art/video-animating-i-rain-world-i-and-its-many-squishy-stretchy-creatures
- Jakobsson interview: https://unity.com/blog/exploring-procedural-design-rain-world
- Blink figures: https://en.wikipedia.org/wiki/Blink ; https://www.ncbi.nlm.nih.gov/pmc/articles/PMC9899223/
- Walk cycle (secondary, after Williams): https://courses.cs.washington.edu/courses/cse490j/09wi/490j_assignment4/index.html ; https://animation.monmouth.edu/instruct/?p=351

Cited from recall, unverified:

- Thomas and Johnston, *The Illusion of Life* (1981); Richard Williams, *The Animator's Survival Kit* (2001).
- Freya Holmér's talk video and its formula; Rory Driscoll's 2016 damping post; Spine, Rive, DragonBones and Unity docs.
- Jakobsen, "Advanced Character Physics", GDC 2001; Aristidou and Lasenby, FABRIK, 2011; Perlin 1985 and Perlin and Goldberg 1996.

Code read in this checkout: `canvas-loop/src/core/ease.ts`, `canvas-loop/src/core/tea.ts`, and `~/src/workstream-exhibits/canvas-brushes/canvas-loop-pieces/busy-square/{folk,quill,house}-tea.ts`.
