---
title: "canvas-loop: small API additions from the PixiJS survey"
status: implemented
workstream: canvas-brushes
issues: []
---
# canvas-loop: small API additions from the PixiJS survey

**Implemented** on `worktree-canvas-brushes`, tracks A to H in order, each a
code commit and a docs commit, then the cross-model review fixes. The
boxholder settled the open questions: the context menu stays (option 1), a
two-radius blur in a picture body is refused, and track A fixes the `checkAt`
tuple gap for every list key. Changed lines, generated docs left out: about
2,250 new or changed and 70 moved, review fixes included; the count passed
2,000 during track H, after the stop line.

This plan adds eight small features to the canvas-loop sketch API. They come
from the ranked list in `research/pixijs-features/README.md`. Each track lands
on its own: code, tests, then facts and the docs produced from them.

**Issues addressed:** none. Searched `issues/` (features, deferred,
exploration, closed) for `canvas-loop` together with `wheel`, `pivot`, `tint`,
`particle`, `emitter`, `dashOffset`, `miter`, `modifier`, `double-click`,
`hit area`, `geometry`, `per-axis`, `segment intersection` and `roundRect`. The
only canvas-loop matches were two closed items
(`issues/closed/features/2026-11-21-box-tsc-resolves-canvas-loop-helpers.md`,
`issues/closed/exploration/2026-07-13-canvas-tight-loop-agent-programming.md`),
neither about these features. The open canvas-loop issues from the same survey
(`canvas-loop-canvas-text-dom-mirror`, `canvas-loop-styled-text-wrap`,
`canvas-loop-declared-font-files`, `canvas-loop-fading-trail`) are out of
scope by the boxholder's decision.

## Design

No design section: these are API additions for sketch authors, who are
agents. Nothing changes what a person meets in a box, except that a figure
author can now use the new options.

## Smallest fix and budget

The smallest fix is each feature alone, as its own commit: no shared
infrastructure joins them. The plan has eight tracks (A–H, under *Tracks /
scope*).

Estimated changed lines (additions plus deletions):

| Track | Source and tests | Authored docs (facts, README) | Generated docs |
|---|---|---|---|
| A. `pivot` in `v.at` | 50 | 8 | 10 |
| B. `multiply` on `v.place` | 90 | 10 | 12 |
| C. Per-axis `blur` | 160 | 6 | 8 |
| D. `/geometry` values | 290 | 30 | 30 |
| E. `emit` in `/motion` | 270 | 25 | 30 |
| F. Stroke details | 310 | 14 | 16 |
| G. Pointer details | 380 | 30 | 20 |
| H. `hitPad` | 250 | 12 | 14 |
| **Total** | **1,800** | **135** | **140** |

Source, tests and authored docs total about 1,935 lines. This is just under
the 2,000-line BIG CHANGE line. Track G and track F drive the size: G touches
the DOM adapter, both runtimes, the events file and the transcript; F needs
a Canvas2D parity sheet. The tracks land in the order below. If the running
count of changed lines (source, tests and authored docs) passes 2,000 before
track H, stop and ask the boxholder before H: it is the most separable track.

Spread of each changed signature or type:

- `Pointer` (`canvas-loop/src/core/tea.ts:137`): built in two runtime places
  (`src/browser/runtime/engine.ts:339`, `src/headless/tea-runtime/runner.ts:294,300`)
  and in two tests that write mouse `Msg` literals
  (`test/examples/sound-tea.test.ts:49`, `test/core/engagement.test.ts:9`).
  Readers are every sketch. The new fields are optional in the type, so
  neither readers nor these literals change.
- `TeaScriptEvent` (`src/headless/tea-events.ts:6`): parsed in one place, also
  the type of the browser's recorded log (`src/browser/runtime/engine.ts:62`).
- `View.roundRect` (`src/core/tea.ts:227`): one implementer
  (`src/scene/recorder/view.ts:184`). Widening `radius` to accept a list breaks
  no caller.
- `AtOptions`, `PlaceOptions`, `Style`, `Effects`: optional keys only, so no
  caller changes.

## Stated preferences this plan trades against

- The boxholder: "yes, docs and then the small API additions". Not in scope:
  screen readers, fonts, styled text and fading trails.
- `canvas-loop/AGENTS.md:10-11`: "The docs are produced from facts/ … edit the facts, not `docs/`." (the link markup is left out)
- `canvas-loop/AGENTS.md:38`: "Add an example only when it shows what the docs do not." No track adds an example.
- `canvas-loop/docs/start.md`, "Drawing": "The calls keep the Canvas2D and p5
  names and argument order." Track F follows Canvas2D for `roundRect` radii,
  `dashOffset` (`lineDashOffset`) and `miterLimit`.
- Determinism: `canvas-loop/AGENTS.md:21` "A re-run reproduces the exact
  pixels." Every track keeps a headless run a pure function of the sketch, the
  events file and the seed.
- Bias toward strict (boxholder preference): every new key is checked at the
  call; a bad value is a `SketchUsageError` naming the call and the key.
- Minimize invented concepts (boxholder preference): track B adds one key
  beside `tint` instead of a tint mode; track H adds one number instead of a
  hit-shape language.
- Library code keeps the preset's two-parameter cap:
  `personal-vibe-check/preset/enabled-rules.ts:323` `"max-params": ["error", 2],`.
  Only sketches lift it (`canvas-loop/eslint.config.ts:39` `"max-params": "off",`
  inside `sketchLineBudget`). New helpers with more arguments use the rest-tuple
  form that `src/core/geometry.ts:19` already uses:
  `export function lerpPoint(...args: [a: Vec2, b: Vec2, u: number]): Vec2 {`.

## What already exists

All paths below are relative to `canvas-loop/` unless they start with
`beebox/` or `research/`.

**One renderer.** There is no Canvas2D drawing path. `RENDERER.md:23`: "4. The
frame is drawn on WebGPU: the browser's, or Dawn headless." A search for
`getContext("2d")` in `src/` found image decoding
(`src/browser/scene/image-decode.ts:39`), the diff tool (`src/headless/diff.ts`),
the capture writer (`src/headless/recorder/capture.ts:18`), the CLI
(`src/headless/cli/main.ts:104`), checkpoint pages
(`src/headless/checkpoint/page.ts:55`) and the text measurer and colour
parser (`src/device/open.ts:66,71`); the review also found zoom crops and
headless image decoding. All are tooling, decoding or measuring; none draws
a scene. So "both renderers" in this plan means the one
GPU lowering, run by the browser's WebGPU and by Dawn. The second consumer of
shape geometry is the CPU hit test, `src/scene/hit.ts`, which must agree with
what the GPU draws.

**Canvas2D as a test oracle.** The plain-shape parity sheet compares the GPU
against a frozen Skia render: `test/gpu/shapes.ts:3-4` "The Skia painter's
render of the same cells is frozen in test/fixtures/scene-parity/shapes.png."
The Skia painter is deleted, but `@napi-rs/canvas` (`package.json:76`
`"@napi-rs/canvas": "1.1.0",`) is a Skia Canvas2D. A probe
(`scratch/small-api/napi-probe.ts`) confirmed that it has `roundRect` with a
radii list, `lineDashOffset` and `miterLimit` (default 10). Its output:
`roundRect function lineDashOffset true miterLimit 10`; a `roundRect` with
radii `[0, 12, 0, 12]` left the top-left corner filled (alpha 255) and the
top-right corner empty (alpha 0); a dashed line `[10, 10]` with offset 5 was
on at x = 2 and off at x = 7. Track F uses this library as a live reference.

**Parity measure.** `test/gpu/compare.ts:1-6` holds the pass rule ("flat" 99%
within 4/255, edge mean under 0.15). Reuse.

**Track A (`pivot`).** `src/core/paint.ts:140-150` `AtOptions` has
`translate`, `rotate`, `scale`, `skew`, `matrix`, `name`. The one composer is
`src/scene/mat.ts:54` `export function matrixOf(at: AtOptions): Mat {`, which
applies matrix, translate, rotate, skew, scale in that order (lines 55-67).
Its callers: `src/scene/recorder/view.ts:252` (the `at` node),
`src/scene/recorder/helpers.ts:51` (`v.toCanvas`), `src/scene/bounds.ts:181,246`
(translate only). Key check: `src/scene/recorder/checks.ts:100`
`const AT_KEYS = ["name", "translate", "rotate", "scale", "skew", "matrix"];`
and the finite-number check at lines 103-121. Reuse all; add one key.

**Track B (`multiply`).** `src/core/paint.ts:346-347`: "A colour the
picture's colours move toward, by the colour's alpha … the picture's alpha is
kept." The shader applies it at `src/gpu/shader-draw.ts:165-166`:
`// A placement's tint: the colours move toward it by its alpha, the layer's alpha kept (zero: no tint).`
`s = vec4f(mix(s.rgb, d.color.rgb * s.a, d.color.a), s.a);`, and again for
the warped pixels path (`src/gpu/shader-draw.ts:175`). The tint rides in the
record's colour slot: `src/gpu/records.ts:147-148` "A layer has no paint: its
colour slot holds the tint." The slot after it, `inv0`
(`src/gpu/shader-draw.ts:71` `box: vec4f, tgt: vec4f, color: vec4f, inv0: vec4f, …`),
is read only by `paint()` (`src/gpu/shader-draw.ts:137`, a grep for `inv0`
found no other reader), which layer records (src 1, 2, 6) do not call. Two
lowering sites set `tint`: `src/gpu/lower.ts:302` and
`src/gpu/place-pictures.ts:84`. Batching:
`src/gpu/draws.ts:143` "Consecutive draws with one fixed-function pipeline and
the same textures go out as one instanced draw." Per-record data does not
break a batch; only pipeline or texture changes do. Checks and copies:
`src/scene/recorder/style.ts:18` `PLACE_KEYS`, `:176-186` `resolvePlace`,
`src/scene/recorder/checks.ts:171` (colour parse), `src/scene/outline.ts:142`
(scene outline text). Reuse; add one colour beside `tint`.

