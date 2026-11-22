# Helpers canvas-loop sketches write by hand

Survey of 77 sketch files (54 pieces, 13 examples, 10 site files) against `canvas-loop-motion.md` (the draft plan). Dated 2026-11-21.

**Method and caveats.** Counts come from regex greps, so they undercount renamed variants and overcount false matches. "Unique" counts leave out 15 variant copies in `pointer-forest/pass1`, `pass2`, `v3/` and `busy-square/v1/` (about 4,000 lines), which are older versions of the same sketches. Everything is dated in frames, so every "signature" below is the seconds version. Paths are relative to `~/src/workstream-exhibits/canvas-brushes/canvas-loop-pieces/` (written `P/`) or `canvas-loop/src/` (written `official/`).

Already in the library, so not reported: `v.tween`, `tweenPoint`, `ease`, `noise`, `toCanvas`, gradients, `at`, `group`, `clip`, `row`/`column`, `text` wrapping and centring (no sketch wraps words or centres text by hand), `u.random`, `randomChoice`, `record`, and `oklch()`/`color-mix()` parsing (since 2026-11-16, per `pointer-forest/FRICTION.md` F1).

One headline fact: `v.tween`/`v.ease` appear in only 2 unique piece files (`harbour-tea`, `thimble-quay/live-tea`). The other pieces rewrite interpolation by hand. Section 3 asks why.

## 1. Ranked table

Rank is by occurrences times how many folders repeat it. "Plan" is whether the draft plan covers it.

