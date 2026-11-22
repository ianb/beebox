# Writing a canvas-loop sketch
<!-- Produced from canvas-loop/facts/ at threshold topic; edit the base, not this file. -->

Read this file whole before writing a sketch; the [Index](#index) says where the rest is.

Before each read or search of the canvas-loop docs, write a line `Looking for: <what you need>`.

## Sketches

A canvas-loop sketch follows The Elm Architecture (TEA). It is a pure fold:
`model = msgs.reduce(update, init())`, then `draw` returns the drawing of the
model. State changes only when `update` returns a new `Model`. Types, a
runtime deep-freeze, a double-run byte-diff and lint enforce this.

Name sketch files `*-tea.ts`. The TEA lint applies to that suffix. The
[README](../README.md) covers running, the events file and the capture policy.

## The contract

A TEA sketch imports **only** `@ianbicking/canvas-loop` (types only), the
pure helper modules `@ianbicking/canvas-loop/motion`, `/random`,
`/geometry`, `/color` and `/creature` (values; see
[Motion helpers](motion.md) and [Helpers](helpers.md)) and, for a large
sketch, sibling helper
files named `<name>-tea.ts` (imported as `./<name>-tea.js`; the TEA lint
applies to them too). It exports:

```ts
import type { DeepReadonly, Msg, ParamsDecl, ParamValues, RootDrawing, Util, View } from "@ianbicking/canvas-loop";

export const params = { /* … */ } as const satisfies ParamsDecl;   // optional
export const canvas = { width: 500, height: 400 };                 // optional (default 400×300)

export type Model = { /* your state */ };                          // sketch-defined

export function init(u: Util<typeof params>): Model;
export function update(model: DeepReadonly<Model>, msg: Msg, u: Util<typeof params>): Model;
export function draw(v: View, model: DeepReadonly<Model>, p: ParamValues<typeof params>): RootDrawing;
```

Capabilities are injected, not ambient — `update` gets `Util` (randomness,
params, log, `handled`) and no drawing; `draw` gets `View` (drawing, log,
snapshot) and no randomness. That withholding *is* the enforcement.

- **`init`** runs once, before frame 0, returning the initial `Model`.
- **`update`** folds one `Msg` into a new `Model`. Pure: same inputs → same
  output. Return a *new* value — never mutate `model` (it is deep-frozen; a
  mutation throws).
- **`draw`** returns the drawing of the `Model`. View-only: no randomness, no
  state store beyond the `p` argument. It cannot change the world.

In a browser, `draw` runs only when the frame's model is a new object, a
param changed, or input arrived; otherwise the canvas keeps the last picture.
So `draw` must read only `model` and `p`: a value from anywhere else (a module
`let`, the clock) would go stale. To animate, change the model on `tick`. A
figure scrolled off screen sleeps: its frames stop until it is back, as when
paused, and a sound playing when it left is cut off.

## Messages

Time is a message; input, param edits, and triggers are the rest. Switch
exhaustively on `msg.type` (the type-aware lint enforces it):

```ts
type Msg =
  | { type: "tick"; frame: number; t: number }
  | { type: "mousedown"; x: number; y: number; target: string | undefined; targets: readonly string[] }
  | { type: "mouseup"; x: number; y: number; target: string | undefined; targets: readonly string[] }
  | { type: "mousemove"; x: number; y: number; target: string | undefined; targets: readonly string[] }
  | { type: "mouseleave" }
  | { type: "keydown"; key: string }
  | { type: "keyup"; key: string }
  | { type: "param"; name: string; value: number | boolean | string }
  | { type: "trigger"; name: string };
```

A `keydown` is one per press: a held key does not repeat. For a held action,
keep the key down from keydown to keyup and act on tick.
An events file sends exactly the `keydown` lines it lists.

Time comes on every `tick` twice: `frame` counts steps, and `t` is seconds
since the run began (`frame / 60` in a browser; `frame / fps` headless, so a
`--fps 30` run plays motion at real speed). Write durations, periods and
speeds in seconds and px per second, and store `t` in the model on each tick
while something moves (once nothing moves, return the same model).
Per-step simulation (`vy += GRAVITY` each tick) stays per step;
`TICKS_PER_SECOND` converts.

## Drawing

Each drawing call on `v` returns a node and draws nothing by itself. `draw`
returns the frame's drawing, and the renderer draws it on a clear canvas.
Later items draw over earlier ones. Nothing on `View` sets state that a later
call reads: each call says how it paints. The calls keep the Canvas2D and p5
names and argument order.

- A **`Drawing`** is a node, a list of drawings (nested lists are flattened),
  or `null`, `undefined` or `false` for nothing. A component is a function
  that returns one. `draw` returns a **`RootDrawing`**: the same without
  `undefined`. An empty frame returns `null` or `[]`.

## Pictures

A picture records a drawing once and places it any number of times. Use one
for anything that does not change every frame: a background, a character
drawn in a few poses, a sign. A picture's drawing is reused across frames, so
a still part costs nothing to keep.

- `v.picture({ key, width?, height?, deps?, paper? }, body)` returns a
  `Picture`. `body` returns the picture's drawing in the picture's own
  coordinates. `v.place(picture, x, y, { opacity?, blend?, erase?,
  material?, tint?, multiply? }?)` puts the body's (0, 0) at (x, y), under
  the scopes around it.
- A **version** is the key, the size (or that it has none), the `paper` and the values of `deps`. `body` runs
  only when the version is new, and a new version is drawn again at every
  scale it is placed at: changing `deps` costs a full draw (see
  [draw-pictures.md](draw-pictures.md)). Put in `deps` everything the body reads that
  can change: a colour, a pose name, a param. `deps` are plain data (numbers,
  strings, booleans, `null`, and arrays and objects of these) compared by
  value. Leave `deps` out for a drawing that never changes.
- Call `v.picture` in every `draw` that places it: it returns the kept
  version without running `body`. A `Picture` from an earlier frame is
  refused at `place`. Versions not asked for stay kept for a while (within a
  memory budget), so poses that come back are not recorded again.

## Performance

[perf.md](perf.md) has the rest: timing, cost warnings, the tools for seeing
what you drew.

- Return the same `model` from `tick` once nothing moves (snap an ease to its
  target when it is close). Otherwise the browser draws the unchanged scene
  every frame: an idle worksheet spent 13 ms a frame in `draw` (headless).
  `cli run` warns after 10 redraws for new models or params with the same
  drawing, naming the model fields that changed; a development page after 60.
- Keep static art in a [picture](#pictures): otherwise it is rebuilt and
  redrawn every frame. Two fixed paragraphs in one picture cut a worksheet's
  `draw` from 13 to 8 ms a frame; a glowing sun in a picture cut a scene's
  GPU time from 2.5 to 1.4 ms a frame, because its glow is drawn once.
  `cli run` warns when parts of 100 nodes, glyphs and points stay the same for
  30 redraws while the rest moves; a development page at 400 for 60.
- Clip only to a simple shape. A clip tests every edge of its outline at every
  pixel of its box, every frame: a torn edge of about 1,000 edges cost 114 ms
  of GPU a frame as a clip, and 5 ms as a `v.mask` by a picture of the outline.

## Names and hits

Give a drawing a `name`, and a mouse message says when the pointer is on it.
`update` reads the name instead of repeating `draw`'s position math. `name`
goes in a shape's style and in the options of `v.text`, `v.at`, `v.group`,
`v.place`, `v.row` and `v.column`; it adds no layer.

- `msg.target` is the innermost name under the pointer; `msg.targets` lists
  every name on its path, innermost first (`["weight-3", "pan-left"]`). Use
  `targets.includes(…)` for a name that can hold named drawings.
- A shape hits where it paints: its fill, and the band its stroke draws. A
  ring with only a stroke misses in its hole; add `fill: "transparent"` to
  fill it. Text hits in its `textBounds` box.
- Only named drawings take a hit. An unnamed label drawn over a named pan
  does not block it. To give a small control the 40-pixel area a fingertip
  needs, draw a larger `fill: "transparent"` shape under the same name.

## Index

- **contract**: type checks, `Util` details, each frame, the events file, the discipline and its lint, a worked example, and the types to `import type` from `@ianbicking/canvas-loop` for helper files (`View`, `Util`, `Msg`, `DeepReadonly`, `ParamsDecl`, `ParamValues`, `RootDrawing`, `Drawing`, `Vec2`, `PathCommand`, `ClipShape`, `ColorStop`, `Style`, `Paint`, `Effects`, `Material`, `Lighting`, `Picture`, `TextOptions`, `TextRun`, `Bounds`, `Voice`, `NoteVoice`, `Instrument`, `SampleName`, `ScaleName`, `EaseName`). Names: `u.record(keys, value)` for id-keyed state; `u.random()`, `u.randomChoice` in `update`; one example per technique, `src/examples/<name>-tea.ts` → [contract.md](contract.md), [Examples](../README.md#examples)
- **input-messages**: mouse, touch and pen messages, activity, and the engagement verdict a transcript prints per input. Names: `u.handled(name)`, `activity(model)` → [input-messages.md](input-messages.md)
- **input-params**: declaring each param kind with its options, and inputs drawn over the canvas. Names: `params` kinds `number`, `boolean`, `select`, `text`, `trigger`; `panel: false`; `u.params`; `v.control` → [input-params.md](input-params.md)
- **input-hits**: which frame a click hits, naming a clip, and where headless and browser hits differ. Names: `msg.targets` with names built from model ids, `v.clip` and `v.mask` named through `v.at`, `--scene` names → [input-hits.md](input-hits.md)
- **embed-html**: the default export, mounting in an HTML page, page controls that drive params, the log, page keys and canvas focus. Names: `mountSketch(mount, opts)` from `@ianbicking/canvas-loop/browser` (`panel`, `initialParams`, `onParamsChange`, `inspect`); the figure's `setParam(name, value)`, `trigger(name)` → [embed-html.md](embed-html.md)
- **draw-basics**: what a returned drawing may hold, a table of mistakes and what you see, and the other `View` members. Names: `v.tween`, `v.ease`, `v.noise`, `v.toCanvas`, `v.cursor`, `v.debugBox`, `v.log` → [draw-basics.md](draw-basics.md)
- **draw-styles**: the `Style` keys, colour strings, gradients and transforms. Names: `Style` keys `fill`, `stroke`, `weight`, `dash`, `blend`, `brush`, `effects`, `material`; CSS colours with `oklch()` and `color-mix()` → [draw-styles.md](draw-styles.md)
- **draw-shapes**: shape signatures, path commands, gradient stops, marks, and the outline helpers `v.tube` and `v.offset`. Names: `v.background`, `v.rect`, `v.roundRect`, `v.circle`, `v.ellipse`, `v.arc`, `v.line`, `v.polygon`, `v.path`, `v.curve`; `v.linearGradient`, `v.radialGradient` → [draw-shapes.md](draw-shapes.md)
- **draw-text**: the options table with defaults, text with and without `w`, measuring, the overlap check, runs. Names: `v.text`, `v.textBounds`, `u.textWidth`; `wrap`, `fit`, `halo`, `keepInside`; runs with `sub` and `sup` → [draw-text.md](draw-text.md)
- **draw-layout**: `v.at` transforms; groups, masks, clips and the `ClipShape` argument; layout boxes, rows and columns. Names: scopes `v.at`, `v.group`, `v.mask`, `v.clip`, `v.paper`; layout `v.bounds(drawing)`, `v.row`, `v.column` → [draw-layout.md](draw-layout.md)
- **draw-pictures**: open it before animating with pictures or when a warning names one: picture size, what a new version costs, raw pixels, moving, turning and scaling a kept picture, which pictures cost, and recipes. Names: `tint` and `multiply` on `v.place`, `v.pixels` for raw RGBA, `figure.surface.pictureCosts()` → [draw-pictures.md](draw-pictures.md)
- **draw-images**: image files beside the sketch: import, declare, draw, formats and limits. Names: `import photo from "./photo.png"`, `export const images = { photo }`, `v.image(name)` → [draw-images.md](draw-images.md)
- **motion**: closed-form motion in seconds, springs with `springStep` and `TICKS_PER_SECOND`, easing names, starting an animation from a click. Names: `@ianbicking/canvas-loop/motion`: `series`, `progress`, `envelope`, `cycle`, `wave`, `jiggle`, `walk`, `spring`, `springStep`, `smoothstep`, `lerp`, `clamp`, `ease`, `emit` → [motion.md](motion.md)
- **helpers**: the four value modules with their signatures. Names: `/random`: `rng(seed)`, `hash`, `noise1`; `/geometry`: `polar`, `ring`, `wobble`, `twoBone`, vectors, point-in-shape tests, `segmentIntersection`; `/color`: `oklch`, `mix`, `shift`; `/creature`: `gait`, `blink`, `breath`, `strike`, `trail` → [helpers.md](helpers.md)
- **sound-voices**: the sound export, which sound to choose for an event, every voice kind with its fields, and the instruments. Names: an optional `sound(model, p)` export returning voices; `note` voices on `marimba`, `bell`, `kalimba`, `epiano`, `pad`; `u.scaleNote(step, { root, scale })`; `pluck`, `tone`, `noise` → [sound-voices.md](sound-voices.md)
- **sound-samples**: the recorded sound names, and the rules of voices: ids, start frames, the voice budget, headless `sound.wav`. Names: `sample` voices by `name` (`ding`, `click`, `open`, `knock`, about 30 more); voice `id` and `at` → [sound-samples.md](sound-samples.md)
- **perf**: open it when a run is slow or prints a cost warning: per-frame CPU and GPU timing, work counters and their budgets, the same-drawing warnings, effect cost, faint marks, and flags that show what you drew. Names: `--timing --ratio 2`, `--scene`, `--outline`, `--zoom`, `cli diff` → [perf.md](perf.md)
- **brush-strokes**: each brush and what it looks like, colour variation, smudge and wet paint. Names: `brush`: `ink`, `marker`, `pencil`, `chalk`, `airbrush`, `wash`, `bristle`, `smudge`, `wet` → [brush-strokes.md](brush-strokes.md)
- **brush-gestures**: pressure, wobble and seed on a mark, paper grain, and what keeps marks the same between runs. Names: `gesture: { pressure, wobble, seed }`, `v.paper` → [brush-gestures.md](brush-gestures.md)
- **effects**: group opacity, blend and erase; each effect with its options, and what effects cost at scale. Names: `effects`: `blur`, `glow`, `shadow`, `saturation`, `wash`, `hatching`, `paper`, `shader`; group `opacity`, `blend`, `erase` → [effects.md](effects.md)
- **effect-shader**: writing a WGSL effect, its inputs and limits. Names: `effects: { shader }`: your own WGSL per pixel → [effect-shader.md](effect-shader.md)
- **effect-glow**: which of three tools makes something glow, glow strength, a lit lamp. Names: `effects: { glow }`, `material: { emissive: 1 }`, `v.light` → [effect-glow.md](effect-glow.md)
- **light**: lit groups, light kinds and starting values, materials. Names: `lighting` on a group, `v.light`, `material` (`bevel`, `shine`, `castsShadow`) → [light.md](light.md)