**Track C (per-axis blur).** `src/core/compose.ts:111-112`
`/** Gaussian blur radius. */ readonly blur?: number;`. The plan multiplies it
by the device scale per axis: `src/gpu/effects.ts:84`
`const blur = times(scale, effects.blur ?? 0);`, where `Sigma` already has
`x` and `y` (`src/gpu/effects.ts:48` `const times = (s: Sigma, k: number): Sigma => ({ x: s.x * k, y: s.y * k });`)
and `blur2` blurs each axis with its own σ (`src/gpu/fx.ts:55`, `:101`
`kernels: { x: kernelOf(a.sigma.x, k.x), y: kernelOf(a.sigma.y, k.y) }`).
`axisScales` (`src/scene/mat.ts:74-87`) returns the device scale per axis for
an axis-aligned transform and a quarter turn, returns a round `{ x: s, y: s }`
for any rotation with a uniform scale, and throws for a rotated non-uniform
scale or a skew. Other readers of `effects.blur`: `src/scene/bounds.ts:77`
(reach) and `src/scene/recorder/style.ts:66` (range `["blur", 0, MAX_BLUR]`).
A grep for `effects.blur`, `e.blur` and `"blur"` in `src/` found no other.

**Track D (`/geometry`).** `src/exports/geometry.ts:4` exports
`angle, box, dist, lerpPoint, polar, ring, twoBone, wobble` from
`src/core/geometry.ts` (107 lines). Path flattening for sketches exists in
`src/core/contours.ts` (`pathContours`, imported by `src/core/shapes.ts:6`).
`src/scene/hit.ts:69-84` has a nonzero `winding` on flat rings; it is renderer
code on `number[]` rings, so the helpers do not import it.

**Track E (`emit`).** `src/exports/motion.ts:1-5`: "pure functions of time in
seconds … every export is a pure function, a constant, or a type, so it
carries no capability and no state." Seeded values: `src/core/random.ts`
(`hash`, `noise1`, `rng`), already imported by core code
(`src/core/geometry.ts:6` `import { noise1 } from "./random.js";`). The helper
list is `src/core/helper-modules.ts:8`
`export const HELPERS = ["motion", "random", "geometry", "color", "creature"] as const;`.
Placements of one picture batch (`src/gpu/draws.ts:143`); the survey measured
3000 placements at 2 GPU draws a frame and about 2.6 µs of CPU each
(`research/pixijs-features/README.md`, "Particles: what exists"). Not
re-measured here: no decision below depends on the number.

**Track F (stroke details).** Style keys:
`src/scene/recorder/style.ts:16` `const STYLE_KEYS = ["fill", "stroke", "weight", "brush", "gesture", "blend", "erase", "dash", "cap", "join", "material", "effects", "name"];`.
Dash check: `:117-125` (`copyDash`, brushed strokes refused at `:123`).
Dashing: `src/scene/geometry/dash.ts:1-2` "with today's Canvas2D semantics
(`setLineDash`, offset 0)"; the start state is fixed at `:34-35`
`let left = pat[0] ?? 0;` `let cur: number[] | undefined = [...at(0)];`, and the
closed-seam rule assumes it at `:69` `const seam = poly.closed && (pat[0] ?? 0) > 0;`.
Miter: `src/scene/geometry/stroke.ts:12` `const MITER_LIMIT = 10;` and `:94`
`if (j.join === "miter" && cosHalf > 1 / MITER_LIMIT) {`. The limit's reach is
hard-coded twice: `src/scene/bounds.ts:86`
`return s.join === "miter" && hasCorners(g) ? 5 * s.weight : s.weight;` and
`src/scene/hit.ts:145` `const reach = n.style.stroke === undefined ? 0 : 5 * n.style.weight;`.
The GPU's stroke cache key lists the stroke fields:
`src/gpu/shape-geometry.ts:39`
`` `s|${geomKey(g)}|${s.weight}|${s.cap}|${s.join}|${s.dash?.join(",") ?? ""}|${linearKey(m)}` ``.
Both the GPU (`src/gpu/shape-geometry.ts:42-44`) and hits
(`src/scene/hit.ts:152-158`) call `dashPolys` and `strokeRings`, so one change
reaches both. `roundRect`: `src/scene/recorder/view.ts:184-187` clamps one
radius (`const r = Math.max(0, Math.min(radius, Math.abs(w) / 2, Math.abs(h) / 2));`)
and calls `roundedRect` (`src/scene/recorder/style.ts:189-197`), which takes
one `r`.

**Track G (pointer details).** The message: `src/core/tea.ts:137-145`
`export interface Pointer { x: number; y: number; target: string | undefined; targets: readonly string[]; }`,
used by the three mouse variants (`:155-157`). The browser input:
`src/browser/canvas-dom.ts:23-26` sends only position
(`runtime.pointer({ type, x: p.x, y: p.y });`); it already receives
`PointerEvent`s (`:63-70`). The browser runtime queues the intent
(`src/browser/runtime/engine.ts:219-221`), logs it as a `TeaScriptEvent`
(`:308-310` `const entry: TeaScriptEvent = { frame: this.#frame, ...intent }; this.#log.push(entry);`),
and builds the `Msg` (`:333-339`). The log is what `eventsJSON()` (`:228`)
returns: a recording that replays headless. Headless: the events parser
`src/headless/tea-events.ts:127-142` reads `x`, `y`, `target` and ignores
any other key; `mouseleave` and `mousepath` already refuse unknown keys
(`:146-147`, `:180-181`). The headless runner builds the `Msg` at
`src/headless/tea-runtime/runner.ts:286-301`. The transcript text is
`describeInput` (`src/core/engagement.ts:54-60`). The browser's emitted events
reach Bee Box as plain objects
(`beebox/src/frontend/test/lib/figure-canvas-loop.test.ts:90`
`onEvent?.({ frame: 1, type: "mousedown", x: 180, y: 216, handled: ["add-weight"], changed: true, targets: ["pan-left"] })`);
extra fields are additive there.

**Track H (`hitPad`).** The hit walk is `src/scene/hit.ts`; its `Here`
(`:31-36`) carries the point, the transform to canvas, `ground` and `names`.
Names live on five node kinds (`:43-45` `nameOf`). The idiom it replaces is a
core fact: `facts/input-hits.yaml:70-71` "draw a larger `fill: "transparent"`
shape under the same name." Option key lists that hold `name`:
`STYLE_KEYS`, `GROUP_KEYS`, `PLACE_KEYS` (`src/scene/recorder/style.ts:16-18`),
`AT_KEYS` (`src/scene/recorder/checks.ts:100`), the flow `KEYS`
(`src/scene/recorder/flow.ts:14`), and `v.text`'s options (`src/scene/recorder/text.ts`).

**Docs.** `facts/PRODUCE.md` is the procedure: edit `facts/<name>.yaml`,
produce `docs/` at threshold `topic`, run
`FACTS_THRESHOLD=topic node --import tsx --test test/docs/facts.test.ts test/docs/facts-coverage.test.ts`,
then a fidelity pass by a fresh model. The events file format is in
`README.md` (hand-written; `README.md:118-137`), not in the facts.
`test/docs/facts-coverage.test.ts` requires every `View` member and every
helper module to be named in a fact; it does not check helper function names.

## Prior art (external)

- PixiJS `Container.pivot`: the pivot point is moved to `position`, so setting
  `pivot` alone shifts the drawing. https://pixijs.download/release/docs/scene.Container.html
  — evaluated-only. Track A uses the CSS `transform-origin` meaning instead
  (the pivot stays where it is), because the survey's stated slip is the
  translate-rotate-translate pair: https://developer.mozilla.org/en-US/docs/Web/CSS/transform-origin.
- PixiJS `Sprite.tint` multiplies the texture colour by the tint. Source:
  https://github.com/pixijs/pixijs/blob/dev/src/scene/sprite/Sprite.ts —
  evaluated-only; track B adds it beside the existing mix `tint`.
- PixiJS `BlurFilter` `strengthX` / `strengthY`:
  https://pixijs.download/release/docs/filters.BlurFilter.html — evaluated-only.
- PixiJS `Point` math-extras, `Rectangle`, `Circle`, `Polygon`,
  `segmentIntersection` (survey interaction rows 74-79,
  `https://pixijs.download/v8.23.0/docs/maths.Point.html.md` and siblings) —
  evaluated-only; track D picks names that match the existing `/geometry`.
- `@pixi/particle-emitter`: https://github.com/pixijs/particle-emitter —
  evaluated-only. It is stateful (an `update(dt)` loop). Track E is a closed
  form of time instead, which a pure `draw` needs.
- Canvas2D `roundRect` radii rules (1–4 values, scale-down when radii
  overlap): https://html.spec.whatwg.org/multipage/canvas.html#dom-context-2d-roundrect
  — adopted (track F copies the rule). Canvas2D `lineDashOffset` and
  `miterLimit`: https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/lineDashOffset,
  https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/miterLimit
  — adopted (semantics copied, checked against `@napi-rs/canvas`). These are
  web standards, not code; ACKNOWLEDGEMENTS.md entries are not needed.