| # | Pattern | Occurrences (unique) | Example file:lines | Plan | Proposed helper (seconds) |
|---|---|---|---|---|---|
| 1 | Sine of time with a per-item phase: `amp * sin(frame / k + i)` (bob, sway, flap, flicker, twinkle) | 153 hits in 18 files; busy-square, thimble-quay, mochi, pointer-forest, official | `P/busy-square/house-tea.ts:1000`, `park-tea.ts:121,517`, `sky-tea.ts:406`, `thimble-quay/layout-tea.ts:134`, `pointer-forest/sketch-tea.ts:170`, `official/site/file-room-clerk-tea.ts:44` | partly: `wave` has no phase and starts at `lo` | `wave(t, period, lo?, hi?, phase?)`; `hop(t, period, amp)` for `abs(sin)` (17 hits, 12 files) |
| 2 | Looping 0..1 phase with a per-item offset: `((frame / P + k / n) % 1)`; and `(f + i*20) % 60` | 22 + 19 hits in 9 files; busy-square (6 files), thimble-quay, official | `P/busy-square/home-tea.ts:848,905,927,933,946`, `square-tea.ts:270,280`, `town-tea.ts:433,445`, `house-tea.ts:980,1081` | partly: `cycle(t, period)` has no offset | `phase(t, period, offset?)` returning `u` in 0..1, negative-safe |
| 3 | "Age since an event" fades and pops: `min(1, age/N)`, `1 - age/N`, `min(1, age/20, (INTRO-age)/40)` | 15 `min(1, x/N)` in 9 files; about 37 files hold an `at`/`born` age; busy-square, mochi, lsystem-jungle, thimble | `P/busy-square/sketch-tea.ts:310-312,334,356,383`, `sky-tea.ts:393`, `harbour-tea.ts:496`, `mochi-must-not-fall/scene-tea.ts:326-327`, `rules-tea.ts:204,294` | yes (`progress`, `within`, `local`), but two-sided fades are missing | `progress(t, span(at, dur), ease)`; add `envelope(t, span, attack, release)` and `fade(t, span)` (= 1 − progress) |
| 4 | Story windows by frame: `f >= A && f < B` and `frame % 600 > 280 && < 400` | 31+ in busy-square (home 10, square 8, harbour 8, park 5) plus modulo windows | `P/busy-square/home-tea.ts:738,745,760,771-782`, `square-tea.ts:329,366,387,391,402,426,447`, `park-tea.ts:361-362` | yes (`series`, `within`) | `within(t, span)`; also `within(cycle(t, period).t, span)` for the repeating window |
| 5 | Polyline walker with speed, waits and arrive/leave times, wrapped to a loop period | 4 separate implementations; 10+ call sites (3 `PIP_ROUTE`, `DOG_W`, `KEEPER_TRACK`, the day routine) | `P/busy-square/track-tea.ts:17-30,50-62,127-150` (`at`, `loop`, `route`); `home-tea.ts:66-107` (`walk(...).to().until()`); `house-tea.ts:172-203,227-256` (`leg`, `along`, `STRETCHES`); `official/site/file-room-path-tea.ts:55-78` (`buildSegs`) | partly: `route`/`along` has no speed, waits, dwell, arrive times or heading-to-pose | see section 2, A |
| 6 | Hash and 1D value noise `hash(x, y, salt)` / `wave(x, salt)`, copied | 3 identical copies in 3 folders; 6 more variants; 139 `hash(`/`rng(` call sites in 28 files | `P/busy-square/paint-tea.ts:16-31`, `mochi-must-not-fall/brush-tea.ts:16-26`, `thimble-quay/ink-tea.ts:5-17`, `mochi-must-not-fall/rules-tea.ts:133`, `lsystem-jungle/lsys-tea.ts:81`, `official/site/file-room-layout-tea.ts:18` | no | `hash(...ns)`, `noise1(x, salt)`; not motion (section 2, B) |
| 7 | Seeded `rng(seed)` (mulberry32) for module-level scatter | 3 byte-identical copies in 3 folders (`diff` empty), busy-square 52 call sites, 4 more copies in forest variants | `P/busy-square/color-tea.ts:31`, `pointer-forest/color-tea.ts:31`, `lsystem-jungle/color-tea.ts:31` | no | `rng(seed)`; `u.random` cannot be used at module load (section 2, B) |
| 8 | Outline wobble `wobble(pts, {seed, amp, step, closed})` | 3 identical copies in 3 folders; 43 call sites (busy-square 41: `town-tea` 24, `harbour` 9, `park` 6) | `P/busy-square/paint-tea.ts:35`, `mochi-must-not-fall/brush-tea.ts:47`, `thimble-quay/ink-tea.ts:42` | no | geometry module (section 2, C) |
| 9 | Numeric toolkit: `clamp01`, `lerp`, `smooth`/`ramp`/`bump`, `mix` | `clamp01` in 8 files (6 folders), `lerp` in 3 folders, smoothstep in 9 files, `ramp`/`bump` in 2 | `P/mochi-must-not-fall/brush-tea.ts:22-29`, `thimble-quay/ink-tea.ts:11-20`, `lsystem-jungle/lsys-tea.ts:78-80`, `pointer-forest/tree-tea.ts:125`, `official/site/file-room-layout-tea.ts:7-16` | partly (clamping lives inside `progress`) | `clamp`, `lerp`, `remap`, `smoothstep`, `mod` (section 2, D) |
| 10 | Colour: `ok(Lch, alpha)`, `toward` (OKLab mix), `shift` | 3 identical `color-tea.ts` in 3 folders (+4 variant copies), 1 own `ok` in `fractal-paint`, RGB `mix/hex/shade` in thimble | `P/busy-square/color-tea.ts:9-26`, `lsystem-jungle/color-tea.ts`, `fractal-paint/sketch-tea.ts:42`, `thimble-quay/ink-tea.ts:22-40` | no | colour module (section 2, E) |
| 11 | Polar and circle points: `cos(i/n * TAU) * r` | `Math.PI * 2` 75 hits in 33 files; `cos(a) *` 49 hits in 17 files; `TAU` defined by hand in a site file | `P/busy-square/sky-tea.ts:220,399`, `thimble-quay/live-tea.ts:711`, `official/site/file-room-layout-tea.ts:5` | no | `polar(cx, cy, r, a)`, `ring(n, cx, cy, r, a0?)` in geometry |
| 12 | Arcs for thrown or flying things: `sin(PI*u) * h`, `4*u*(1-u)*h`, juggling | 9 hits in 6 files; mochi, thimble, busy-square, site | `P/mochi-must-not-fall/rules-tea.ts:199,208`, `thimble-quay/live-tea.ts:331,340,506`, `thimble-quay/town-tea.ts:334`, `busy-square/folk-tea.ts:362-379`, `official/site/file-room-clerk-tea.ts:44` | no | `hump(u)` in motion (section 2, F) |
| 13 | Walk stride, bob, blink on a frame modulus | stride 11 hits in 6 files; blink 17 in 4 files | `P/busy-square/track-tea.ts:33`, `folk-tea.ts:79-80,223`, `quill-tea.ts:47,142-143`, `sky-tea.ts:268` | no (creature helpers deferred) | covered by `phase` + `wave` if stride is distance-driven (section 2, G) |
| 14 | Hit tests: rect, circle `{x,y,r}`, ellipse zone | 6+ definitions in 3 folders; many inline `x >= a && x <= b` | `P/thimble-quay/model-tea.ts:89-208`, `busy-square/track-tea.ts:73`, `busy-square/sketch-tea.ts:151-160`, `mochi-must-not-fall/rules-tea.ts:264`, `cardAt` | no | `inRect`, `inCircle`, `inEllipse` in geometry |
| 15 | Distance and angle: `Math.hypot`, `atan2`, normalize | `hypot` 59 hits in 32 files; `atan2` 6 files; 6 `dist` defs | `official/site/file-room-clerk-tea.ts:67-70,94` (two-bone IK), `P/busy-square/square-tea.ts:302,461` | no | `dist`, `angle`, `unit` in geometry |
| 16 | Decaying shake / exponential memory | 27 `shake` hits in 5 files; `exp(-` 3 hits | `P/mochi-must-not-fall/scene-tea.ts:326-328`, `sketch-tea.ts:105`, `busy-square/house-tea.ts:334` | no | `decay(t, span, amp)`; deferred (section 2, F) |
| 17 | Day/night and other hour-of-day ramps | 2 folders | `P/thimble-quay/model-tea.ts:53-65`, `busy-square/house-tea.ts:82-99` | yes via `tween` on hours | no new helper (section 3) |
| 18 | Per-tick physics: `vy += GRAVITY`, follower `x += (target - x) * 0.035` | gravity 3 official examples + mochi; follower 3 hits | `official/examples/bounce-tea.ts:36-43`, `sound-tea.ts:57-58`, `P/thimble-quay/layout-tea.ts:209`, `busy-square/sketch-tea.ts:77` | no, excluded by plan | leave out (section 2, F) |

