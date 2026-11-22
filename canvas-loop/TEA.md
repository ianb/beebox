# Writing a sketch (TEA)

A canvas-loop sketch follows The Elm Architecture (TEA). It is a pure fold:
`model = msgs.reduce(update, init())`, then `draw` returns the drawing of the
model. State changes only when `update` returns a new `Model`. Types, a
runtime deep-freeze, a double-run byte-diff and lint enforce this.

```sh
pnpm --dir canvas-loop run cli run src/examples/orbit-tea.ts \
  --events src/examples/orbit-tea-events.json --out out
```

Name sketch files `*-tea.ts`. The TEA lint applies to that suffix. The
[README](./README.md) covers running, the events file and the capture policy.

## Contract

A TEA sketch imports **only** `@ianbicking/canvas-loop` (types only), the
pure helper modules `@ianbicking/canvas-loop/motion`, `/random`,
`/geometry`, `/color` and `/creature` (values; see
[Motion helpers](#motion-helpers) and [Helpers](#helpers)) and, for a large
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

- **`init`** runs once, before frame 0, returning the initial `Model`.
- **`update`** folds one `Msg` into a new `Model`. Pure: same inputs → same
  output. Return a *new* value — never mutate `model` (it is deep-frozen; a
  mutation throws).
- **`draw`** returns the drawing of the `Model`. View-only: no randomness, no
  state store beyond the `p` argument. It cannot change the world.

A sketch without `params` writes `Util` (no type argument) and leaves out `p`.

`cli run` type-checks the sketch and the files it imports, and checks its
exports against this contract, before it runs: `update` and `draw` must take
the model `init` returns, and `draw` must return a drawing. A type error stops
the run and is listed in the transcript.

Capabilities are injected, not ambient — `update` gets `Util` (randomness,
params, log, `handled`) and no drawing; `draw` gets `View` (drawing, log,
snapshot) and no randomness. That withholding *is* the enforcement.

The lint preset caps functions at 2 parameters, except in `src/examples/`.
Elsewhere, put this exact comment on `update` and `draw`:
`// eslint-disable-next-line max-params -- TEA contract signature`.

Every param may also carry `label` (the words its control shows; default: the
param's name) and `hint` (a short line shown with it).

`Util` also has `record(keys, value)`: `u.record(IDS, () => 0)` builds a
`Record<Id, number>` for id-keyed state without casts. `DeepReadonly` keeps
tuples as tuples, so `Vec2` points can live in a `Model`.

## The `Msg` union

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

In a browser, mouse, touch and pen all arrive as the `mouse*` messages, so
one sketch serves a phone too. A drag that starts on the canvas does not scroll
the page, and a press always ends with `mouseup`, even when the finger leaves
the canvas or the browser cancels the touch. A finger has no hover: a touch
sketch gets `mousemove` only while pressed. Hit areas a fingertip must land
on want to be about 40 pixels across.

`mouseleave` says the pointer is gone: the mouse moved off the canvas, or a
finger lifted (after its `mouseup`). Clear hover state on it. A press that
slides off the canvas keeps sending `mousemove` until its `mouseup`; the
`mouseleave` comes after. An events file sends it as
`{ "frame": 90, "type": "mouseleave" }`, with no position.

Example: [`bounce`](./src/examples/bounce-tea.ts) — a drag as a mode on the model, from `mousedown` to `mouseup`.

## Frame-N guarantee

For each frame N, the runtime:

1. dispatches every scripted event for frame N, **in file order**, as msgs
   (a `param` event updates the runtime's param store *and* becomes a `param`
   msg; a `trigger` event becomes a `trigger` msg),
2. then dispatches `{ type: "tick", frame: N }`,
3. folding each through `update` in that order,
4. then calls `draw` **once** with the resulting model.

So the first event of frame N sees the state after frame **N−1**'s draw, and
each later event sees the folds before it. `draw` runs exactly once per frame headless. `init` runs once before frame 0.

In a browser, `draw` runs only when the frame's model is a new object, a
param changed, or input arrived; otherwise the canvas keeps the last picture.
So `draw` must read only `model` and `p`: a value from anywhere else (a module
`let`, the clock) would go stale. To animate, change the model on `tick`. A
figure scrolled off screen sleeps: its frames stop until it is back, as when
paused, and a sound playing when it left is cut off.

Example: [`pendulum`](./src/examples/pendulum-tea.ts) — physics stepped in `update` at a fixed time step.

## Drawing

Each drawing call on `v` returns a node and draws nothing by itself. `draw`
returns the frame's drawing, and the renderer draws it on a clear canvas.
Later items draw over earlier ones. Nothing on `View` sets state that a later
call reads: each call says how it paints. The calls keep the Canvas2D and p5
names and argument order.

```ts
import type { DeepReadonly, Drawing, RootDrawing, Style, View } from "@ianbicking/canvas-loop";

const RING: Style = { stroke: "#f8fafc", weight: 2 };

function drawPlanet(v: View, planet: DeepReadonly<Planet>, selected: boolean): Drawing {
  return [
    v.circle(planet.x, planet.y, planet.r, { fill: planet.color }),
    selected && v.circle(planet.x, planet.y, planet.r + 4, RING),     // a condition is &&
  ];
}

export function draw(v: View, model: DeepReadonly<Model>): RootDrawing {
  return [
    v.background("#0b1020"),
    model.planets.map((planet, i) => drawPlanet(v, planet, model.selected === i)),  // a loop is .map
    v.at({ translate: [250, 200] }, [                                               // a scope takes its children
      v.circle(0, 0, 20, { fill: "#facc15" }),
      v.text("Sun", { x: 0, y: 30 }, { fill: "#e2e8f0", align: "center" }),
    ]),
  ];
}
```

- A **`Drawing`** is a node, a list of drawings (nested lists are flattened),
  or `null`, `undefined` or `false` for nothing. A component is a function
  that returns one. `draw` returns a **`RootDrawing`**: the same without
  `undefined`. An empty frame returns `null` or `[]`.
- A loop that carries state (a running total, the previous point) can push
  into a local `const out: Drawing[] = []` and return it. Otherwise write
  `.map`, `&&` and components. For pieces placed one after another, use
  [`v.row` and `v.column`](#layout), not a cursor.
- A scope copies its children when it is called: changing the array later
  changes nothing.
- A node belongs to the frame that made it. Make the drawing again in each
  `draw`; to keep a drawing across frames, record it as a
  [picture](#pictures).
- `log`, `snapshot`, `cursor` and `control` are not drawings: call them as
  statements before `return`.

### Mistakes and what you see

| Mistake | What you see |
| --- | --- |
| `draw` has no `return` | `cli run` stops on a type error: `TS2355: A function whose declared type is neither 'undefined', 'void', nor 'any' must return a value`, or without a return type, `the export "draw" does not fit the sketch contract … Type 'void' is not assignable to type 'RootDrawing'`. With `--no-typecheck`: `RemovedCallError: … drawing calls as statements was removed: return the drawing from draw`. |
| A node made and not returned (`v.circle(…);` as a statement, a helper's result dropped) | The frame draws without it, and the transcript warns with its line: `warn: v.circle made a drawing that was not returned; put it in the list draw returns, or in a scope's children (at sketch-tea.ts:10:5)`. |
| A node kept and returned in a later frame | The frame fails: `group: this drawing was made in an earlier frame; make it again in draw, or record it once as a picture (at …)`. |
| A number where a child goes (`count && v.rect(…)` with `count` 0) | A type error: `Type 'number' is not assignable to type 'Drawing'`. With `--no-typecheck`: `a child must be a drawing …; got the number 0`. Write `count > 0 && …`. |
| A body function (`v.group(options, () => { … })`, the old form) | A type error. With `--no-typecheck`: `RemovedCallError: group(options, body function) was removed: group takes its children as a list`. |

### Styles

A shape call takes a `Style` as its last argument. A style is a plain object.
Keep the ones you reuse in `const`s and spread to vary them:

```ts
const CARD: Style = { fill: "#f8fafc", stroke: "#334155", weight: 2 };
const INK: Style = { stroke: "#1d2a44", weight: 3, brush: "ink" };
const LABEL: TextOptions = { size: 14, fill: "#334155", align: "center", valign: "middle" };

export function draw(v: View, model: DeepReadonly<Model>): RootDrawing {
  return [
    v.roundRect(20, 20, 160, 80, 8, model.hot ? { ...CARD, fill: "#fde68a" } : CARD),
    v.line(30, 80, 170, 80, INK),
    v.text("Sun", { x: 100, y: 50 }, LABEL),
  ];
}
```

| Key | Meaning | When left out |
| --- | --- | --- |
| `fill` | a CSS color string or a gradient handle | no fill |
| `stroke` | a CSS color string or a gradient handle | no stroke |
| `weight` | stroke width in logical pixels | 1 |
| `brush` | strokes become brushed marks: a preset name (`"ink"`), a preset with fields changed (`{ preset: "pencil", opacity: 0.6 }`), or a `Brush` | plain strokes |
| `gesture` | how the hand moves for brushed marks: `{ pressure, wobble, seed, faint }` | `{}` |
| `blend` | how the pixels combine with what is under them (`"multiply"`, `"screen"`, …) | `"normal"` |
| `erase` | `true` removes pixels instead of adding them | `false` |
| `dash` | lengths on, off, on, … for a plain stroke (`[6, 4]`); a brushed stroke cannot be dashed | solid |
| `cap`, `join` | line ends and corners of a plain stroke, as Canvas2D `lineCap` and `lineJoin` | `"butt"`, `"miter"` |
| `effects` | effects on this shape alone (see [BRUSHES.md](./BRUSHES.md#effects); your own WGSL per pixel: [Your own shader](./BRUSHES.md#your-own-shader)) | none |
| `material` | how the shape takes light inside a lit group (see [BRUSHES.md](./BRUSHES.md#lighting)) | flat matte |

A brush preset kept in a variable needs its type, or TypeScript widens
`preset` to `string`: `const SHADE: BrushPreset = { preset: "bristle", load: 0.4 }`.
[BRUSHES.md](./BRUSHES.md) lists the presets, their fields and gestures.

Colors are CSS strings: hex (`"#38bdf8"`), names (`"tomato"`), `rgb()`,
`rgba()`, `hsl()`, and the perceptual `oklch()`, `oklab()` and
`color-mix()` (`none` reads as 0). Build a palette in OKLCH: lightness 0..1, chroma 0..about
0.37, hue in degrees, so equal steps look equal and a hue keeps its
lightness. Mix two colours with `color-mix(in oklab, a, b 30%)` (also `in
oklch`, the short way round the hue circle, and `in srgb`); the colours
are mixed as given, then fitted. Every colour draws in sRGB: one outside it
keeps its lightness and hue and loses chroma until it fits.

```ts
const LEAF = (light: number, hue: number): string => `oklch(${light} 0.14 ${hue})`;
const mist = (c: string, t: number): string => `color-mix(in oklab, ${c}, oklch(0.9 0.03 230) ${Math.round(t * 100)}%)`;
```

The style is checked at each call. An unknown key, a negative `weight`, an
unknown brush name or a color that does not parse throws an error that names
the call and the key. After the run, a drawing that was off the canvas on
every frame, or text with no box (`w`) that crossed the canvas edge on every
frame, gets a warning naming its line.

### Shapes

```ts
v.background(paint)
v.rect(x, y, w, h, style)               v.roundRect(x, y, w, h, radius, style)
v.circle(x, y, radius, style)           v.ellipse(x, y, rx, ry, style)
v.line(x1, y1, x2, y2, style)           v.triangle(x1, y1, x2, y2, x3, y3, style)
v.arc(x, y, radius, start, end, style)  v.polygon(points, style)
v.path(commands, style)                 v.curve(points, closed, style)
```

- Points are `Vec2` tuples, `[x, y]`.
- `rect` and `roundRect` take the top-left corner and a width and height.
  `circle`, `ellipse` and `arc` take the centre and radii, as Canvas2D and SVG
  do (not p5's diameter): `v.circle(50, 50, 10, …)` is 20 across.
- `path` takes data-encoded commands: `["move", x, y]`, `["line", x, y]`,
  `["quad", cx, cy, x, y]`, `["bezier", c1x, c1y, c2x, c2y, x, y]`,
  `["close"]`.
- `curve` draws a smooth curve through every point. `closed` is required.
  `v.curvePath(points, closed?)` returns the same curve as path commands.
- `v.tube(points, { width, profile? })` and `v.offset(points, distance)` return
  outlines as data (see [BRUSHES.md](./BRUSHES.md#shape-helpers)).
- `v.linearGradient(x1, y1, x2, y2, stops)`, `v.radialGradient(x, y, radius,
  stops)` and `v.ellipseGradient(x, y, rx, ry, stops)` return gradient handles.
  Use a handle anywhere a color goes: `{ fill: v.radialGradient(…) }`.

### Text

```ts
v.text(s, { x, y, w?, h? }, options)       // a node
v.textBounds(s, { x, y, w?, h? }, options) // the bounds text draws, as data
v.textWidth(s, options)                    // width in logical pixels
u.textBounds(s, { x, y, w?, h? }, options) // in init and update: the same
u.textWidth(s, options)
```

| Option | Default |
| --- | --- |
| `size` | 12 |
| `font` (CSS family, e.g. `"Georgia, serif"`) | `"sans-serif"` |
| `style` (`"normal"`, `"italic"`, `"bold"`, `"bold italic"`) | `"normal"` |
| `fill` | `"#000000"` |
| `align` (`"left"`, `"center"`, `"right"`) | `"left"` |
| `valign` (`"top"`, `"middle"`, `"bottom"`, `"baseline"`) | `"top"` |
| `halo` (a color drawn as a band around the letters, under them) | none |
| `keepInside` (slide the text back inside the canvas, or a picture's box, 4px margin, when it would cross an edge) | off |
| `overlay` (the text floats over the drawing on purpose: the overlap check skips it) | off |
| `blend`, `erase` | as for a style |
| `wrap` | on when `w` is set |
| `fit` (shrink until the text fits the box) | off |
| `lineHeight` (multiple of `size`) | 1.25 |

- One line with no `w` draws at (x, y): `align` places it about `x` and
  `valign` about `y`. `"baseline"` puts the alphabetic baseline on `y`.
- With `w`, `x` is the box's left edge (not an anchor) and lines wrap at word
  breaks to the box width; `align` places each line inside the box. With `h`,
  `valign` places the lines inside the box.
- The bounds are `{ x, y, w, h, lines, size, overflow }`. `overflow` is true
  when the text does not fit the box.
- Use `textBounds` to place a label before drawing it, for example to size a
  backing box: measure, then return the box and the text in one list.
  `textBounds` measures where no transform moves the text; inside an `at`,
  the bounds are in the `at`'s coordinates.
- `u.textBounds` and `u.textWidth` measure in `init` and `update`, so a hit
  area or tile can be sized to its label instead of a guessed constant.
  Measure when you need it rather than storing widths in the model: a web
  font that loads later changes them. Headless runs and a browser can measure
  the same font slightly differently.
- Which fonts exist depends on the machine. Use common families, and end the list
  with a generic one (`"Georgia, serif"`); a list with no family the runtime
  has and no generic one gets a warning.
- Each character is drawn on its own: there are no ligatures, and scripts
  whose letters join or reorder (Arabic, Devanagari) are not shaped.
- The run warns, once per pair of texts, when two different texts overlap in
  a frame (the same text twice, as for a shadow, is not reported). A rotated
  text counts as the upright box around it. After ten pairs it stops
  reporting. A `halo` is part of the bounds; a `halo` in the background color
  keeps a label readable where it crosses a line. Text meant to float over
  other text (a tooltip, a hover hint by the pointer, a dragged label) takes
  `overlay: true`, and the check skips it; the text under it is still checked
  against the rest. Headless runs also warn when
  the font has no glyph for a character, which draws as an empty box or
  nothing; use a plain word or another character. Unicode subscript and
  superscript digits (`₂`, `⁻`) are missing in the headless fonts: write
  them as runs.

Text content can be a list of runs instead of a string, for formulas,
units and exponents. A run is a string or `{ text, sub?, sup?, style? }`:

```ts
const sub = (text: string) => ({ text, sub: true });
v.text(["H", sub("2"), "O"], { x: 40, y: 80 }, { size: 28, valign: "baseline" }) // H₂O
v.text(["10", { text: "−3", sup: true }, " mol L", { text: "−1", sup: true }], { x: 40, y: 120 }, UNITS)
v.text(["k", { text: "obs", sub: true, style: "italic" }], { x: 40, y: 160 }, LABEL)
```

- `sub` and `sup` draw at 0.7 × `size`; `sub` moves the baseline down by
  0.22 × `size`, `sup` up by 0.38 × `size`. `style` sets that run's style.
- Runs are one line, measured and drawn as one text: one box (the line box
  at `size`, which layout and `keepInside` use; a large subscript's
  descender can reach a little below it), one baseline, one `fill`, one
  `name`.
  `textWidth` and `textBounds` (on `v` and `u`) take runs too.
- A `w` box aligns the line inside it and does not wrap; `fit` shrinks every
  run together.
- These throw at the call: `\n` in a run, `wrap: true`, a run with both `sub`
  and `sup`, and any other key (a run in another color is its own `v.text`).

### Scopes

Each scope takes its children as its last argument and returns one node.

- `v.at({ translate?: [x, y], rotate?: radians, scale?: n | [sx, sy], skew?:
  [x, y], matrix?: [a, b, c, d, e, f] }, children)` transforms its children.
  The options apply as Canvas2D calls in the order matrix, translate, rotate,
  skew, scale, so `scale` acts on the points first. For another order, nest
  `at` calls. It has no layer: `erase` inside it erases the canvas beneath.
- `v.group({ name?, opacity?, blend?, effects?, lighting?, clip? }, children)`
  draws its children on their own layer, then composites the layer once.
  `erase` inside a group erases only the group's pixels. `effects` adds blur,
  a glow, a drop shadow, colour adjustments, a wash or hatching; `lighting`
  lights it (see [BRUSHES.md](./BRUSHES.md#effects)). `name` labels the group
  in warnings and `--scene` outlines.
- `v.mask(maskArt, children)` keeps `children` where `maskArt` paints, in
  proportion to its alpha: a gradient in the mask fades them out. Unlike
  `clip`, the mask is any drawing and its edge can be soft. Like `group`, the
  children draw on their own layer.
- `v.clip(shape, children)` clips its children to a polygon or path, or to the
  union of an array of them.
- `v.paper(settings, children)` sets the paper grain for the brushes and
  effects in its children (see [BRUSHES.md](./BRUSHES.md#paper)).

Example: [`effects`](./src/examples/effects-tea.ts) — `mask` fades a reflection out with a gradient.

### Layout

`v.bounds(drawing)` returns the layout box of any drawing of this frame:
`{ x, y, w, h, baseline }` in the coordinates where it is returned, or `null`
when it draws nothing. Measure a component's result instead of writing a
second function that computes its size.

- A shape is its geometry (a path by its curve) plus half its stroke weight.
  Miter spikes, brush wobble and effects are not counted.
- Text is exactly what `textBounds` gives. `baseline` is the first text's
  alphabetic baseline y, or `null` when the drawing has no text or a rotation
  or skew turns it.
- A placed picture is its box: `width × height` from its origin, or for one
  that sizes itself, the box around what it paints. Backgrounds, lights and
  `erase` shapes add nothing; a clip cuts the box.
- Measuring does not return the drawing: return it as well, or testing mode
  warns that it was not returned.

`v.row(options, children)` and `v.column(options, children)` place their
children one after another by their layout boxes and return one node, which
can go in another row or column. Options: `x`, `y` (default 0), `gap`
(default 0), `align`, `valign`, with `v.text`'s names. Draw each child at
`(0, 0)` and let the flow move it:

```ts
v.column({ x: 300, y: 330, gap: 6, align: "center" }, [
  v.text("Left pan", { x: 0, y: 0 }, LABEL),
  v.row({ gap: 4, valign: "baseline" }, model.left.map((w) => v.text(`${w} g`, { x: 0, y: 0 }, SMALL))),
])
```

- A row runs left to right. `valign` lines each child up and says what `y`
  is: `"top"` (default), `"middle"`, `"bottom"`, or `"baseline"` (each
  child's first text baseline on `y`; a child with no baseline sits on it by
  its bottom). `align` places the whole row about `x`: `"left"` (default),
  `"center"` or `"right"`.
- A column runs top to bottom. `align` lines each child up and says what `x`
  is; `valign` (`"top"`, `"middle"`, `"bottom"`) places the whole column about
  `y`. A column's baseline is its first child's, so a column sits in a
  baseline row by its first line.
- Each child is moved by its box, so a child drawn at its own `(0, 0)` and one
  drawn at `(240, 80)` land the same. A child that draws nothing a layout can
  place (`null`, a light) takes no room and no gap.
- Every node in the flattened children is one item. A component that returns
  a list (an arrow as a line and a head) becomes two items with a gap
  between; wrap it to make one: `v.at({}, arrow(v))`.
- The positions are fixed when the call returns. Text with `keepInside` that
  later slides back inside the canvas moves alone; the flow keeps the box
  from the call, so the text can then overlap its neighbour.

Example: [`scale`](./src/examples/scale-tea.ts) — a caption laid out as a column holding a row.

### Pictures

A picture records a drawing once and places it any number of times. Use one
for anything that does not change every frame: a background, a character
drawn in a few poses, a sign. A picture's drawing is reused across frames, so
a still part costs nothing to keep.

```ts
// Drawn around the middle of its floor; it sizes itself.
const STALL = (v: View, colour: string): Picture =>
  v.picture({ key: "stall", deps: [colour] }, () => [
    v.rect(-60, -60, 120, 60, { fill: colour }),
    v.polygon([[-60, -60], [0, -90], [60, -60]], { fill: "#7c2d12" }),
  ]);

export function draw(v: View, model: DeepReadonly<Model>): RootDrawing {
  const red = STALL(v, "#b91c1c");
  return [
    v.place(red, 80, 290),                           // floor's middle at (80, 290)
    v.place(STALL(v, "#1d4ed8"), 220, 290),          // a second version
    v.at({ translate: [360, 290], scale: 0.5 }, v.place(red, 0, 0)),
  ];
}
```

- `v.picture({ key, width?, height?, deps?, paper? }, body)` returns a
  `Picture`. `body` returns the picture's drawing in the picture's own
  coordinates. `v.place(picture, x, y, { opacity?, blend?, erase?,
  material?, tint? }?)` puts the body's (0, 0) at (x, y), under the scopes
  around it.
- **Size.** Leave `width` and `height` out and the picture sizes itself:
  its box is the box around everything its drawing paints, strokes, brush
  marks, blur, glow and shadow included. Draw it around a point that is
  convenient to place by (a tree's base at (0, 0), placed at the base), not
  inside a box you compute. `picture.x`, `picture.y`, `picture.width` and
  `picture.height` give its box in its own coordinates (`x`, `y` are often
  negative). Its body has no size to read: `v.width`, `v.height`,
  `v.background` and `keepInside` text are errors there. Give a size when the
  body needs one (a background, a full-canvas layer) or the picture should
  take a fixed room in a layout: the box is then 0..width × 0..height.
  Either way the size clips nothing: drawing outside the box is kept. `tint` is a colour the picture's colours move toward, by
  the colour's alpha: `tint: "oklch(0.85 0.04 240 / 0.4)"` takes a far tree
  40% of the way to haze. It is applied as the kept image is laid down, so
  it makes no new version.
- A **version** is the key, the size (or that it has none), the `paper` and the values of `deps`. `body` runs
  only when the version is new, and a new version is drawn again at every
  scale it is placed at: changing `deps` costs a full draw (see
  [BRUSHES.md](./BRUSHES.md#animation-and-pictures)). Put in `deps` everything the body reads that
  can change: a colour, a pose name, a param. `deps` are plain data (numbers,
  strings, booleans, `null`, and arrays and objects of these) compared by
  value. Leave `deps` out for a drawing that never changes.
- Call `v.picture` in every `draw` that places it: it returns the kept
  version without running `body`. A `Picture` from an earlier frame is
  refused at `place`. Versions not asked for stay kept for a while (within a
  memory budget), so poses that come back are not recorded again.
- Inside a sized picture's `body`, `v.width` and `v.height` are the
  picture's size, and `keepInside` text keeps inside its box.
- `log`, `snapshot`, `cursor` and `control` are errors inside `body`.
- A placed picture draws as if its drawing were drawn there: brush widths,
  effect lengths and text follow the scale of the scopes around it. Turned,
  or scaled between steps of 2^¼, it is drawn at the step's scale and
  resampled, slightly softer; turning it costs no new draw (see
  [BRUSHES.md](./BRUSHES.md#animation-and-pictures)).
- Headless runs record a kept version again and compare: in the frame that
  made it, in the next two frames, and then whenever it is asked for 30 or
  more frames after its last comparison. A body that
  reads a value not in `deps` warns, naming the picture and the first
  difference; a value that changes and comes back within half a second can
  go unseen. A picture whose `deps` change in every frame warns too: it gains
  nothing.
- `paper` sets the paper the picture's brushes use. A picture never takes
  the paper of the scope it is placed in.

`v.pixels({ key, width, height, deps? }, fill)` makes a fixed-resolution
image: `fill({ data, width, height })` writes straight RGBA bytes (alpha is
every fourth byte; 255 is opaque) into a zeroed array when the version is
new. Place it like a picture; scaled up, it blurs as an image does.

Example: [`paint`](./src/examples/paint-tea.ts) — finished strokes drawn through a chain of pictures.

### Images

A sketch draws a PNG, WebP, AVIF or JPEG file that sits beside it: a photo
background, a sprite, a texture. The import is the file's bytes; the runtime decodes each
declared image once, before `init`, and `v.image(name)` hands it back as a
`Picture`.

```ts
import photo from "./photo.png";

export const images = { photo };

export function draw(v: View): RootDrawing {
  const pic = v.image("photo");
  // Fit the canvas width, keeping its shape.
  const s = v.width / pic.width;
  return [v.at({ scale: s }, [v.place(pic, 0, 0)])];
}
```

- **Import** a file beside the sketch: `import photo from "./photo.png"`
  (a `Uint8Array`; `.webp`, `.avif`, `.jpg` and `.jpeg` alike, in lower
  or upper case, so a camera's `IMG_1.JPG` works; mixed case such as
  `.Jpg` does not). In a Bee Box figure, a file elsewhere in the box works
  too: `import photo from "@/files/photo.png"`. Nothing is fetched at run
  time.
- **Declare** each image in `export const images = { name: bytes }`. Only
  declared images can be drawn; `v.image` with another name is an error
  that lists the declared names. A Bee Box figure lists `images` in the
  module it hands to `mountSketch`, beside `init`, `update` and `draw`.
- **Draw** with `v.place(v.image(name), x, y, options?)`, like any picture:
  its `width` and `height` are the file's pixels, `at` scales and rotates
  it (scaled up, it blurs), and `opacity`, `tint` and `blend` apply.
  Call `v.image` in each `draw`; the decoded image is kept for the run.
- **Decoding.** Pixels are converted to sRGB (a file with no colour
  profile is taken as sRGB) with straight alpha, as `v.pixels` gives them.
  The browser and headless runs decode with different libraries, so a
  colour can differ by a level or two between them; each run is the same
  every time. An animated PNG or WebP draws its default image when
  present, otherwise the first frame; an animated AVIF (an image
  sequence) is refused before `init`, as its frames cannot be sized before
  decoding: use a still AVIF, a WebP or a PNG. An AVIF may carry an ICC
  profile, or state BT.709, BT.2020 or Display P3 primaries with the sRGB
  or BT.709 transfer, at any bit depth; an HDR AVIF (PQ or HLG transfer)
  is refused before `init`, since the headless decoder does not tone-map
  it as a browser does. An AVIF's rotation and mirroring (`irot`,
  `imir`) are applied in both runtimes, its size after turning. A PNG
  whose chunks, image data or scanline filters are corrupt is refused
  before `init` in both runtimes. A PNG or WebP with an EXIF orientation
  other than 1 is refused before `init` (one runtime turns it, the other
  does not): turn the pixels themselves and save it without one.
- **JPEG.** A JPEG is drawn turned by its EXIF orientation, in both
  runtimes, and its `width` and `height` are after turning (a photo
  taken upright is upright). An ICC profile is converted to sRGB. A JPEG
  has no alpha. Baseline and progressive, grey or colour, 8-bit JPEGs are
  drawn; refused before `init`: arithmetic coding, 12-bit samples,
  lossless and hierarchical JPEGs (not every browser decodes them), CMYK
  (the two runtimes convert it differently), a deferred height, two EXIF
  segments or one after the image data starts, more than one EXIF
  orientation or one in the Exif sub-IFD, and a file cut short (no end
  marker). A file whose image data
  is damaged but whole is not detected: both runtimes draw the same wrong
  pixels, or grey for rows that are missing.
- **Limits**, checked before anything decodes: each file at most 4 MB;
  a sketch's declared files at most 4 MB in all; at most 2048 px a side;
  at most 32 MiB of decoded pixels in all (width × height × 4 bytes per
  image). A file that is missing, too large or outside the sketch's
  directory (a box figure: outside the box) fails the build naming the
  import; one that is over a limit or does not decode fails before `init`
  naming the image.
- **Editing** only the image file, with no code change, needs the figure
  reloaded to show the new pixels.

Example: [`images`](./src/examples/images-tea.ts) — a badge drawn at several sizes, faded, tinted and spun.

### Names and hits

Give a drawing a `name`, and a mouse message says when the pointer is on it.
`update` reads the name instead of repeating `draw`'s position math. `name`
goes in a shape's style and in the options of `v.text`, `v.at`, `v.group`,
`v.place`, `v.row` and `v.column`; it adds no layer.

```ts
v.at({ translate: [150, 200], name: "pan-left" }, [
  v.arc(0, 0, 60, 0, Math.PI, { fill: "transparent", stroke: INK, weight: 3 }),
  model.left.map((w, i) => v.circle(-30 + 20 * i, 12, 9, { fill: GOLD, name: `weight-${w.id}` })),
]),
v.text("Left", { x: 150, y: 290 }, LABEL),        // unnamed: does not block the pan
```

```ts
case "mousedown": {
  const weight = msg.targets.find((t) => t.startsWith("weight-"));
  if (weight !== undefined) { u.handled("remove-weight"); return removeWeight(model, weight); }
  if (msg.targets.includes("pan-left")) { u.handled("add-weight"); return addWeight(model, "left"); }
  return model;
}
```

- `msg.target` is the innermost name under the pointer; `msg.targets` lists
  every name on its path, innermost first (`["weight-3", "pan-left"]`). Use
  `targets.includes(…)` for a name that can hold named drawings.
- A shape hits where it paints: its fill, and the band its stroke draws. A
  ring with only a stroke misses in its hole; add `fill: "transparent"` to
  fill it. Text hits in its `textBounds` box.
- Only named drawings take a hit. An unnamed label drawn over a named pan
  does not block it. To give a small control the 40-pixel area a fingertip
  needs, draw a larger `fill: "transparent"` shape under the same name.
- Build names from the model's ids (`weight-${w.id}`), and in `update` look
  the id up again: an item `update` has removed since the frame was drawn is
  not found, so ignore it.
- `v.clip` and `v.mask` take no options: wrap them in `v.at({ name }, …)`.
- The hit scene is the last frame drawn before the message: the first event
  of frame N hits frame N−1's drawing, as an events file sees it. At frame 0
  nothing is drawn, so `targets` is empty. A replay gives the same targets.
- `--scene` outlines print each node's name, so you can read the names a
  frame holds; the transcript prints `on weight-3 in pan-left` after the
  position.
- Known gaps. A headless run and a browser can measure text slightly
  differently, so a click a pixel inside a text's edge can miss in one of
  them. While the playground is paused, clicks hit the last running frame,
  not what the paused redraw shows. When the GPU is behind, a click hits the
  newest recorded frame, which can be one display frame ahead of the image
  on screen.

Example: [`scale`](./src/examples/scale-tea.ts) — clicks on named pans and on the weights inside them.

### Other `View` members

- `v.width`, `v.height`: the canvas size, or the picture's size inside a
  picture body.
- `v.tween(keys, t, ease?)`: a number moving through keyframes
  `[[time, value], …]` (sorted by time) at time `t`, eased within each span:
  `v.tween([[0, 40], [30, 260], [60, 260]], model.frame, "in-out")`. It holds
  the first and last values outside the keys. `v.tweenPoint` does the same
  for tuples (points, colour channels). Eases: `"linear"` (default), `"in"`,
  `"out"`, `"in-out"`, `"out-back"` (overshoots and settles), `"step"`
  (holds, then jumps at the span's end). A keyframe `[time, value, ease]`
  eases the span it starts with its own curve. Two keyframes at the same time
  make a jump. `v.ease(name, u)` is one curve at `u` in 0..1.
- `v.noise(x, y?, z?)`: smooth value noise, 0..1, of its coordinates, as p5's
  `noise`. The run's seed sets it. Use it for flicker and texture in `draw`,
  which has no `random`.
- `v.toCanvas(point, scopes)`: `point` in canvas coordinates, when it sits
  inside the `at` scopes listed outermost first:
  `v.toCanvas([0, -40], [{ translate: [200, 150] }, { rotate: angle }])`.
- `v.light(light)`: a light node for a lit group (see
  [BRUSHES.md](./BRUSHES.md#lighting)).
- `v.debugBox(label, x, y, w, h)`: a labelled box drawn only with
  `run --outline`. It is a node: return it.
- `v.control(name, box)`: see [Inputs over the canvas](#inputs-over-the-canvas).
- `v.cursor(kind)`: the pointer's look over a browser figure. It starts as
  the normal arrow. Set `pointer` over something a tap acts on, `grab` over
  something draggable, and back to `default` elsewhere. Headless, it does
  nothing.
- `v.log(...args)`: a frame-tagged transcript line. `console.log/warn/error`
  also land in the transcript.
- `v.snapshot(label?)`: capture this frame.

`v.ctx`, `v.cache`, `v.sprite`, `v.image` and `v.paperTexture` are gone; a
call throws `RemovedCallError` naming what replaces it. Use pictures for
`cache`, `sprite` and `image`, `effects: { paper }` for `paperTexture`, and the
`View`'s calls, `at({ matrix })` or `v.pixels` for `ctx`.

Example: [`lamps`](./src/examples/lamps-tea.ts) — animation as tweens of the frames since a recorded click.

## Motion helpers

Time comes on every `tick` twice: `frame` counts steps, and `t` is seconds
since the run began (`frame / 60` in a browser; `frame / fps` headless, so a
`--fps 30` run plays motion at real speed). Write durations, periods and
speeds in seconds and px per second, and store `t` in the model on each tick.
Per-step simulation (`vy += GRAVITY` each tick) stays per step;
`TICKS_PER_SECOND` converts.

`@ianbicking/canvas-loop/motion` holds pure functions of time, importable as
values anywhere: module constants, sibling helpers, `update` and `draw`.

```ts
import { series, progress, walk, walkAt, wave, spring } from "@ianbicking/canvas-loop/motion";
```

- **Spans.** `span(start, dur)`, `after(prev, dur, gap?)` and
  `series(start, [["wake", 2], ["breakfast", { dur: 5, gap: 0.5 }]])` make
  typed stretches of time: `day.breakfast.start`, `.dur`, `.end`. A span holds
  `t` from its start up to, not including, its end, so where two meet the later
  one owns the instant. `within(t, s)`, `local(t, s)` (seconds since it
  started), `progress(t, s, ease?)` (0..1, clamped), `fade(t, s, ease?)`, and
  `envelope(t, s, { in, out })` (up over the first `in` seconds, down over the
  last `out`: a bubble or a banner).
- **Loops and waves.** `cycle(t, period, offset?)` gives the pass `i`, seconds
  `t` into it and the phase `u`; `offset` (in periods) staggers items. `wave`
  (sine, -1..1 by default) and `zigzag` (triangle) take `{ lo, hi, phase }`;
  `hop` (|sin|, 0..1) takes `{ phase }`. Give each item its own `phase` so a
  crowd doesn't move in step. `jiggle(t, period, halfLife)` is a swing from rest that halves every
  half-life: a struck bell, a shake, a landing wobble.
- **Walks.** `walk(stops, { start, speed })` times a walk through
  `{ at, wait?, speed? }` stops (a stop's `speed` is the leg into it, for
  stairs). `walkAt(w, t)` gives `p`, `heading` (radians), `speed`, `moving`,
  `distance` and `stop`; `arrival(w, i)` is the span spent at stop `i`, so a
  story can start when someone arrives. Drive a gait from `distance`, not
  time, and feet keep pace: `hop(at.distance / stride, 1)`.
- **Springs.** `spring(t, { bounce, visualDuration, velocity })` goes from 0
  toward 1 `t` seconds after it started, overshooting when `bounce` > 0; it is
  closed form, so any `t` is exact. `springSettle(cfg)` is when it has settled,
  for starting what comes next. Defaults: `bounce` 0.25, `visualDuration` 0.4 s.
  For a target that moves (following the pointer, a card let go mid-fling),
  keep `{ x, v }` in the model and step it each tick:
  `springStep(s, { target, bounce, visualDuration }, 1 / TICKS_PER_SECOND)`.
  It keeps its velocity when the target changes, so nothing jolts.
- **Numbers.** `clamp`, `lerp`, `remap(x, from, to, ease?)`, `smoothstep`,
  `mod` (never negative) and `hump(u)` (0 → 1 → 0: the lift of a throw).
- **Easing.** `ease`, `tween` and `tweenPoint` are here too, so helper files
  without a `View` can use them. Ease names: `linear`, `in`/`out`/`in-out`
  (cubic), `step`, `smooth` (smoothstep), and `in-`, `out-` and `in-out-` of
  `sine`, `quad`, `cubic`, `quart`, `quint`, `expo`, `circ`, `back`,
  `elastic` and `bounce`.

To start an animation at a click, note the click and stamp it on the tick:
input for frame N folds before frame N's tick, so the model still holds the
previous `t`.

```ts
case "mousedown": return { ...model, struck: true };
case "tick": return { t: msg.t, struckAt: model.struck ? msg.t : model.struckAt, struck: false };
// in draw: angle = 0.5 * jiggle(model.t - struckAt, 0.9, 0.6)
```

Example: [`motion`](./src/examples/motion-tea.ts) — a loop scheduled as a `series`, ducks on a `walk` that bob by distance, a bell that `jiggle`s when clicked.

## Helpers

Four more pure modules, importable as values like `/motion`. Box figures may
use them too.

- **`/random`.** `hash(x, y?, salt?)` is a repeatable 0..1 for a point: use it
  for random-access choices (this tree's height). `rng(seed)` is a seeded
  stream; it keeps state between calls, so make one where you use it and use
  it up there (`const r = rng(12); const stars = Array.from({ length: 40 }, () => [r() * W, r() * H])`),
  never from `draw` across frames. `noise1(x, salt)` is smooth noise, -1..1,
  one bump per unit.
- **`/geometry`.** `dist`, `angle` (radians; y points down), `lerpPoint`,
  `polar(center, r, a)`, `ring(center, { r, n, start?, ry? })` (points round a
  circle or ellipse), `box(x, y, w, h)` (corners), and
  `wobble(points, { seed, amp?, step?, closed? })`: an outline resampled and
  nudged by smooth noise, so edges waver like a hand's.
  `twoBone(root, target, { upper, lower, bend })`: where a knee or elbow goes
  for a limb reaching from `root` to `target` (`bend: -1` points the knee
  forward for a walker facing right).
- **`/color`.** Colours as OKLCH triples, `[lightness 0..1, chroma, hue°]`:
  `oklch(c, alpha?)` writes the CSS, `mix(a, b, u)` mixes in OKLab (no grey
  hue sweep between neighbours, a clean grey between opposites), and
  `shift(c, { l?, c?, h? })` adjusts.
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

Example: [`creature`](./src/examples/creature-tea.ts) — walkers with a gait from distance, blinking and breathing, a hammer, and a tail.

## Sound

An optional `sound(model, p)` export returns the sounds the model holds, as
voices. The runtime calls it after every tick, in both runtimes.

```ts
export function sound(model: DeepReadonly<Model>): readonly Voice[] {
  return model.hits.map((h) => ({ id: `hit-${h.n}`, at: h.frame, kind: "sample", name: "ding", variant: h.n }));
}
```

### Choosing sounds

You cannot hear the result, so choose by meaning. Use a recorded sound from
the library for an event, and an instrument note for anything musical or
anything that shows a value by pitch. Use `tone`, `noise` and `pluck` only
when nothing below fits.

| The figure… | Use |
|---|---|
| confirms a right answer, a match, a reward | `sample` `ding`, `confirm`, or `chime` |
| rejects a move or an answer | `sample` `error` (once; never repeat it rapidly) |
| responds to a press, a toggle, a selection | `sample` `click`, `toggle`, `select`, `tick` |
| shows objects landing, touching, dropping | `sample` `knock`, `thud`, `clink`, `metal`, `drop` |
| shows a value rising or a count growing | `note` with `u.scaleNote(count)` on `marimba` or `kalimba` |
| finishes a level or a whole task | `sample` `fanfare` or `steel-drum`, or a three-note `bell` or `epiano` run |
| needs a soft background chord | `note` on `pad`, with `duration`, at gain 0.1–0.2 |

Rules that keep a figure pleasant:

- Make a sound for an event the learner caused or should notice. Never make a
  sound every frame or on every hover.
- Keep gains low: 0.3–0.5 for one sound, 0.15–0.25 each when sounds overlap.
  Voices add up and clip at ±1.
- Space repeated sounds at least 4–6 frames apart, and vary `variant` (and a
  small `rate` change, 0.9–1.1) so a repeated sound does not sound mechanical.
- Use notes from one scale. `u.scaleNote(step)` gives the pentatonic scale on
  C4, where any notes sound well together.
- Prefer short sounds. Silence is fine: a figure with no sound is better than
  one with a harsh sound.

### Voice kinds

Every voice has `id`, `at` (the frame it starts on) and `gain` 0..1 (default 0.5).

- `sample`: a recorded sound. `name` (below), `variant` (which take, default 0;
  wraps around), `rate` 0.5–2 (playback speed: faster is higher and shorter).
- `note`: an instrument note. `instrument` (below), `note` (a name: a letter,
  an optional `#` or `b`, and an octave, as `"C4"`, `"F#5"`, `"Bb3"`;
  C0–C9), `duration` seconds (optional; a struck instrument rings at most this
  long; the `pad` holds this long, then fades over 0.4 s). Notes are scaled so
  their loudest sample is `gain`.
- `pluck` (`freq`, `decay` seconds, `brightness` 0..1), `tone` (`freq`,
  `duration`, `wave` sine/triangle/square), `noise` (`duration`): raw
  primitives. A `square` tone is harsh; avoid it.
- `noise` takes `color` (`white`, the default, hisses; `pink` rustles like
  leaves; `brown` rumbles like wind) and `attack` (seconds to swell in, less
  than `duration`; it then falls away over the rest). Without `attack` it starts
  loud and dies away fast, a click or a swish. A gust of wind:
  ``{ id: `gust-${n}`, at, kind: "noise", color: "brown", duration: 4, attack: 1.5, gain: 0.2 }``.

`u.scaleNote(step, { root, scale })` returns a note name `step` scale steps
from `root` (default `"C4"`; negative steps go down). `scale` is `pentatonic`
(default), `major` or `minor`. A result outside C0–C9 is an error, so keep
the step in range (`count % 10` stays within two octaves). Call it in
`update` and keep the note in the model.

### Instruments

| Instrument | Sound | Default length |
|---|---|---|
| `marimba` | wooden bars, warm and short | 1.2 s |
| `bell` | a church-like bell, long ring | 3 s |
| `kalimba` | thumb-piano tines, a bright pluck | 1.5 s |
| `epiano` | electric piano, soft and round | 1.5 s |
| `pad` | a sustained, soft synth tone | `duration` (1.5 s) |

### Recorded sounds

Recordings from Kenney's audio packs (kenney.nl, CC0). "Takes" is how many
variants the name has.

| Name | Takes | Sound and use |
|---|---|---|
| `ding` | 4 | a short, clear glass ding: a correct answer, a match, a small reward |
| `chime` | 2 | a longer glassy chime that rings out: an arrival, a finished step |
| `bell` | 3 | a struck metal bell: an alarm, a timer done, a round over |
| `confirm` | 4 | a soft rising two-note confirmation: saved, accepted, done |
| `error` | 4 | a low buzzy 'no': a wrong answer, a blocked move |
| `question` | 4 | a short questioning blip: a hint, a prompt to look |
| `click` | 5 | a crisp button click: pressing a control |
| `tick` | 3 | a tiny tick, quieter than a click: a counter step, a clock, a slider notch |
| `select` | 4 | a light selection blip: picking an item |
| `toggle` | 4 | a switch flipping: turning something on or off |
| `open` | 4 | a short opening swipe: a panel or lid opening |
| `close` | 4 | a short closing swipe: a panel or lid closing |
| `rise` | 3 | an upward sweep: growing, zooming in, levelling up |
| `fall` | 3 | a downward sweep: shrinking, zooming out, going away |
| `drop` | 4 | a soft plop: dropping an item into place, a droplet |
| `pop` | 2 | a tiny pop: a bubble, a seed, something appearing |
| `knock` | 4 | a light knock on wood: a block landing, a tap on a table |
| `thud` | 4 | a soft, dull thud: something soft landing, a ball on grass |
| `clink` | 4 | a light glass clink: glassware touching, a test tube set down |
| `metal` | 4 | a light metal hit: a tool, a lid, a pipe |
| `step-grass` | 3 | a footstep on grass |
| `step-wood` | 3 | a footstep on a wooden floor |
| `step-stone` | 3 | a footstep on concrete or stone |
| `step-snow` | 3 | a footstep in snow |
| `page` | 2 | a page turning: a book, a card flipping over |
| `coins` | 2 | coins jingling: money, collecting a reward |
| `creak` | 2 | a wooden creak: a door, a branch, a floorboard |
| `chop` | 1 | a chop: an axe, a knife on a board |
| `card` | 3 | a card placed on a table |
| `dice` | 2 | dice thrown onto a table |
| `power-up` | 2 | an electronic rising arpeggio: a power-up, a level gained (game-like) |
| `zap` | 2 | an electronic zap: electricity, a laser, a spark (game-like) |
| `fanfare` | 2 | a short plucked-strings flourish: a win, a level complete |
| `steel-drum` | 1 | a short steel-drum flourish: a bright, cheerful success |

### The rules of voices

- A voice is one sound. Give each new sound a new id (keep a counter in the
  model). Returning a voice again is harmless; returning its id with
  different data is an error. Dropping it from the list does not stop it.
- `at` is the frame it starts on. A new voice may not start before the frame
  that first returns it, so a longer run never changes earlier audio. Events
  for frame N run before its tick, so a click can ask for a sound in the
  model and frame N's `tick` stamps it with `msg.frame`: it starts on the
  click's frame.
- At most 32 new voices a frame.
- A voice budget keeps busy moments from piling up: a new voice is dropped
  when 4 kept voices of the same sound, or 16 in all, start within 15 frames
  (a quarter second) of its start, before or after it. Each voice counts for
  that quarter second whatever its length, so a long tone repeated slowly is
  not limited. The same sound is a
  sample by name (any `variant` or `rate`), a note by instrument and note
  name, or a `pluck` or `tone` by `freq`. The budget is a safety net: a run's
  first dropped voice is a warning (a development page's too), so choose which
  hits to sound. A dropped voice stays dropped; later ones show as
  `sound dropped "hit-9" thud: …`. Both runtimes drop the same voices.
- Headless runs write `sound.wav` and `sound.png` (the waveform, a red mark at
  each voice start, a grey line each second) beside the frames, and a
  transcript line per voice (`sound sample "hit-3" ding #3`). The same voice
  renders the same samples in both runtimes.
- In a browser, sound starts after the first click, key press or control
  change on the figure; that input's own sound plays. The recorded sounds load
  separately when the figure first appears; a `sample` voice due while they
  load waits up to 0.25 s, then is dropped with a console line. Restart stops
  sounding voices.
- Replay from the start is exact. Seeking to a frame is not supported yet.
- Example: [`sound`](./src/examples/sound-tea.ts).

## Params reference

`params` is a record of declarations. Five types:

| Type | Declaration | `p` value |
| --- | --- | --- |
| number | `{ type: "number", min, max, default, step?, control? }` | `number` — a slider, or with `control: "field"` a box the person types into (only a valid, in-range value is sent; `step: 1` requires a whole number) |
| boolean | `{ type: "boolean", default }` | `boolean` |
| select | `{ type: "select", options: [...] as const, default }` | union of `options` |
| text | `{ type: "text", default, placeholder?, multiline?, maxLength? }` | `string`, empty allowed — a text box (a textarea with `multiline`) for typed answers, formulas, predictions |
| trigger | `{ type: "trigger" }` | — (arrives only as a `trigger` msg) |

Declare with `as const satisfies ParamsDecl` so selects narrow to their option
union. Read values via `u.params.name` (in `update`) and the `p` argument (in
`draw`). Triggers carry no value — handle the `{ type: "trigger", name }` msg.

Every declaration also takes `label`, `hint` and `panel`. `panel: false`
keeps the param out of the side panel.

Example: [`orbit`](./src/examples/orbit-tea.ts) — every param kind; a trigger resets the model and leaves the params.

### Inputs over the canvas

`v.control(name, { x, y, w, h?, size?, align?, bold? })` in `draw` puts the
param's native input over the canvas at that box (logical pixels) for this
frame: a slider or number field, checkbox, select, text box or button. Browser
figures place the real `<input>`/`<select>`/`<textarea>` there and take it out
of the panel; headless renders draw a stand-in showing the current value, so
frames show the layout. Call it every frame the input should show: an input not
placed in a frame is hidden (a three-species equation places three boxes).
Scripted `param` events drive it headless as before. A text box sends every
edit (empty included) as a `param` msg, so `update` sees the answer as it is
typed; keys typed into it are not `keydown` msgs. Use `u.handled` and a check
button, or check on each edit, as the exercise needs. Only `mountSketch` figures
place inputs so far; the React figure and the playground keep the panel.

Example: [`answer-box`](./src/examples/answer-box-tea.ts) — a typed answer checked on each edit.

## Activity

An optional `activity(model)` export turns the state into a small data
object, the way `draw` turns it into pixels:

```ts
export function activity(model: DeepReadonly<Model>): Record<string, unknown> {
  return { molecules: model.molecules.map(formula), openBonds: openBonds(model) };
}
```

After an input `update` handled (it called `u.handled`) or a param change,
the runtime calls it on the new model and adds the result as `activity` to
the event it streams to the host (`onEvent`). Headless transcripts show it as
an `activity {…}` line. Keep it pure and small: what the state means, not
the whole model. If it throws or returns a non-object, the event goes without
it and the console warns once; the sketch keeps running. What the host does
with it is the host's business: a beebox figure logs it as the person's
activity for the chat agent.

Example: [`answer-box`](./src/examples/answer-box-tea.ts) — `activity` after each handled input.

## Events file

The format is in the [README](./README.md#events-file). A mouse entry can aim
at a named drawing with `"target": "pan-left"` instead of `x` and `y`.

## Engagement verdicts

Every scripted **interaction** event (mouse, key, trigger — not `tick`, not
`param`, not `snapshot`) gets an engagement verdict on its transcript line, so
an events file reads as a test of whether each input connected:

```
**[frame 30]** mousedown (180,216) on pan-left → add-weight
**[frame 40]** keydown ArrowUp → Δmodel
**[frame 55]** mousedown (200,150) → (unhandled)
```

- **a name**: `update` called `u.handled("add-weight")` (several calls
  join with `, `). `on pan-left` names the [drawings hit](#names-and-hits).
- **Δmodel**: no name, but `update` returned a different model reference.
- **(unhandled)**: no name and the same model. Nothing engaged.

A `tick` changes everything and handles nothing; an absorbed click (a toggle
already in its target state) handles and changes nothing. Call `u.handled`
when `Δmodel` is too coarse. A scripted click aimed at a moving target that
has drifted reads `(unhandled)`, so the miss shows in the transcript. `param`
changes keep their own `param: name → value` line. The browser runtime
streams the same signal on its `onEvent` entries as `handled?: readonly
string[]` and `changed?: boolean`.

## Dual-export entries (embedding as a figure)

A TEA module may ALSO carry a `default` export — a host-specific figure
factory that hands the named exports to the imperative browser API:

```ts
export default (cl, { mount, figure }) =>
  cl.mountSketch(mount, { module: { params, canvas, init, update, draw }, initialParams: figure.params });
```

The CLI reads only the contract exports and ignores `default`, so one file is
both the headless sketch and the figure entry.

`mountSketch(mount, opts)` lives at `@ianbicking/canvas-loop/browser` — the
React-free twin of `<SketchFigure>` (which delegates to the same runtime
attach). Its opts: `module` (validated TEA module object), `seed?`,
`autoplay?`, `panel?` (declaration-generated controls; default on when the
module declares params), `transport?` (play/pause/restart; default off —
embeds are frameless), `initialParams?` (validated against the declaration;
unknown names or mismatched types warn and fall back to defaults),
`onParamsChange?`, `onEvent?`, `onError?`. It draws with WebGPU: a browser
without it reports `NoWebGpuError` through `onError`, and one with no GPU
adapter `NoGpuAdapterError`. It injects no styles — hosts import
`@ianbicking/canvas-loop/browser/figure.css` (CSP-clean by construction).

It returns the figure's teardown, which also carries the host's controls:
`setParam(name, value)`, `trigger(name)` and `dispose()`. Each call counts as
a user gesture (it unlocks sound) and is checked like a panel edit: an
unknown name, a mismatched value or a number off a whole-number `step` warns
and is ignored, an out-of-range number is clamped. A call before the figure runs applies when it starts, but
cannot unlock sound. `onParamsChange` reports every applied change, the
host's and a restart's included, so a page can push values in and hear them
out:

```ts
const figure = mountSketch(el, { module: sketch, panel: false, onParamsChange: (v) => (slider.value = String(v.size)) });
slider.addEventListener("input", () => figure.setParam("size", slider.valueAsNumber));
chime.addEventListener("click", () => figure.trigger("ring")); // a button outside the figure plays the sketch's sound
```

A figure's log (`v.log` and warnings) goes to the browser
console as `[canvas-loop] frame N: …`. The figure shrinks to fit a narrow column; the
canvas keeps its aspect ratio and pointer input stays accurate.

## Performance

A sketch can hold 60 frames/s and still waste work on every frame. `run
--timing --ratio 2` shows draw, CPU and GPU time per frame;
[cost warnings](./BRUSHES.md#cost-warnings) name the worst drawings.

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
- Effects add passes every frame they are drawn:
  [BRUSHES.md](./BRUSHES.md#effects) gives the cheaper forms.

## The discipline (one list)

- **All state in `Model`.** No module-level `let`/`var`; `const` for fixed
  data/functions only.
- **State changes only by `update` returning a new `Model`.** Never mutate
  `model` (assignment, `delete`, `push`/`splice`/`sort`/…).
- **`draw` returns its drawing.** Every node it makes goes into the list it
  returns.
- **Modes as a discriminated-union field** on the model
  (`mode: { type: "idle" } | { type: "dragging"; index: number }`) + exhaustive
  switch — a statechart's modal part, zero machinery.
- **No async.** No `async`/`await`/`.then`/`new Promise`; runs are synchronous.
- **Exhaustive switch on `msg.type`.** List every case; no `default`.
- **Import only `@ianbicking/canvas-loop`** (types only), its pure helper
  modules (`/motion`, `/random`, `/geometry`, `/color`, `/creature`), and
  sibling `./<name>-tea.js` helpers.

Lint enforces most of it on `*-tea.ts` (`tea/no-module-state`,
`tea/no-model-mutation`, `tea/no-async-sketch`, `tea/no-classes`,
`no-restricted-imports`, and type-aware `switch-exhaustiveness-check`).
All are in the plugin's `configs.recommended`; the last needs a type-aware
typescript-eslint setup, and a sketch must be in a tsconfig project.

## Worked example

[`src/examples/orbit-tea.ts`](./src/examples/orbit-tea.ts) +
[`src/examples/orbit-tea-events.json`](./src/examples/orbit-tea-events.json): a sun with
three orbiting planets. It declares every param type (`speed-scale` number,
`show-orbits` boolean, `focus` select, `reset` trigger), keeps a mode union
(`{ type: "idle" } | { type: "selected"; name }`), and names each planet, so
a click on a *moving* planet selects it by name with no position math in
`update`; ArrowUp and ArrowDown change the selected planet's speed. The
events file aims its clicks with `"target": "planet-Venus"`.

`draw` returns one list: a `.map` over the planets, `&&` for what a param or
the mode turns on, and a small component per planet:

```ts
return [
  v.background("#0b1020"),
  p["show-orbits"] && model.planets.map((pl) => v.circle(SUN.x, SUN.y, pl.orbit, { stroke: "#26324f", weight: 1 })),
  v.circle(SUN.x, SUN.y, 20, { fill: "#fcd34d", effects: { glow: { blur: 18, color: "#f59e0b", strength: 2 } } }),
  model.planets.map((pl) => drawPlanet(v, { planet: pl, at: position(pl), selected: pl.name === selected })),
  v.column({ x: 12, y: 12, gap: 4 }, [ /* the readout */ ]),
];
```

```ts
case "mousedown": {
  const hit = model.planets.find((p) => msg.targets.includes(`planet-${p.name}`));
  if (hit !== undefined) {
    u.handled(`select ${hit.name}`);
    return { ...model, mode: { type: "selected", name: hit.name } };
  }
  …
}
```

Note the boundary: `reset` restores the *model* (planets, selection) but leaves
the *params* (`speed-scale`, `show-orbits`) at their current values — params are
the runtime's store, model is the sketch's.