- DOM `MouseEvent.button`, `shiftKey`/`altKey`/`ctrlKey`/`metaKey`,
  `PointerEvent.pointerType`, `UIEvent.detail` (click count):
  https://developer.mozilla.org/en-US/docs/Web/API/PointerEvent/pointerType —
  evaluated-only. Track G counts clicks by frame, not by the OS's timer, so a
  replay gives the same count.
- PixiJS `hitArea`: https://pixijs.com/8.x/guides/components/events —
  evaluated-only; track H adopts only the pad part.

## Ontology

New nouns, each a key or a function. No existing noun changes meaning.

- **`pivot`** (new, `AtOptions`): a point `[x, y]` in the scope's own
  coordinates that `rotate`, `skew` and `scale` keep in place. Not PixiJS's
  pivot (which moves to `position`). Points at `AtOptions.translate`.
- **`multiply`** (new, `PlaceOptions`): a CSS colour; each colour channel of
  the placed picture is multiplied by it, by the colour's alpha. Not `tint`
  (`src/core/paint.ts:347`, which mixes toward a colour) and not
  `blend: "multiply"` (which multiplies against what is below).
- **per-axis `blur`** (widened, `Effects.blur`): `number | [x, y]`, radii
  along the scope's x and y. Same pattern as `AtOptions.scale`
  (`src/core/paint.ts:143` `readonly scale?: number | readonly [number, number];`).
- **`Rect`** (new type, `/geometry`): `{ x, y, w, h }`, read-only. The
  `Bounds` type (`src/core/paint.ts:80-86`) fits it structurally, so a
  `v.bounds` result passes as a `Rect`. Not a layout box.
- **vector functions** (new, `/geometry`): `add`, `sub`, `scale`, `dot`,
  `cross`, `length`, `normalize`, `rotate`, `project`, `reflect`, on `Vec2`
  (`src/core/paint.ts:153`).
- **point tests** (new, `/geometry`): `inRect`, `inCircle`, `inEllipse`,
  `inRoundRect`, `inPolygon`, `inPath`, and `onStroke`. Arguments follow the
  `View` call of the same shape, with the point first.
- **rect functions** (new, `/geometry`): `rectUnion`, `rectOverlap` (the
  intersection, or `undefined`).
- **intersection** (new, `/geometry`): `segmentIntersection`.
- **`Emitter`** (new type, `/motion`): plain config for `emit`. **`Particle`**
  (new type): one live particle at time `t`. `emit(config, t)` returns the live
  particles. Not a node: the sketch places them.
- **`dashOffset`**, **`miterLimit`** (new, `Style`): Canvas2D's
  `lineDashOffset` and `miterLimit`.
- **`roundRect` radii** (widened): `radius: number | readonly number[]` (1–4
  entries, Canvas2D order).
- **`shift`, `alt`, `ctrl`, `meta`, `pointerType`** (new, optional in the
  type and always set by the runtimes, on every mouse message);
  **`button`**, **`clicks`** (same, on `mousedown` and `mouseup`). `clicks`
  counts presses in a series by simulation frame; it is not the DOM's
  `detail`.
- **`hitPad`** (new, on every options object that takes `name`): canvas
  pixels around the hit areas of the drawing and every drawing inside it,
  used only when a point hits nothing named.

## Tracks / scope

The tracks do not depend on each other. They are ordered smallest first. Each
lands as a code commit and a docs commit. Docs commits touch `facts/` and
`docs/`; they wait until the concurrent doc work in those directories has
landed (see *Implementation order*).

### Track A. `pivot` in `v.at`

- **What.** `v.at({ rotate, pivot: [x, y] }, children)` turns the children
  about `(x, y)`.
- **Why.** Today rotating about a point needs `translate` to the point, then
  `rotate`, then a nested `at` that translates back. The survey lists this as a
  common slip (`research/pixijs-features/README.md`, ranked item 8).
- **Direction.** `AtOptions.pivot?: readonly [number, number]`. In
  `matrixOf`, after `translate`: multiply by `T(pivot)`; then `rotate`,
  `skew`, `scale`; then multiply by `T(-pivot)`. The pivot is a fixed point of
  rotate, skew and scale. A `pivot` without `rotate`, `skew` or `scale` changes
  nothing; allow it (a sketch may animate `rotate` to 0). Add `"pivot"` to
  `AT_KEYS`. Check it as a tuple: an array of exactly two finite numbers, else
  a `SketchUsageError` ("at: pivot must be [x, y], two finite numbers (got
  [10])"). The existing finite check (`checks.ts:105-120`) is not enough:
  for `[10]` its `ok` test fails, but `checkNumbers` sees only the present
  entry `10` and does not throw, so `matrixOf` would read `undefined`.
- **Renderers.** The GPU and hits read the node's matrix, so nothing else
  changes. `v.toCanvas` (`helpers.ts:51`) uses `matrixOf` and follows.
- **Vocabulary lock-ins.** `pivot`, with the `transform-origin` meaning.
- **Depends on.** `matrixOf` is the only composer of an `at` matrix: grep for
  `matrixOf` in `src/` gives `view.ts:252`, `helpers.ts:51`,
  `bounds.ts:181,246`. The other reader of `AtOptions` fields is the check
  itself (`checks.ts:105` destructures `matrix, translate, rotate, skew, scale`).
- **Tests.** `test/scene/mat.test.ts` (new): `rotate: π/2, pivot: [10, 0]`
  maps `(10, 0)` to `(10, 0)` and `(20, 0)` to `(10, 10)`; with
  `translate: [5, 5]` the pivot lands at `(15, 5)`. Recorder tests:
  `pivot: [10]` and `pivot: [NaN, 0]` are refused through `v.at` and through
  `v.toCanvas`.
- **Docs.** `facts/draw-layout.yaml`: the `v.at` fact gains `pivot?: [x, y]`
  and one sentence on the order. One recipe line: a needle turning about its
  base.
- **First chunk.** `paint.ts`, `mat.ts`, `checks.ts` and the tests. No open
  question.

### Track B. `multiply` on `v.place`

- **What.** `v.place(pic, x, y, { multiply: "#ffb070" })` multiplies the
  picture's colours by the colour.
- **Why.** `tint` mixes toward a colour, which flattens contrast. A multiply
  keeps the picture's darks and recolours the lights: the dusk build's
  time-of-day colouring (`research/pixijs-features/README.md`, ranked item 5).
- **Direction.** `PlaceOptions.multiply?: string`. Shader, for src 1, 2 and 6:
  `s.rgb = s.rgb * mix(vec3f(1), d.inv0.rgb, d.inv0.a)` before the `tint` mix
  (so a multiply then a mix toward haze compose as "recolour, then fog").
  The colour's alpha is the amount, as for `tint`. `rgb·c` stays
  premultiplied because alpha does not change. Pack it at `o + 12` for layer
  records only (`records.ts`, in the branch at `:148`). A layer record with no
  `multiply` packs `(1, 1, 1, 0)`, which is no change. Set it at both
  lowering sites (`lower.ts:302`, `place-pictures.ts:84`); a material layer
  takes none (as `lower.ts:301` does for `tint`). Add the key to `PLACE_KEYS`,
  the string check to `resolvePlace`, the parse to `checks.ts:171`, and the
  text to `outline.ts:142`.
- **Batching.** The colour is per-record storage, read by the same pipeline.
  Consecutive eligible fixed-function draws with the same textures batch
  (`draws.ts:143`); backdrop draws and smears break a run today and still do.
  So placements of one picture with different `multiply` colours stay in one
  run.
- **Vocabulary lock-ins.** `multiply` as a place option. Rejected: a `tint`
  mode (two meanings in one key) and reusing `blend: "multiply"` (it reads
  the backdrop, a different result).
- **Depends on.** `inv0` is the paint's inverse-map slot and layer records do
  not read it: grep for `inv0` in `src/gpu/shader-draw.ts` gives the struct
  (`:71`) and `paint()` (`:137`); `case 1u, 2u` (`:162`) and `case 6u`
  (`:169`) do not call `paint`.
- **Tests.** GPU, in `test/gpu/picture-cases.ts` beside the tint case
  (`:85-89`): a white square placed with `multiply: "#ff8000"` reads
  `(255, 128, 0)`; with `"rgba(255,128,0,0.5)"` it reads `(255, 191, 128)`;
  a half-transparent square keeps its alpha; a gradient-filled shape drawn in
  the same job keeps its gradient (the slot is not shared). Batching: one run
  of 100 placements of one kept picture, alternating three `multiply`
  colours and no `multiply`, gives the expected pixel in each and the same
  draw count (`f.stats.draws`, `draws.ts:139`) as 100 plain placements, and
  that count is at most 2 (so the control is itself one instanced draw). The
  warped path (a picture placed under `rotate: 0.3`) and a `v.pixels`
  placement each get one pixel case. A recorder test refuses `multiply: 3`.
- **Docs.** `facts/draw-pictures.yaml`: the place signature fact gains
  `multiply?`; one fact says which of `tint`, `multiply` and a group blend to
  pick. The recipe `recipes-tint` gains a time-of-day line.
- **First chunk.** All of the above. No open question.

### Track C. Per-axis `blur`

- **What.** `effects: { blur: [8, 0] }` blurs along x only.
- **Why.** Speed streaks and soft horizon bands; the renderer already blurs
  each axis with its own σ (`fx.ts:101`).