Patterns checked and not worth a helper: word wrap and text centring (the library does them), speech bubbles (three versions with different layout and timing: `busy-square/house-tea.ts:913`, `sketch-tea.ts:309`; they are drawing, not motion), grids (58 hits, all mochi's board geometry), shadows (one `groundShadow`), facing flip (`scale: [flip, 1]` appears about 6 times but it is one expression), `wrapDx` for a wrapping sky (one file).

## 2. Top patterns the plan does not cover

### A. Walker routes with speed, waits and arrival times (rank 5)

This is the largest single piece of hand-built machinery. `busy-square` has three unrelated implementations of the same thing, and `file-room-path-tea.ts` has a fourth, and each answers three questions: where is the walker at time `t`, when does it reach stop `i`, and how fast is it moving.

- `track-tea.ts:127` `route(pts, {speed, waits, start})` returns `{track, arrive[], leave[]}`. Story code then reads `PIP_ROUTE.arrive[3]` (`park-tea.ts:229`, `harbour-tea.ts:256`, `square-tea.ts:46`) to time later events.
- `home-tea.ts:66` `walk(start).to(q, speed).until(frame).wait(n).ride(...)` builds the same keyframes with a fluent builder; `DOG_W` chains 7 legs (`home-tea.ts:601-607`).
- `house-tea.ts:172` `leg(pts, speed)` with a slower speed for stairs, then `STRETCHES` (`:234`) stretches stay times so the day sums to `PERIOD`.
- `pose(track, frame)` (`track-tea.ts:28`) samples the track at `frame ± 4` to get heading, speed and `moving`, then `stride: frame * min(1.4, speed) * 0.3`.

The plan's `route(points)`/`along(r, distance)` gives arc length only. What sketches need is a walk made of stops:

```ts
interface Stop { at: Vec2; wait?: number; speed?: number }   // seconds; speed in px/s for the leg INTO this stop
export function walk(stops: readonly Stop[], o?: { start?: number; speed?: number }):
  { span: Span; arrive: readonly number[]; leave: readonly number[] };   // plain data
export function at(w: Walk, t: number): { p: Vec2; heading: number; speed: number; moving: boolean; stride: number; stop: number };
```

`stride` is accumulated distance (distance walked divided by stride length), so a walker that slows down slows its legs; today's `frame * min(1.4, speed) * 0.3` only scales the rate and jumps when speed changes. `arrive[i]`/`leave[i]` are seconds, so they feed straight into `series`/`after`. Belongs in `motion`, as the plan's `route` slice grown by waits and speeds. The plan's `loop` need (`PERIOD` wrap) is `phase`/`cycle` applied to `t` before `at`.

### B. Seeded hash and rng at module scope (ranks 6 and 7)

`View.noise` and `Util.random` exist, but neither reaches module level or helper files that get no `View`/`Util`. The pieces copy the same 12-line `hash(x, y, salt)` into `paint-tea.ts`, `brush-tea.ts` and `ink-tea.ts`, and the same 9-line `rng(seed)` into three `color-tea.ts` files. Use is heavy: busy-square calls `rng(` 52 times (`randomLook(rng(631), 1)`, scatter at load); thimble calls `hash(` 43 times, mostly to wobble things deterministically per shape.

Signature: `hash(...n: number[]): number` (0..1, salt as a trailing argument), `rng(seed: number): () => number`, `noise1(x: number, salt?: number): number` (smooth, -1..1). These are pure and fit the `motion` import rule, but they are not motion. Put them in a sibling pure subpath, for example `@ianbicking/canvas-loop/random`, which also lets `View.noise` and `SeededRandom` (`core/prng.ts:5`) share one hash.

### C. Outline wobble (rank 8)

`wobble(pts, {seed, amp = 1.2, step = 10, closed = true})` resamples a polygon every `step` px and pushes each point along its normal by `wave(distance, seed) * amp`. Three folders carry identical code (`paint-tea.ts:35`, `brush-tea.ts:47`, `ink-tea.ts:42`), and `town-tea.ts` alone calls it 24 times. It is geometry plus `noise1`, with no time input. Goes in a geometry module with `polar`, `ring`, `dist`, `angle`, `inRect`, `inCircle`, `inEllipse`, and `resample`. Needs `Vec2` from `core/paint.ts`, so the module imports types only.

### D. Numeric toolkit (rank 9)

Every folder redefines `clamp01`, and four define `lerp` and `smooth` (`brush-tea.ts:22-29`, `ink-tea.ts:11-20`, `lsys-tea.ts:78-80`, `file-room-layout-tea.ts:7-16`). `thimble-quay/ink-tea.ts:23` adds `ramp(x, a, b)` = smooth(clamp01((x−a)/(b−a))), which `nightOf` calls three times. Signatures: `clamp(x, lo = 0, hi = 1)`, `lerp(a, b, t)`, `remap(x, a, b, c, d, ease?)`, `smoothstep(e0, e1, x)`, `mod(x, n)` (the `((x % n) + n) % n` idiom appears in `track-tea.ts:20,57`, `house-tea.ts:82`, `folk-tea.ts:367`). Put these in `motion`: they are the parts `progress` is built from, one more module for six one-liners costs more than it saves.

### E. Colour (rank 10)

Three `color-tea.ts` files are byte-identical and a fourth reimplements `ok`. The library now parses `oklch()`, so the remaining need is the value side: `oklch(l, c, h, a?)` to a string, `mixOklab(a, b, t)` (the `toward` function, which uses OKLab-straight mixing to keep hue from swinging through grey), and `shift(c, dL, dC, dh)`. Colours are plain triples, which keeps them valid in a `Model`. Belongs in a colour module, `@ianbicking/canvas-loop/colour`. Not motion.

### F. Arc, decay, and per-tick physics

- **`hump(u)`**: `sin(π·u)`, 0 to 1 to 0. Used as lift on a flight between two points (`rules-tea.ts:199`: fly the ink to the well with `- sin(PI * u) * 60`; `thimble-quay/live-tea.ts:340,506`; `file-room-clerk-tea.ts:44`). With `lerp` and `progress` it is enough: `lerpPoint(a, b, e) - hump(u) * h`. Add `hump` to `motion` and skip a "thrown object" helper, since each site mixes its own parameters. `cascade` (`folk-tea.ts:362`, juggling) is sketch-specific.
- **`decay(t, span, amp)`** for shake: mochi alone (`scene-tea.ts:326-328`), plus `house-tea.ts:334`. Two sketches; defer. `springSettle` in the plan already covers settle shapes.
- **Per-tick integrators** (`vy += GRAVITY`, follower factor 0.035): appear in official examples and 2 pieces, written in `update`, where they belong. The plan rightly leaves them out. One note: those constants are per tick (per 1/60 s), so seconds-on-the-tick will make `GRAVITY` look wrong in px/s². Export `TICKS_PER_SECOND` (the plan does) and say in `TEA.md` that per-step constants stay per step.

### G. Creature loops (rank 13)

`blink` is `frame % 190 < 7` (`quill-tea.ts:47`) or `% 50 < 6` (`sky-tea.ts:268`): in seconds, `cycle(t, 3.2).t < 0.12`. That already works with the plan's `cycle`, so no helper is needed. Stride, bob and `armsUp` use `sin` of a frame rate (`quill-tea.ts:142-143`: bob is `abs(sin(f * 0.3)) * -2`; `folk-tea.ts:223`). They are `wave`/`hop` with a phase, or stride from section 2 A. The plan defers creature helpers to a second plan; this survey supports that: the shared part is rank 1, 2 and 5, not a "creature" noun.

## 3. Plan helpers whose real usage suggests a different shape

1. **`cycle` needs an offset, and mostly wants only `u`.** Of 41 modulo-time uses, the dominant forms are `((frame / P + k / n) % 1)` (11 sites) and `(frame + i * s) % P` (22). All want a 0..1 phase with a per-item offset and negative-safe wrapping. `Cycle {i, t, u}` is right for the "which pass" cases (`file-room-tea.ts:54` loop count, `house-tea.ts` day loop) but the common call is `phase(t, period, offset)`. Keep `cycle`, add `phase`.
2. **`wave` needs a `phase`, and the default shape should be signed sine.** Of 153 time-sines, almost all are `amp * sin(...)` around zero with a per-item `+ i` or `+ seed` phase. The plan's `wave` is a cosine that starts at `lo`. That fits "pulse between lo and hi" (the 4 `0.5 + 0.5 * sin` sites) but not sway. Offer `wave(t, period, lo, hi, phase)` with `lo = -1, hi = 1` as the defaults of a named `sway`, or document the pattern. Also: 17 `abs(sin)` hops (`park-tea.ts:366`, `quill-tea.ts:142`), 5 `max(0, sin)` blink-on (`park-tea.ts:517`, `thimble-quay/live-tea.ts:572`). These are shapes of `wave`, not new helpers: `hop` and a half-wave rectify are one line each over `wave`, so name `hop` only.
3. **`progress` defaults.** Real use is linear (`min(1, age/N)`, 15 sites) or smoothstep (`t * t * (3 - 2 * t)` hand-written in 6 files across 4 folders; mochi `rules-tea.ts:197`, `file-room-act-tea.ts:51`). The existing `in-out` is a cubic, not smoothstep, so those 6 sites will not match it. Add `smooth` (smoothstep) as a named ease and consider it the default for `progress` and `tween`.
4. **`tween` needs a wrap option, and sketches avoid `v.tween` because it needs a `View`.** `track-tea.ts:17-30` is `tweenPoint` with wrap-around at `PERIOD`; `file-room-act-tea.ts:45` is `tweenPoint` with smoothstep. Both are used in `update` or helper files that have no `View` (`v.tween` appears in 2 unique piece files). The plan re-exports `tween` from `motion`, which fixes the reach. Add `tween(keys, t, ease, {wrap: period})`, which would delete `track-tea.ts:at`.
5. **`series` and `bound` fit the day schedule, but the stay times stretch.** `house-tea.ts:234-256` computes walk times first, then scales the stay times so the whole day equals `PERIOD`. A `series` with fixed durations does not express "fill the rest". Add `fill(start, end, parts)` (parts with weights) or document the pattern. Only one sketch needs it today, so low priority.
6. **Two-sided fades.** `sketch-tea.ts:311-312,334` and `house-tea.ts:1027` write fade-in times fade-out by hand (`min(1, age/20, (INTRO - age)/40)`). `envelope(t, span, attack, release)` would replace them; the plan's single `progress` handles only one end.
7. **`within` with a repeating window.** `frame % 600 > 280 && frame % 600 < 400` (`square-tea.ts:206,408,411`, `home-tea.ts:771-782`) is `within(cycle(t, 10).t, span(4.7, 2))`. The plan covers this by composition; the docs example should show it.
8. **Hour-of-day curves are `tween`.** `nightOf` (`model-tea.ts:53-58`) and `daylight` (`house-tea.ts:82-86`) are keyframes `[[5,1],[7.5,0],[17.5,0],[20.5,1]]` in disguise. No new helper, but the example sketch should show it.

## 4. Near-duplicates across folders that could become shared helpers

| Duplicate | Where | Notes |
|---|---|---|
| `color-tea.ts` (`ok`, `toward`, `shift`, `rng`) | byte-identical in `busy-square`, `lsystem-jungle`, `pointer-forest` (+3 more in forest variants) | One colour module plus one rng export removes 3 + 4 copies |
| `hash` + `wave` (1D noise) + `clamp01` + `lerp` + `smooth` | `busy-square/paint-tea.ts`, `mochi-must-not-fall/brush-tea.ts`, `thimble-quay/ink-tea.ts` | The same file written three times; `mochi` and `thimble` even share the comment |
| `wobble(pts, {seed, amp, step, closed})` and `blob` | same three files | Identical signature |
| `clamp01` only | `pointer-forest/tree-tea.ts:125`, `lsystem-jungle/lsys-tea.ts:78`, `official/site/file-room-layout-tea.ts:7` | Plus the hand-rolled `Math.min(1, Math.max(0, x))` inline in 25 files |
| Route/walk with waits | `track-tea.ts`, `home-tea.ts`, `house-tea.ts`, `file-room-path-tea.ts` | Section 2 A |
| `hash` as `sin`-fract (`sin(n * 127.1) * 43758`) | `file-room-layout-tea.ts:18`, `lsys-tea.ts:81` | A third hash algorithm; one shared hash would replace it |
| Speech bubble with measured text and fade | `house-tea.ts:913`, `sketch-tea.ts:309` | Layout and timing differ; leave as sketch code |
| `Hit {x, y, r, says}` circle hit-testing | `busy-square/track-tea.ts:73-83`, `sketch-tea.ts:151`, `mochi rules-tea.ts:264` | Fits `inCircle`; the `Hit` record is the sketch's own |
| `stepBalloon` / `panStep` follower | `thimble-quay/layout-tea.ts:208`, `busy-square/sketch-tea.ts:77` | Two sites; leave out |

## Suggested order

1. `motion`: add `phase`, `hump`, `envelope`, `fade`, the `smooth` ease, a `phase` argument on `wave`, a `wrap` option on `tween`, and `clamp`/`lerp`/`remap`/`smoothstep`/`mod`.
2. `motion`: grow `route` into `walk`/`at` with stops, waits, speeds, arrival times and distance-driven stride (replaces 4 implementations).
3. A pure `random` subpath (`hash`, `rng`, `noise1`), a geometry subpath (`wobble`, `polar`, `ring`, `dist`, `angle`, `inRect`, `inCircle`, `inEllipse`), and a colour subpath (`oklch`, `mixOklab`, `shift`). Each is pure, so each fits the same import-lint allowance as `motion`.
