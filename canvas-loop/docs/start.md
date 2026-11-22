# Writing a canvas-loop sketch
<!-- Produced from canvas-loop/facts/ at threshold index; edit the base, not this file. -->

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
[Motion helpers](../TEA.md#motion-helpers) and [Helpers](../TEA.md#helpers)) and, for a large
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

- Return the same `model` from `tick` once nothing moves (snap an ease to its
  target when it is close). Otherwise the browser draws the unchanged scene
  every frame: an idle worksheet spent 13 ms a frame in `draw` (headless).
  A run warns after 60 redraws for new models or params with the same
  drawing.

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

In a browser, holding a key down sends one `keydown`: key repeats are dropped (`canvas-dom.ts`), so one press is one message. An events file sends exactly the `keydown` lines it lists.

Time comes on every `tick` twice: `frame` counts steps, and `t` is seconds
since the run began (`frame / 60` in a browser; `frame / fps` headless, so a
`--fps 30` run plays motion at real speed). Write durations, periods and
speeds in seconds and px per second, and store `t` in the model on each tick.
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

- `v.text`: one line with no `w` draws at (x, y): `align` places it about `x` and
  `valign` about `y`. `"baseline"` puts the alphabetic baseline on `y`.
- With `w`, `x` is the box's left edge (not an anchor) and lines wrap at word
  breaks to the box width; `align` places each line inside the box. With `h`,
  `valign` places the lines inside the box.

## Pictures

A picture records a drawing once and places it any number of times. Use one
for anything that does not change every frame: a background, a character
drawn in a few poses, a sign. A picture's drawing is reused across frames, so
a still part costs nothing to keep.

- `v.picture({ key, width?, height?, deps?, paper? }, body)` returns a
  `Picture`. `body` returns the picture's drawing in the picture's own
  coordinates. `v.place(picture, x, y, { opacity?, blend?, erase?,
  material?, tint? }?)` puts the body's (0, 0) at (x, y), under the scopes
  around it.
- A **version** is the key, the size (or that it has none), the `paper` and the values of `deps`. `body` runs
  only when the version is new, and a new version is drawn again at every
  scale it is placed at: changing `deps` costs a full draw (see
  [BRUSHES.md](../BRUSHES.md#animation-and-pictures)). Put in `deps` everything the body reads that
  can change: a colour, a pose name, a param. `deps` are plain data (numbers,
  strings, booleans, `null`, and arrays and objects of these) compared by
  value. Leave `deps` out for a drawing that never changes.
- Call `v.picture` in every `draw` that places it: it returns the kept
  version without running `body`. A `Picture` from an earlier frame is
  refused at `place`. Versions not asked for stay kept for a while (within a
  memory budget), so poses that come back are not recorded again.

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

- **contract**: `u.record(keys, value)` for id-keyed state; `u.random()`, `u.randomChoice` in `update`; one example per technique, `src/examples/<name>-tea.ts` → [Contract](../TEA.md#contract), [Examples](../README.md#examples)
- **input-messages**: `u.handled(name)`, `activity(model)` → [Activity](../TEA.md#activity)
- **input-params**: `params` kinds `number`, `boolean`, `select`, `text`, `trigger`; `panel: false`; `u.params`; `v.control` → [Params reference](../TEA.md#params-reference), [Inputs over the canvas](../TEA.md#inputs-over-the-canvas)
- **embed-html**: `mountSketch(mount, opts)` from `@ianbicking/canvas-loop/browser` (`panel`, `initialParams`, `onParamsChange`, `inspect`); the figure's `setParam(name, value)`, `trigger(name)` → [Dual-export entries](../TEA.md#dual-export-entries-embedding-as-a-figure)
- **draw-basics**: `v.tween`, `v.ease`, `v.noise`, `v.toCanvas`, `v.cursor`, `v.debugBox`, `v.log` → [Other View members](../TEA.md#other-view-members)
- **draw-styles**: `Style` keys `fill`, `stroke`, `weight`, `dash`, `blend`, `brush`, `effects`, `material`; CSS colours with `oklch()` and `color-mix()` → [Styles](../TEA.md#styles)
- **draw-shapes**: `v.background`, `v.rect`, `v.roundRect`, `v.circle`, `v.ellipse`, `v.arc`, `v.line`, `v.polygon`, `v.path`, `v.curve`; `v.linearGradient`, `v.radialGradient` → [Shapes](../TEA.md#shapes), [Shape helpers](../BRUSHES.md#shape-helpers)
- **draw-text**: `v.text`, `v.textBounds`, `u.textWidth`; `wrap`, `fit`, `halo`, `keepInside`; runs with `sub` and `sup` → [Text](../TEA.md#text)
- **draw-layout**: scopes `v.at`, `v.group`, `v.mask`, `v.clip`, `v.paper`; layout `v.bounds(drawing)`, `v.row`, `v.column` → [Scopes](../TEA.md#scopes), [Layout](../TEA.md#layout)
- **draw-pictures**: `tint` on `v.place`, `v.pixels` for raw RGBA, `figure.surface.pictureCosts()` → [Pictures](../TEA.md#pictures), [Animation and pictures](../BRUSHES.md#animation-and-pictures)
- **draw-images**: `import photo from "./photo.png"`, `export const images = { photo }`, `v.image(name)` → [Images](../TEA.md#images)
- **motion**: `@ianbicking/canvas-loop/motion`: `series`, `progress`, `envelope`, `cycle`, `wave`, `jiggle`, `walk`, `spring`, `springStep`, `smoothstep`, `lerp`, `clamp`, `ease` → [Motion helpers](../TEA.md#motion-helpers)
- **helpers**: `/random`: `rng(seed)`, `hash`, `noise1`; `/geometry`: `polar`, `ring`, `wobble`, `twoBone`; `/color`: `oklch`, `mix`, `shift`; `/creature`: `gait`, `blink`, `breath`, `strike`, `trail` → [Helpers](../TEA.md#helpers)
- **sound-voices**: an optional `sound(model, p)` export returning voices; `note` voices on `marimba`, `bell`, `kalimba`, `epiano`, `pad`; `u.scaleNote(step, { root, scale })`; `pluck`, `tone`, `noise` → [Sound](../TEA.md#sound), [Voice kinds](../TEA.md#voice-kinds), [Instruments](../TEA.md#instruments)
- **sound-samples**: `sample` voices by `name` (`ding`, `click`, `open`, `knock`, about 30 more); voice `id` and `at` → [Recorded sounds](../TEA.md#recorded-sounds), [The rules of voices](../TEA.md#the-rules-of-voices)
- **perf**: `--timing --ratio 2`, `--scene`, `--outline`, `--zoom`, `cli diff` → [Performance](../TEA.md#performance), [Seeing what you made](../BRUSHES.md#seeing-what-you-made)
- **brush-strokes**: `brush`: `ink`, `marker`, `pencil`, `chalk`, `airbrush`, `wash`, `bristle`, `smudge`, `wet` → [Brushes](../BRUSHES.md#brushes)
- **brush-gestures**: `gesture: { pressure, wobble, seed }`, `v.paper` → [Gestures](../BRUSHES.md#gestures), [Paper](../BRUSHES.md#paper)
- **effects**: `effects`: `blur`, `glow`, `shadow`, `saturation`, `wash`, `hatching`, `paper`, `shader`; group `opacity`, `blend`, `erase` → [Effects](../BRUSHES.md#effects), [Groups, blend, erase](../BRUSHES.md#groups-blend-erase)
- **effect-shader**: `effects: { shader }`: your own WGSL per pixel → [Your own shader](../BRUSHES.md#your-own-shader)
- **effect-glow**: `effects: { glow }`, `material: { emissive: 1 }`, `v.light` → [Making something glow](../BRUSHES.md#making-something-glow)
- **light**: `lighting` on a group, `v.light`, `material` (`bevel`, `shine`, `castsShadow`) → [Lighting](../BRUSHES.md#lighting)