- **Direction.** `Effects.blur?: number | readonly [number, number]`. Check
  a list as exactly two entries, each in `0..MAX_BLUR` (`style.ts:60`). In
  `uncappedPlan` (`effects.ts:84`), a list gives
  `{ x: scale.x * bx, y: scale.y * by }` for an axis-aligned transform and
  `{ x: scale.x * by, y: scale.y * bx }` for a quarter turn. This needs a
  variant of `axisScales` that also reports a quarter turn:
  `axisMap(m, where)` returning `{ x, y, swapped }`, in `mat.ts`. Its
  axis-aligned test is relative to the transform's own scale, with no
  absolute floor (`axisScales` floors its tolerance at 1e-9,
  `mat.ts:78` `const eps = 1e-9 * Math.max(p, q, 1);`), so the recorder (in
  canvas units) and lowering (in device pixels, times the ratio) classify a
  transform the same way. `axisScales` stays as it is for round blurs. Reach: `bounds.ts:77` uses the larger
  entry. `glow.blur` and `shadow.blur` stay numbers.
- **Where a list is allowed.** Only where the recorder knows the transform:
  a list with `bx !== by` is refused at the call
  - under a transform that is not axis-aligned or a quarter turn
    (`UnsupportedCallError`: "a blur with two radii follows axis-aligned
    transforms and quarter turns only"), checked in the resolve walk where it
    already calls `axisScales` (`resolve.ts:145`); and
  - inside a picture body (`SketchUsageError`: "a blur with two radii cannot
    be inside a picture: a placement may turn it; blur the placed picture
    with a group instead").
  The second rule exists because a picture body is resolved under the
  identity (`RENDERER.md:19-20` "Picture bodies are resolved when they are
  recorded, under the picture's own size, identity transform and paper"),
  and a turned placement has two lowering paths: the canonical one blurs the
  layer axis-aligned and then warps it, and the exact fallback
  (`place-pictures.ts:122` asks `turns.ts` for a plan; `turns.ts:175`
  `if (turn.kind !== "canonical") return "exact";`; and
  the raster budget, `drawAfresh` at `turns.ts:161`) lowers the body under the full
  matrix through `fxPlanOf` (`lower.ts:118`). A list there would draw on one
  path and throw on the other. `[b, b]` is a round blur and is allowed
  everywhere.
- **Vocabulary lock-ins.** `blur: [x, y]`.
- **Depends on.** Readers of `effects.blur`: `effects.ts:84`, `bounds.ts:77`,
  `style.ts:66` (grep above). Downsampled blurs scale each axis separately:
  `fx.ts:93` tests `k.x === 1 && k.y === 1` and `:101` builds a kernel per
  axis.
- **Tests.** GPU: a 4×4 dot under `blur: [6, 0]` spreads along x and keeps
  the rows 3 px above and below empty (alpha 0). Under
  `at({ rotate: Math.PI / 2 })` the spread is along device y. Under
  `rotate: 0.3`, `[6, 0]` throws `UnsupportedCallError` naming the call, and
  `[6, 6]` draws. In a picture body, `[6, 0]` is refused at the call;
  `[6, 6]` in a picture placed at `rotate: 0.3` draws on both the canonical
  and the exact path (force the exact path by a placement that the
  canonical path does not admit, `turns.ts:172-186`, not by the raster
  budget, which is a different check). A 30° turn at `scale: 0.00005` gets
  the same answer at ratios 1 and 2. Recorder tests refuse `blur: [6]` and `blur: [6, 200]`.
- **Docs.** `facts/effects.yaml`: the effect table's `blur` row reads "radius
  in pixels, or `[x, y]`"; one sentence for the two refusal rules.
- **First chunk.** All of the above. No open question.

### Track D. Values in `/geometry`

- **What.** Pure functions for vectors, point tests, rectangles and
  segment intersection, exported from `@ianbicking/canvas-loop/geometry`.
- **Why.** Collision and hit math in `update` is hand-written today
  (`research/pixijs-features/README.md`, ranked item 2). Hits by name do not
  cover physics, snapping or "is the ball in the cup".
- **Direction.** Two new files, so `src/core/geometry.ts` stays well under
  the preset's file-length cap:
  - `src/core/vector.ts`: `add(a, b)`, `sub(a, b)`, `scale(a, k)`,
    `dot(a, b)`, `cross(a, b)` (the z of the 3D cross product; positive for a
    clockwise turn on screen, as `angle` counts), `length(a)`,
    `normalize(a)`, `rotate(...[a, radians, about?])`, `project(a, onto)`,
    `reflect(a, normal)`. Zero vectors: `normalize([0, 0])` is `[0, 0]`;
    `project(a, [0, 0])` is `[0, 0]`; `reflect` normalizes `normal` itself,
    and a zero `normal` returns `a` unchanged. Each rule is in the doc
    comment and the docs.
  - `src/core/regions.ts`: `type Rect = { readonly x; readonly y; readonly w; readonly h }`;
    `inRect(...[p, x, y, w, h])`, `inCircle(...[p, x, y, r])`,
    `inEllipse(...[p, x, y, rx, ry])`,
    `inRoundRect(...[p, x, y, w, h, radius: number])` (one radius, clamped as
    `roundRect` clamps it, `view.ts:186`; corners as quarter ellipses of that
    radius, a close match to the drawn quadratic corners),
    `inPolygon(p, points)` (one outline, nonzero winding),
    `inPath(p, commands)` (every subpath, nonzero winding, so an inner
    subpath drawn the other way round is a hole, as fills are; flattened with
    `pathContours`), and `onStroke(p, { points, weight, closed? })`: the
    distance from `p` to the polyline is at most `weight / 2`, so ends are
    round (the band a brushed stroke hits by). Rects: `rectUnion(a, b)`,
    `rectOverlap(a, b): Rect | undefined` (touching rects give a zero-width
    rect, apart rects `undefined`). Intersection:
    `segmentIntersection(...[a1, a2, b1, b2]): Vec2 | undefined` (ends
    included; parallel or collinear gives `undefined`).
  - Validation: none beyond types; these are total functions. A negative
    `w` or `h` means the box from `x` to `x + w`, as `inBox` takes it
    (`hit.ts:86-88`).
  - `src/exports/geometry.ts` re-exports them and the `Rect` type.
- **Renderers.** None.
- **Vocabulary lock-ins.** The function names above. `scale` and `rotate` are
  also `AtOptions` keys; as function names in a separate module they do not
  clash. `onStroke`, not PixiJS's `strokeContains`, because canvas-loop names
  the other tests `in…`.
- **Depends on.** `src/exports/geometry.ts:4` is the whole export list today
  (read). `pathContours` takes commands and `step`, "the longest segment, in
  user units" (`src/core/contours.ts:87-88`), and returns contours with
  `points` (`src/core/shapes.ts:29`
  `pathContours(curveCommands(points, false), 0.5)[0]?.points`).
- **Tests.** `test/core/vector.test.ts` and `test/core/regions.test.ts`. The
  cases that catch a likely mistake: `inPath` on a square with a reversed
  inner square (false inside the hole) and with both squares clockwise (true);
  `inRect` with negative `w`; `segmentIntersection` at a shared endpoint (a
  hit) and for parallel segments (`undefined`); the sign of `cross` for a
  clockwise-on-screen turn; `normalize([0, 0])`, `project(a, [0, 0])`;
  `reflect([1, -1], [0, 2])` is `[1, 1]` (a non-unit normal); `rectOverlap`
  of touching rects (zero width).
- **Docs.** `facts/helpers.yaml`: the `geometry-helpers` index fact names the
  groups; the `helpers-hash` topic fact gains three bullets (vectors, point
  tests and rects, intersection).
- **First chunk.** `vector.ts`, its export and tests. No open question.

### Track E. `emit` in `/motion`

- **What.** A seeded particle emitter as a closed form of time:
  `emit(config, t)` returns the particles alive at `t`.
- **Why.** The worksheet and physics builds moved sparks by hand in both
  libraries (`research/pixijs-features/README.md`, ranked item 11). A closed
  form keeps particles out of the model: no per-particle state, no fold.
- **Module.** `/motion`. Its contract is "pure functions of time in seconds"
  (`src/exports/motion.ts:1-5`), which `emit` is. A new helper module would
  add a `HELPERS` entry (`helper-modules.ts:8`) and a release-and-smoke check
  across Bee Box's figure check and bundlers (`canvas-loop/AGENTS.md:57-64`)
  for no gain. `helper-modules.ts` needs no change.
- **Direction.** `src/core/motion/emit.ts`:

  ```ts
  export interface Emitter {
    readonly seed: number;
    readonly from: Vec2 | ((born: number) => Vec2); // where each is born; a function for a moving source
    readonly rate?: number;    // particles a second, from `start` to `stop`
    readonly burst?: number;   // or: this many at `start`
    readonly start?: number;   // seconds; default 0
    readonly stop?: number;    // seconds; default never (rate only)
    readonly life: number | readonly [number, number]; // seconds
    readonly speed: number | readonly [number, number]; // px a second
    readonly angle?: number;   // direction, radians; default -π/2 (up)
    readonly spread?: number;  // full cone, radians; default 2π
    readonly gravity?: Vec2;   // px a second²; default [0, 0]
    readonly radius?: number;  // birth disc around `from`, px; default 0
  }
  export interface Particle {
    readonly id: number;      // birth index: stable across frames, for keys and names
    readonly x: number; readonly y: number;
    readonly age: number;     // seconds
    readonly u: number;       // age / life, 0..1
    readonly heading: number; // direction of travel now, radians
    readonly r: number;       // a fixed random 0..1 for this particle (size, colour pick)
  }
  export function emit(config: Emitter, t: number): Particle[];
  ```

  Particle `i` is born at `start + i / rate` (or at `start` for a burst). Its
  random values come from `hash(i, k, seed)` for each field number `k`
  (`src/core/random.ts:12`). Position:
  `from(born) + v·age + ½·gravity·age²`, with `age = t − born`.
- **The index window.** For a rate, the candidates are
  `lo = floor((t − maxLife − start)·rate) − 1` to
  `hi = ceil((t − start)·rate) + 1`, cut to `[0, n)` where `n` is
  `(stop − start)·rate` rounded up (no bound without `stop`). Both ends are
  inclusive. Each candidate is then kept only if `born < stop` (when `stop`
  is set), `born ≤ t`, and `0 ≤ age < life(i)` with `age = t − born`
  computed from its own birth time. Comparing `age`, not `born + life`, keeps
  a particle at its own birth when `born` is huge. The one-index margin on each side covers rounding at the
  edges; the filter, not the window, decides. Before the loop, `lo` and `hi`
  must be safe integers (`Number.isSafeInteger`) and the candidate count
  `hi − lo + 1` at most 10,000, else a `SketchUsageError` naming the count, as `wobble` refuses too
  many points (`src/core/geometry.ts:69`). So the cost is the live count, a
  huge `t` cannot make `i + 1 === i`, and a birth exactly at `t` is not lost
  to rounding. Other checks at the call: exactly one of `rate` (> 0) and
  `burst` (a positive integer up to 10,000); `life` and `speed` entries
  finite and ≥ 0 (`life` > 0); `t` finite.
- **Renderers.** None: the sketch places a kept picture per particle, which
  batches.
- **Vocabulary lock-ins.** `emit`, `Emitter`, `Particle`, and the field
  names. `heading` rather than `angle`, because `angle` is the config's
  direction.
- **Depends on.** `src/core/random.ts:12`
  `export function hash(...args: [x: number, y?: number, salt?: number]): number {`;
  it rounds `x * 97` and `y * 89` and takes `salt | 0` (`:14`), so integer
  birth indices and field numbers are exact inputs. A seed is used as an
  integer salt; the docs say so.
- **Tests.** `test/core/motion/emit.test.ts`: the same config and `t` give
  equal lists; a particle's `id`, `r` and birth point do not change between
  `t` and `t + 0.1`; a burst at `start = 2` gives `[]` at `t = 1.9` and
  `burst` particles at `t = 2`; nothing is alive after `stop + maxLife`; the
  result equals a brute-force scan of every birth up to `t`, over a grid of
  `t` values (catches an off-by-one at the window edges); `rate: 7`,
  `life: 0.1`, `t = 61 / 7` includes the particle born at `t`;
  `rate: 4, life: 1, t: 2 ** 54` is refused, not hung; `rate: 100,
  stop: 0.07, t: 0.07` gives no particle born at `0.07`; a burst at
  `start = t = 2 ** 53` is alive at `t`; gravity `[0, 100]` puts
  a speed-0 particle at `y + 50` after 1 s; `rate: 1000, life: 20` and
  `burst: 2.5` are refused.
- **Docs.** `facts/motion.yaml`: one index name (`emit`) and a topic fact with
  a ten-line example (sparks on a click: store the click's `t`, `emit` from
  it, `v.place` each particle with `opacity: 1 - p.u`). No example sketch: the
  fact shows it.
- **First chunk.** `emit.ts`, its export, tests. No open question.

### Track F. Stroke details

- **What.** `dashOffset` and `miterLimit` style keys; `roundRect` with a
  radius per corner.
- **Why.** Marching ants, a line drawn in over time, sharp polygons without
  spikes, tabs and speech bubbles (`research/pixijs-features/README.md`,
  ranked item 14).
- **Direction.**
  - `Style.dashOffset?: number` (any finite number; Canvas2D
    `lineDashOffset`: a positive offset moves the pattern back along the
    path). Refused without `dash` ("dashOffset needs dash"), and so refused
    with a brush, through the existing `copyDash` rule. `dashPolys(poly,
    { dash, offset })` starts the pattern at `offset` modulo the pattern
    length, in the entry it lands in. A zero-length on entry at that point
    still makes its dot (today `[0, 8]` with round caps draws a dot at the
    subpath's start, `dash.ts:53-55`). The closed-seam join (`dash.ts:69`)
    applies only when the path starts inside, or exactly at the start of, an
    on entry of non-zero length.
    Each subpath restarts at the offset, as `setLineDash` restarts at each
    subpath today (`dash.ts:4`).
  - `Style.miterLimit?: number` (finite, > 0; default 10). `strokeRings`
    reads `style.miterLimit` instead of `MITER_LIMIT`. A miter is drawn when
    `cosHalf · limit >= 1 − 1e-12` (a relative test), so a corner exactly at
    the limit takes a miter, as Canvas2D does ("miter while miterLength /
    width ≤ the limit", `stroke.ts:91`; the code today uses `>`). A reversal
    (`cosHalf` below `1e-9`, as for `(0,0) → (10,0) → (0,0)`) always takes a
    bevel before the miter division (`stroke.ts:95`, `hw / (1 + dot)`), so a
    huge `miterLimit` cannot make `NaN` points.
  - Reach. Both reach rules become `Math.max(1, miterLimit / 2) * weight`
    for a miter join (`bounds.ts:86`, `hit.ts:145`). The ellipse exemption in
    `hasCorners` (`bounds.ts:81`) goes: a stroked ellipse is flattened to a
    polygon and joined like one (`hit.ts:185`, `shape-geometry.ts:41-45`), so a
    thin ellipse's tips take miters. Effect today: a sizeless picture could
    clip such a tip; after the change its box is larger by up to
    `miterLimit / 2` weights. Layout boxes do not use this reach
    (`src/scene/layout-box.ts:11` imports `geomBox`, not `shapeBoxUnder`), so
    rows and columns do not move.
  - Both new fields join `ShapeStyle` (`src/scene/nodes.ts:41-59`) as
    `dashOffset: number` (0) and `miterLimit: number` (10), and the stroke
    cache key (`shape-geometry.ts:39`).
  - `roundRect(x, y, w, h, radius, style)` with
    `radius: number | readonly number[]`. A number keeps today's path
    exactly. A list of 1 to 4 entries follows the Canvas2D rules: `[a]` all
    corners; `[a, b]` top-left and bottom-right `a`, the others `b`;
    `[a, b, c]` top-left `a`, top-right and bottom-left `b`, bottom-right
    `c`; `[a, b, c, d]` clockwise from the top left. A negative `w` swaps
    left and right corners, a negative `h` swaps top and bottom, and the box
    is normalized to `x..x+w`. List entries must be finite. When two radii on one side add to more than
    the side, all radii scale down by the smallest such ratio. A negative
    entry, an empty list or more than four entries is a `SketchUsageError`.
    Corners are the quadratic curves `roundedRect` draws today
    (`style.ts:188-197`), so `[r]` equals `r` for a box with non-negative
    `w` and `h` (for a negative size the scalar path keeps today's shape and
    the list path normalizes, so they differ). A quadratic corner differs from
    Canvas2D's circular arc: at radius 10 it crosses the corner diagonal at
    2.5 px from the corner, an arc at about 2.93 px. This is existing
    behaviour and stays; the parity test keeps radii at or under 12.
  - Stroke alignment (inside, outside) is not included; see *NOT in scope*.
- **Renderers.** The GPU and hits share `dashPolys` and `strokeRings`, so one
  change reaches both.
- **Vocabulary lock-ins.** `dashOffset`, `miterLimit` (Canvas2D names); the
  Canvas2D radii order.
- **Depends on.** The `5 * weight` reach rules are the only places the
  limit is assumed: grep for `MITER`, `miter` and `5 \* ` in `src/scene` and
  `src/gpu` found `stroke.ts:12,91,94`, `bounds.ts:86`, `hit.ts:143-145`.
  `dashPolys` has two callers (`shape-geometry.ts:43`, `hit.ts:156`).
  `plainReach` reaches the picture ink box and the off-canvas audit through
  `shapeBoxUnder` (`bounds.ts:97-99`; importers `off-canvas.ts:29`,
  `picture-calls.ts:16` via `inkBox`).
- **Tests.** A new GPU parity test, `test/gpu/stroke-details.gpu.test.ts`,
  draws a sheet both ways: through canvas-loop and through `@napi-rs/canvas`
  with `setLineDash`, `lineDashOffset`, `miterLimit` and `roundRect(…, radii)`,
  and compares with `test/gpu/compare.ts`. Cells: offsets 0, 5, −5 and 25 on
  an open line and on a closed square (the seam case); a closed square whose
  offset starts it in a gap and ends it on a dash (no join across the seam);
  a 15° spike with limits 10 and 2; radii `[0, 12, 0, 12]`, `[8]`, `[8, 2]`,
  `[8, 2, 4]`, and `[30, 30, 30, 30]` on a 40-wide box (scale-down, checked by
  point probes rather than parity, since the curves differ at that size).
  Unit tests: `dashPolys` with `[0, 8]` keeps its dot at the start for offset
  0 and for offset 8; offset equal to the pattern length equals offset 0;
  a 90° corner at `miterLimit: Math.SQRT2` is mitred and at `1.41` bevelled;
  a sizeless picture with `ellipse(x, y, 100, 0.25, …)` at scale 1, `weight:
  2`, `miterLimit: 20` keeps its tips (tip miter ratio about 12.6; point
  probe past the old 2 px reach); a reversal path at `miterLimit: 1e12` draws
  no `NaN` and matches a bevel; `[8, 2, 4, 6]` with
  negative `w` puts the 8 on the top right, and a negative `h` puts it on the
  bottom left (point probes); hits follow a dash offset (a point
  in the shifted gap misses), as `test/scene/hit.test.ts:63` does for dashes.
  Recorder tests refuse `miterLimit: 0`, `dashOffset` without `dash`,
  `radius: [-1]`, `radius: []`, `radius: [1, 2, 3, 4, 5]`.
- **Docs.** `facts/draw-styles.yaml`: the key table gains `dashOffset` and
  `miterLimit`. `facts/draw-shapes.yaml`: the `roundRect` signature shows the
  list form. Track D's `inRoundRect` keeps its one radius; widening it is
  not part of this plan.
- **First chunk.** `miterLimit` alone (style, stroke, reach rules, cache key,
  parity cells, recorder tests). No open question.

### Track G. Pointer details

- **What.** Mouse messages carry modifier keys and the pointer type; presses
  carry the button and a click count.
- **Why.** Shift-drag, alt-click, double-click and mouse-only hover
  (`research/pixijs-features/README.md`, ranked item 3).
- **Direction.**
  - `Msg` (`src/core/tea.ts`): `Pointer` gains optional
    `shift?: boolean; alt?: boolean; ctrl?: boolean; meta?: boolean; pointerType?: "mouse" | "touch" | "pen";`.
    `mousedown` and `mouseup` also get
    `button?: "left" | "middle" | "right" | "back" | "forward"` (the five
    buttons the UI Events spec numbers 0 to 4) and `clicks?: number`. Both runtimes always set every field; the type
    keeps them optional so that code which builds a mouse `Msg` literal (a
    sketch's own test, `test/examples/sound-tea.test.ts:49`,
    `test/core/engagement.test.ts:9`) still compiles. Ordinary reads need no
    default: `if (msg.shift)`, `msg.clicks === 2`, `msg.button === "right"`.
  - **Press and release.** `onDown` (`canvas-dom.ts:27`) keeps today's rule:
    every press of the primary pointer is taken, whatever its button, so
    back and forward presses still reach the sketch as they do today. The
    accepted press stores its button and pointer type with `pressedId`.
    `release` (`:43-50`) always sends `mouseup` for the accepted press, with
    the stored button, whatever the ending event carries: `pointercancel` and
    `lostpointercapture` have `button: -1`, and a drag must still end. A
    button number above 4 (not defined by the spec) is reported as
    `"left"`.
  - **Click count.** A pure function in a new `src/core/clicks.ts`:
    `nextClicks(state, press): { clicks, state }`. The rule looks only at
    the end points of each press: a press continues a series when all of
    these hold: the previous press of the series came at most 30 frames
    earlier; its `mouseup` was within 6 canvas px of its `mousedown`; this
    press is within 6 px of it; the button and the pointer type are the same.
    Otherwise `clicks` is 1. A drag that ends where it started, or a press
    cancelled where it began (which arrives as `mouseup`), counts as a
    click; the docs say so.
    `mouseup` carries its press's count. Frames are simulation frames: while
    a figure is paused, frames do not advance, so presses made while paused
    count as one series if they meet the distance rule. The count is computed
    by the runtime from the frame, position, button and pointer type, never
    read from an events file, so a recording replays to the same counts.
    Frames, not seconds: a `--fps 30` replay of a browser recording keeps the
    counts the browser saw. `restart` resets the state.
  - **Browser** (`canvas-dom.ts`): `send` passes `e.shiftKey`, `e.altKey`,
    `e.ctrlKey`, `e.metaKey`, `e.pointerType` (anything else as `"mouse"`),
    and the press's button (0 → left, 1 → middle, 2 → right, 3 → back,
    4 → forward).
    `runtime.pointer` takes the new fields. The engine applies `nextClicks`
    at flush time, where the frame is known (`engine.ts:308-309`), and logs
    only non-default fields, so a plain recording reads as it does today.
  - **Events file** (`tea-events.ts`): mouse entries and `mousepath` accept
    `shift`, `alt`, `ctrl`, `meta` (booleans) and `pointerType` (one of the
    three); `mousedown` and `mouseup` accept `button`. Defaults: false,
    `"mouse"`, `"left"`. These key names are now reserved: a wrong type or
    value is an `EventScriptError` naming the key (so an old file with an
    incidental `"button": 0` now fails, with a message), and `button` on a
    `mousemove` is refused.
    Other unknown keys stay ignored, as today (`:127-142`): a host may save
    emitted events, which carry `handled`, `changed` and `targets`
    (`engine.ts:321-330`), and replay them. The headless runner applies
    `nextClicks` the same way.
  - **Transcript** (`describeInput`): non-default fields only, before the
    target: `mousedown (40,60) shift right ×2 on knob`. A press with every
    default reads as today. Deliberate change: a press that continues a
    series now prints `×n`, so a transcript with two presses within 30
    frames and 6 px of each other changes. Search the existing transcript
    tests for such pairs in the first chunk and update their expected text.
    The fold of repeated unhandled lines (`UnhandledFold`,
    `engagement.ts:22-48`) keeps its key, the type and the target path: a
    hidden repeat's modifiers and button do not show, and its count does.
    The docs say so.
  - **Context menu.** A right press already reaches the sketch as a
    `mousedown` today (`canvas-dom.ts:28` filters on `e.isPrimary`, which a
    mouse's right button passes), and the browser also opens its menu. This
    track leaves the menu alone; see *Open design questions*.
- **Keep existing sketches working.** The fields are optional additions; no
  `Msg` variant is added, so no exhaustive `switch` changes; every press and
  release that reaches a sketch today still does. Events files that do not
  use the reserved key names parse as before: the census of
  `src/examples/*.json` and `src/site/*.json` keys gave only `frame`,
  `frames`, `key`, `label`, `name`, `points`, `target`, `type`, `value`, `x`,
  `y`.
- **Vocabulary lock-ins.** `shift`, `alt`, `ctrl`, `meta`, `pointerType`,
  `button` (names, not numbers, for readable events files and transcripts),
  `clicks`.
- **Depends on.** Every place a mouse `Msg` is built:
  `engine.ts:339`, `runner.ts:294` and `:300`; the grep for `"mousedown"`
  in `src` found these, `canvas-dom.ts`, `tea.ts`, `tea-events.ts` and
  `engagement.ts`. `describeInput` is the only transcript text
  (`engagement.ts:54`). The browser has one input site: grep for
  `wireInput` and pointer listeners in `src` gives `canvas-dom.ts:18` and its
  caller `mount.ts:157`.
- **Tests.** `test/core/clicks.test.ts`: presses at frames 0, 20, 40 → 1, 2,
  3; frames 0 and 31 → 1, 1; a press 7 px away → 1; a drag (release 20 px
  from its press) then a press at the start → 1; a right press after a left
  → 1; a touch press after a mouse press → 1. `test/browser/mount.test.ts`
  (through the real `wireInput`; `FakeElement` already keeps listeners and
  pointer capture, `test/fake-dom.ts:60,79`): a press then
  `pointercancel` sends `mouseup` with the press's button; a press then
  `lostpointercapture` does the same. `test/headless/tea-events.test.ts`: `"shift": true`
  parses; `"shift": "yes"` is refused naming the key; `button` on
  `mousemove` is refused; an emitted event with `handled` and `changed`
  still parses. `test/browser/runtime/engine.hits.test.ts`: a recorded log of
  a shift double-click replays headless (`parseTeaEvents`) to the same
  `Msg`s. `test/core/engagement.test.ts`: a default press reads as today;
  a second press in a series reads `×2`. A runner test: an unhandled plain
  press then an unhandled shift-right press on the same target prints the
  first line and counts the second. `test/core/clicks.test.ts` also: a drag
  out and back to its start counts as a click (the end-point rule).
  `test/browser/mount.test.ts` also: a back-button press sends `mousedown`
  and `mouseup` with `button: "back"`, as today it sends both.
- **Docs.** `facts/input-messages.yaml`: the `msg-union-mouse` fact shows the
  new fields; one fact on `clicks` (simulation frames, drags end a series)
  and one on `button` and the browser menu. `README.md` (hand-written): the
  events file section lists the new keys.
- **First chunk.** `clicks.ts` and its test. No open question.

### Track H. `hitPad`

- **What.** `hitPad: n` on any options that take `name` lets the drawing,
  and every drawing inside it, take a pointer that misses everything but
  lands within `n` canvas pixels of it.
- **Why.** Small controls need a 40-pixel target for a finger. The idiom
  today is a second, transparent shape under the same name
  (`facts/input-hits.yaml:70-71`), which agents forget (survey ranked item 4;
  the character judge's note).
- **Direction.**
  - Add `hitPad?: number` (finite, `0..64`) to `Style`, `TextOptions`,
    `AtOptions`, `GroupOptions`, `PlaceOptions` and the row and column
    options, and to each key list. The five named node kinds carry
    `hitPad: number` (0 when unset).
  - **Two passes.** `hitTest` first walks as today, with no padding. Only if
    that finds no named drawing does it walk again with padding. So every
    point that hits today hits the same drawing after this change, and a
    scripted `target` that `aimAt` resolves today (`aim.ts:70-76`) still
    resolves. Padding only catches near misses; among padded drawings the
    topmost wins, as for ordinary hits.
  - In the second pass, `Here` carries `pad` (canvas px); a node's `hitPad`
    raises it for its subtree (the larger wins). The padded footprint of each
    hit area, measured in canvas space as `brushedHit` measures
    (`hit.ts:166-175`):
    - an erasing shape or text: none, as today (`hit.ts:180`, `:231`);
    - a fill: inside the fill, or within `pad` of its outline in canvas
      space, each subpath taken closed, as the fill closes it;
    - a plain stroke: the rings the stroke already draws (`plainStrokeRings`,
      `hit.ts:152-159`: segment quads, joins, caps, dash pieces and dot caps)
      transformed to canvas space; a hit is inside a ring or within `pad` of
      a ring edge. This is the drawn footprint grown by `pad`, so a stretched
      stroke under `scale: [10, 1]` grows by `pad` canvas px, a dash gap
      stays a gap where it is wider than `2 · pad`, and a butt-cap
      zero-length dash, which draws nothing, takes nothing;
    - a brushed stroke: within its canvas band (`brushedHit`'s `r`) plus `pad`;
    - text, a pixels placement: within `pad` of its box;
    - a picture background: unchanged (it covers the box already).
    The early box test (`nearOutline`, `hit.ts:144-149`) grows by `pad`
    divided by the smallest scale of the transform.
  - `hitPad` with no `name` on or around the drawing does nothing; the
    recorder warns once per call site ("hitPad on a drawing with no name
    around it takes no hits").
- **Renderers.** None: `hitPad` draws nothing. Browser and headless both call
  `hitTest` (`src/browser/runtime/hit-scene.ts:54`,
  `src/headless/tea-runtime/runner.ts:300`), and named aiming calls it too
  (`aim.ts:76`).
- **Vocabulary lock-ins.** `hitPad`, in canvas pixels, a fallback for near
  misses. A later hit-shape option would be a separate key.
- **Depends on.** `hitTest` is the only hit walk (grep for `hitTest` in
  `src`: `hit-scene.ts:10,54`, `runner.ts:300`, `aim.ts:10,76`). `nameOf`
  lists all named node kinds (`hit.ts:43-45`). The second pass costs a walk
  only on a miss; `test/scene/hit.timing.test.ts` holds the walk's time.
- **Tests.** `test/scene/hit.test.ts`: a 6 px circle named `knob` with
  `hitPad: 14` hits at 18 px from the centre and misses at 21; the pad is in
  canvas pixels under `at({ scale: 2 })`; a padded `at` scope pads its
  unnamed children; a point on a neighbour's paint goes to the neighbour even
  when a padded drawing is drawn above it (the first pass wins); a dashed
  line with `[4, 40]` and `hitPad: 6` misses at the middle of a gap; a
  `weight: 2` line under `at({ scale: [10, 1] })` with `hitPad: 3` hits at 3.9
  canvas px from its centreline and misses at 4.1; an open
  filled path is padded along its closing edge; an erasing shape takes no
  padded hit. `test/headless/tea-runtime.aim.test.ts`: an events entry that
  targets the neighbour by name still resolves. The timing guard still
  passes.
- **Docs.** `facts/input-hits.yaml`: the `hits-where-it-paints` core fact
  replaces the transparent-shape sentence with `hitPad` and says it only
  catches near misses.
- **First chunk.** Shapes and `at`, both passes, with their tests. No open
  question.

## Could this be simpler?

- **Not at all (docs only).** Each item has a hand-written workaround today:
  nested `at`s for a pivot, a group with `blend: "multiply"` for a multiply,
  hand vector maths, a model array of sparks, a transparent hit shape. The
  survey found agents slip on each (ranked items 2-14). Docs alone keep the
  slips.
- **Track G without click counts.** A sketch could count clicks from
  `tick` frames itself. Every double-click sketch would then repeat the same
  rule and could pick a wall-clock rule, which breaks replay. The shared pure
  function costs 30 lines.
- **Track H on named filled shapes only.** It would miss the common case of
  a named control built from unnamed parts inside an `at`, and a thin
  slider track drawn as a stroke. Carrying `pad` in `Here` costs one field;
  the per-footprint rules are a few lines each. The two-pass walk keeps every
  existing hit, which a single padded walk would not.
- **Track E as a `rng` stream in the model.** That needs per-particle state
  in the model and a fold per frame, which is the hand-written code the
  builds had.
- **Track C as a new `blurX` key.** Two keys for one effect; the `[x, y]`
  form already exists for `scale`.

Cut from the survey's wording: a separate `click` message (it would add a
`Msg` variant; see wheel below), a hit shape, and from track D
`lineIntersection` and a boolean rect test (`rectOverlap` covers both).

## Subplans

None. Each track's open points are settled above.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| `pivot` composed in the wrong order (pivot moves instead of staying) | planned, track A | n/a | silent: wrong picture; the pivot test catches it |
| `pivot: [10]` passes the finite check and `matrixOf` reads `undefined` | planned, track A | tuple check | clear |
| `multiply` packed into a non-layer record, changing a paint's inverse map | planned, track B (gradient in the same job) | pack only in the layer branch (`records.ts:148`) | silent |
| A `multiply` placement breaks a batch | planned, track B (alternating colours, draw count) | per-record data | silent: cost only |
| Per-axis blur under a 30° rotation drawn axis-aligned | planned, track C | `UnsupportedCallError` at the call | clear |
| Per-axis blur in a picture draws on the canonical path and throws on the exact path | planned, track C (both paths) | refused at the call inside a picture | clear |
| `emit` window off by one: a particle pops in late or out early | planned, track E (brute-force compare, `61 / 7`) | margin, then filter | silent |
| `emit` at a huge `t` loops without advancing | planned, track E (`2 ** 54`) | safe-integer and count check | clear |
| `emit` with a huge live count stalls `draw` | planned, track E | `SketchUsageError` over 10,000 | clear |
| Dash offset seam: a closed dashed square joins across the seam wrongly | planned, track F (Canvas2D parity, gap-start cell) | n/a | silent |
| A `[0, 8]` dotted stroke loses its first dot | planned, track F | n/a | silent |
| `miterLimit` changed but the stroke cache key not | planned, track F (two frames, two limits) | cache key | silent |
| A miter tip past the old reach is clipped (sizeless picture, off-canvas cull, hit box), thin ellipses included | planned, track F (limit 20 ellipse) | reach rule without the ellipse exemption | silent |
| A drag ends with `pointercancel` or lost capture and no `mouseup` arrives | planned, track G (fake DOM) | `release` sends the stored button | silent: a stuck drag |
| Click count differs between browser and replay | planned, track G (record and replay) | shared `nextClicks` | silent |
| A drag followed by a press counts as a double-click | planned, track G | drag ends the series | silent |
| A transcript test changes because a quick second press prints `×2` | planned, track G (search and update) | deliberate | clear |
| A right click opens the browser menu over a sketch that uses `button: "right"` | none | none | clear to a person; see open question |
| `hitPad` on an unnamed drawing with no name around: author expects hits | planned, track H | warning | clear |
| A padded drawing takes a hit that today lands on a neighbour, or breaks a named aim | planned, track H | two passes | clear |
| A padded dashed line hits in its gaps, or a stretched stroke is padded past `pad` | planned, track H | pad around the drawn rings in canvas space | silent |
| A reversal corner with a huge `miterLimit` makes `NaN` ring points | planned, track F | bevel below `cosHalf` 1e-9 | silent: a missing stroke |
| A particle is emitted at the exclusive `stop` time | planned, track E | per-candidate `born < stop` | silent |
| Recorder and lowering classify a tiny rotated transform differently | planned, track C (ratios 1 and 2) | relative axis test | clear: an error at lowering |

No critical gap: every silent row has a planned test.

## Agent-flow / user-flow edge cases

**Walk 1: a shift-drag in a browser, then replay.**
1. The person presses with shift held. `pointerdown` reaches `onDown`
   (`canvas-dom.ts:27`), which calls `send` (`:34`) with the event.
2. `send` reads the position (`:24`) and, after track G, the modifiers and
   button, and calls `runtime.pointer` (`:25`).
3. The engine queues it (`engine.ts:219-221`). On the next frame,
   `#flushPending` stamps the frame and logs the entry (`:308-310`).
   `nextClicks` gives `clicks: 1`.
4. `#toMsg` (`:333-339`) adds the hit and the fields; `update` folds it.
5. The emitted event (`:330`) goes to the host; Bee Box receives it as a plain
   object.
6. `eventsJSON()` (`:228`) returns the log with `"shift": true` on that line.
7. Way out: the person releases shift. The next `pointermove` has
   `shiftKey: false`, so the next message reads `shift: false`. Nothing is
   stored.
8. Replay: `parseTeaEvents` reads `shift` (`tea-events.ts:127-142`, after
   track G); the runner's `#toMsg` (`runner.ts:286-301`) builds the same `Msg`
   and `nextClicks` gives the same count.

**Walk 2: a padded knob.** `draw` returns
`v.circle(x, y, 6, { fill, name: "knob", hitPad: 14 })` → `resolveStyle`
checks the key (`style.ts:128-130`) → the shape node carries `hitPad: 14` →
on the next input, `hitTest` (`hit.ts:254-257`) walks once with no
padding and finds no named drawing → it walks again with `pad: 14` → the
point is within 14 px of the circle's outline → the `Msg` has
`target: "knob"`. Way
out: a frame that drops `hitPad` records a node with 0; the next input after
that frame hits only the painted circle. Hits always read the last drawn frame
(`runner.ts:290` "so this is frame N−1’s scene").

**Walk 3: sparks on a click.** `update` stores `burstAt = model.t` on
`mousedown` and `t` on every `tick` → `draw` calls
`emit({ seed: 1, from, burst: 40, start: model.burstAt, life: [0.4, 0.8], speed: [80, 200] }, model.t)`
and places a dot picture for each → after `start + 0.8` s, `emit` returns
`[]`. Way out: `update` clears `burstAt` once `t > burstAt + 0.8` and then
returns the same model, so the figure goes idle (start.md, "Performance").

**Generic edge cases:**
- Wrong field: `tint` and `multiply` side by side. ADDRESSED: the
  draw-pictures fact says which to use; both keys stay valid together.
  `button` on a `mousemove` line in an events file is refused (track G).
- Stale ref: not applicable; no references are stored.
- Two agents on one card: not applicable; these are pure options on a draw
  call.
- Hand-edit drift: an events file key typo. PARTLY ADDRESSED: a wrong value
  for a new key is refused (track G); a misspelt key name (`"shfit"`) stays
  ignored, as all unknown keys are today, so that saved emitted events keep
  parsing. Accepted: the transcript shows the press without `shift`, which
  is visible.
- Fabricated free-form value: `pointerType: "stylus"` is refused; `button`
  takes three names; a wrong type for a new events-file key is refused.
- Validation error UX: each new check reuses the call-named `SketchUsageError`
  form (`style.ts:122`: `` `${call}: style.dash must be lengths ≥ 0, …` ``).
- Partial migration: none. Every key is optional; old sketches and old events
  files are unchanged.
- Stored state that never clears: the click-series state (the last press's
  frame, position, release position, button and pointer type) in each
  runtime, and the accepted press's button and pointer type in `wireInput`.
  The series state is replaced by every press and reset by `restart`
  (`canvas-dom.ts:168` calls `runtime.restart`). The press state clears on
  `release`, which every ending event reaches (`canvas-dom.ts:64-68`).
  Nothing else is stored.

## NOT in scope

- **Wheel message** (survey item 10). Deferred. It adds a `Msg` variant. Every
  existing sketch's exhaustive `switch (msg.type)` would then fail the type
  check that `run` performs first (`canvas-loop/AGENTS.md:19` "`run` type-checks the sketch first"), and a box
  sketch without lint would throw at the first wheel:
  `src/headless/errors.ts:30-35` "update() returned undefined for msg type …"
  (thrown at `engine.ts:365`, `runner.ts:278`). It also needs a rule for when a
  figure takes the wheel from page scrolling. It needs an opt-in (a declared
  export), which touches every module reader listed at `canvas-loop/AGENTS.md:57-63`.
  That is M, not S. File as an issue with this reason.
- **A `click` message** (survey interaction row 8): same `Msg`-variant cost;
  `clicks` on `mousedown`/`mouseup` covers double-click.
- **Stroke alignment (inside, outside).** Not cheap in the one GPU path:
  strokes are rings built on the CPU around the centreline (`stroke.ts:126-150`).
  An inside stroke needs either an offset outline (self-intersections at
  sharp corners) or a clip of the stroke to its own fill, and the hit test
  must match either. M. File with the survey's reason.
- **A hit shape** (`hitArea` replacing the painted area): M; `hitPad` covers
  the finger case.
- **`lineIntersection` and a boolean rect test** in `/geometry`: cut by the
  review; `segmentIntersection` and `rectOverlap` cover the survey's cases.
- **Circular `roundRect` corners.** Corners stay quadratic curves, as today;
  switching to arcs would move the pixels of every existing `roundRect`.
- **The same tuple gap in `translate`, `skew` and `scale` lists.**
  `checkAt` let `translate: [10]` through, as it would `pivot: [10]` (see
  track A). Superseded by the boxholder's decision: track A fixed it for every
  list key (`translate`, `skew`, `scale`, `matrix`, `pivot`), with a test through
  `v.at` and `v.toCanvas`. No issue.
- **A batched particle node** for tens of thousands: the survey says it can
  wait; `emit` caps at 10,000.
- **Pen pressure and tilt, multi-touch `pointerId`.** Pressure needs events
  file curves; multi-touch needs several pointers.
- **Screen readers, fonts, styled text, fading trails:** the boxholder's
  decision; these go to issues.

## Open design questions

Both are decided: the boxholder kept the menu (option 1) and the refusal.

- **Context menu on right press (boxholder decision).** Today a right press
  sends a `mousedown` and the browser opens its menu. Option 1, keep the menu:
  nothing changes for a person; `button: "right"` lets a sketch ignore right
  presses, but a sketch cannot offer a right-click action without the menu
  covering it. Option 2, suppress the menu over every figure canvas: right
  click becomes usable; a person loses "Save image as" on figures. Cost is the
  same (one listener). Lean: option 1, and the docs steer right-click actions
  to a modifier (`alt` or `ctrl`) instead. Track G implements option 1 unless
  the boxholder picks 2.
- **Per-axis blur inside pictures.** Track C refuses `blur: [x, y]` with
  unequal radii inside a picture body, because a turned placement would
  draw it on one lowering path and throw on the other. Option: allow it and
  define its meaning under a turn (blur in the picture's axes, then turn);
  that needs the exact path to blur in local axes, which `blur2` does not
  do (M). Lean: refuse, as planned; a speed streak on a moving picture can
  blur the placement inside a `v.group`. The boxholder may override.

## Knowledge audits

No `knows_directly` entry. These are sketch-author options found through the
canvas-loop docs index (`docs/start.md`), not box-agent behaviour. The facts
coverage test (`test/docs/facts-coverage.test.ts`) and the fidelity pass in
`facts/PRODUCE.md` step 7 hold the docs. The one core fact that changes
(track H, `hits-where-it-paints`) is in `start.md`; a dev knowledge audit is
not needed because start.md is read whole before any sketch
(`canvas-loop/AGENTS.md:7` "read docs/start.md whole" (link markup left out)).

## What will hold this after it ships

- Pure functions (tracks A, D, E, `nextClicks` in G) get unit tests in
  `test/core/` and `test/scene/`. The decisions that could go wrong are each
  in a pure function: `matrixOf`, `emit`'s index window, `nextClicks`,
  `dashPolys`, the radii rule.
- GPU behaviour (tracks B, C, F) gets `*.gpu.test.ts` cases in `test/gpu/`.
  Track F's new parity test uses `@napi-rs/canvas` as a live Canvas2D
  reference. This is not a new tier: `test/gpu/` already holds Skia parity,
  only frozen.
- Hits (track H) and the events file (track G) get tests in the existing
  files.
- No new tier, no mocks, no tour.

## Implementation order

1. **A** `pivot` — code commit; docs commit.
2. **B** `multiply` — code; docs.
3. **C** per-axis `blur` — code; docs.
4. **D** `/geometry` — `vector.ts` commit; `regions.ts` commit; docs.
5. **E** `emit` — code; docs.
6. **F** stroke details — `miterLimit`; `dashOffset`; `roundRect` radii; docs.
7. **G** pointer details — `clicks.ts`; runtime and events file; transcript;
   docs (facts and README).
8. **H** `hitPad` — shapes and `at`; the other option kinds; docs.

Predecessor: the boxholder's order is "docs and then the small API
additions". The docs phase is the survey's docs gaps (holes by winding,
batched placements) and the PixiJS-informed doc changes, done by a separate
agent in `canvas-loop/facts/`, `canvas-loop/docs/` and `issues/` at the time
this plan was written. Track A starts after that work is committed. Before
starting, check `git log -- canvas-loop/facts canvas-loop/docs` for it, and
record its commit here. Recorded: `828f09e7f` "canvas-loop docs: holes by
winding, batched placements (threshold topic)" landed the two docs gaps. The
other agent may still be editing those directories; each docs commit below
starts from a clean `git status` there.

Docs commits follow `facts/PRODUCE.md` and run `pnpm doc-check` from
`beebox/` as well as the facts tests. Each track's docs commit lands right
after its code commit, so each track is complete on its own. Each docs
commit lists its edited fact ids with their fidelity result.

Before each code commit, from `beebox/`: `pnpm layout-check` (with
`--explain canvas-loop/src/core` before tracks D, E and G, which add
`vector.ts`, `regions.ts`, `motion/emit.ts` and `clicks.ts`), `pnpm typecheck`.
From `canvas-loop/`: `pnpm lint`, the track's tests, and
`pnpm --dir canvas-loop run examples:check` for tracks F, G and H (they touch
shared stroke, input and hit code). Track D and E also run
`pnpm --dir beebox release && pnpm --dir beebox smoke`, since they change
helper bundles (`canvas-loop/AGENTS.md:63-64`). No prior-art item is
adopted as code, so no ACKNOWLEDGEMENTS.md entry.

`pnpm layout-check --explain canvas-loop/src/core` (run from `beebox/`)
lists 19 entries today, each a core file imported from outside the directory
(`engagement.ts (imported by canvas-loop/src/headless/tea-runtime/runner.ts)`,
`geometry.ts (imported by canvas-loop/src/exports/geometry.ts)`). The new
`vector.ts`, `regions.ts` and `clicks.ts` become entries the same way, which
the layout allows; `motion/emit.ts` sits beside the other `motion/` files.

## Rollout shape

Tests first in each track, as named above; a track is done when its tests,
`examples:check` and the docs checks pass. No data migration: all keys are
optional. Recorded events files keep parsing unless they hold one of the
new reserved key names with a wrong value; that error names the key.
