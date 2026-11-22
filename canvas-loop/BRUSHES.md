# Brushes, paper, effects, light

canvas-loop can draw with real-looking brushes, paint effects and light. A
brush is part of a shape's style, and it changes how **strokes** look. Fills
stay flat.

```ts
import type { RootDrawing, Style, View } from "@ianbicking/canvas-loop";

const INK: Style = {
  stroke: "#1d2a44",
  weight: 4,                                   // stroke width in pixels, at full pressure
  brush: "ink",                                // strokes are ink marks
  gesture: { pressure: "taper", wobble: 1 },
};

export function draw(v: View): RootDrawing {
  return [
    v.background("#f6f2e7"),
    v.curve([[40, 80], [120, 40], [200, 90]], false, INK),        // a smooth curve through the points
    v.circle(260, 70, 20, INK),                                   // any stroked shape takes the brush
    v.line(40, 120, 300, 120, { stroke: "#1d2a44", weight: 4 }),  // no brush: a plain stroke
  ];
}
```

[TEA.md](./TEA.md#styles) lists every style key and how `draw` returns its
drawing.

## Shapes

All stroked shapes take their style's brush: `line`, `curve`, `path`, `polygon`,
`rect`, `circle`, `ellipse`, `arc`, `triangle`. Each shape is one **mark**.

- `curve(points, closed, style)` draws a smooth curve through every point
  (Catmull-Rom). With `closed: true` it closes into a loop. A closed curve
  through 4 points is a rounded blob; for a sharp corner, use `path` or put
  two points close together.
- `curvePath(points, closed?)` returns the same curve as path commands, for
  `clip(...)` or `path(...)`.
- `path(commands, style)` takes `["move", x, y]`, `["line", x, y]`,
  `["quad", cx, cy, x, y]`, `["bezier", c1x, c1y, c2x, c2y, x, y]` and
  `["close"]`. Each `move` starts a separate piece. Each piece tapers on its own.

A shape whose style has no `stroke` gets no mark. A fill is always flat
colour. For textured shading, draw marks inside a `clip` (see "Faint marks").

### Shape helpers

These return data, so their results work with any style and with `clip`:

- `tube(points, { width, profile? })` returns the closed outline of a tube
  (an arm, a leg, a stem, a tail) around a smooth centreline through `points`,
  with round ends. `profile` is an envelope (as for pressure) that scales the
  width along the tube: `[[0, 1], [1, 0.6]]` narrows it toward the end.
  Draw it with `v.path(outline, style)`, clip with `v.clip(outline, …)`.
- `offset(points, distance)` grows (positive) or shrinks (negative) a closed
  outline given as points. Use it for rim light and form shadows: inside the
  shape's clip, fill the shape offset and shifted away from the light.

```ts
const crescent = v.offset(HEAD, 10).map(([x, y]): Vec2 => [x + 12, y + 10]);
v.clip(v.curvePath(HEAD, true), v.curve(crescent, true, { fill: SHADE }));  // shadow crescent, lower right
```

Points are ordinary data. Name the ones you reuse:

```ts
const P = { chin: [200, 260], earL: [120, 90], earR: [280, 90] } as const;
```

## Brushes

A style's `brush` is a preset name or a preset with fields changed. The presets:

| Name | Kind | Looks like | Typical `weight` |
| --- | --- | --- | --- |
| `ink` | ink | smooth ink line; pressure thins it | 2–8 |
| `marker` | ink | broad, flat, translucent; multiplies over what is under it | 8–24 |
| `pencil` | stamp | graphite: grainy, light; build tone with several strokes | 2–5 |
| `chalk` | stamp | coarse, broken by the paper grain | 8–20 |
| `airbrush` | stamp | soft, even spray with no texture: glows and gradients | 20–80 |
| `wash` | stamp | broad, soft-edged, translucent tone with a little paper texture: shadows | 20–80 |
| `bristle` | bristle | a loaded paint brush; separate bristle lines that dry out on long strokes | 12–40 |
| `smudge` | smear | drags the paint already under it along the stroke; adds no colour | 10–40 |
| `wet` | smear | wet paint: lays down the stroke colour mixed with the paint it crosses | 10–40 |

The `wash` brush is one stroke of tone; `effects: { wash }` (below) turns a
whole group into watercolour.

To stop a marker multiplying, set the blend: `brush: { preset: "marker", blend: "normal" }`,
or `blend: "normal"` in the style.

Texture needs size and contrast. A brush in a colour close to the colour under
it, or a bristle or chalk mark shorter than a few widths, reads as flat tone
or as noise. Use `--zoom` (below) to see what a mark really looks like.

To change fields, give the preset as data:
`brush: { preset: "ink", thinning: 0.3 }`. A field that does not apply to the
preset's kind is an error, which names the valid fields. A preset kept in a
variable needs the `BrushPreset` type:
`const SHADE: BrushPreset = { preset: "wash", opacity: 0.4 }`.

| Field | Kinds | Meaning |
| --- | --- | --- |
| `opacity` | all | opacity of the whole mark, 0..1. A mark does not darken where it crosses itself. A smear brush applies it to each dab instead. |
| `grain` | all | how much the paper texture shows through, 0..1 |
| `blend` | all | blend with the drawing underneath, e.g. `"multiply"` |
| `thinning` | ink | how much low pressure thins the line, 0..1 |
| `tip` | stamp | `"hard"` or `"soft"` |
| `spacing` | stamp | dab spacing, as a fraction of the width |
| `flow` | stamp, bristle | opacity of one dab or one bristle line |
| `sizeByPressure`, `opacityByPressure` | stamp | how much low pressure shrinks or fades each dab |
| `scatter`, `sizeJitter` | stamp | random sideways offset and size variation |
| `bristles` | bristle | number of bristles |
| `load` | bristle | paint per bristle, as a fraction of the mark's length; lower is drier |
| `spread` | bristle | random variation between bristles |
| `hueJitter` | stamp, bristle | each dab or bristle shifts its hue by up to ± this many degrees, 0..180 |
| `lightJitter` | stamp, bristle | each dab or bristle shifts its lightness by up to ± this much, 0..1 |
| `tip`, `spacing`, `flow`, `sizeByPressure`, `opacityByPressure` | smear | as for stamp brushes |
| `strength` | smear | how far the picked-up paint is carried, 0..1; higher drags it further |
| `color` | smear | how much of the stroke colour goes into the brush at each dab, 0..1; 0 is a pure smudge |

Example: [`brushes`](./src/examples/brushes-tea.ts) — every preset under every pressure, chosen with params.

### Colour variation

Real paint is never one flat colour. `hueJitter` and `lightJitter` give each
dab (stamp brushes) or each bristle (bristle brushes) its own nearby shade,
fixed by the mark's seed. Small values read as paint: `lightJitter: 0.08`
on a bristle brush, `hueJitter: 10` on chalk. Large values read as confetti.
They need a solid stroke colour, not a gradient.

```ts
v.curve(STEM, false, { stroke: "#4f7a3a", weight: 24, brush: { preset: "bristle", hueJitter: 12, lightJitter: 0.1 } })
```

Example: [`paint-mixing`](./src/examples/paint-mixing-tea.ts) — jittered bristle hills and pencil grass.

### Smudge and wet paint

`smudge` and `wet` move paint that is already drawn, so put them **after**
what they should mix with.

- `smudge` ignores its stroke colour (any colour will do). Drag it from a
  colour into its neighbour to soften an edge or blend two areas. Over empty
  or flat paper it changes nothing.
- `wet` lays down its stroke colour and mixes it with what it crosses: yellow
  over blue turns green. Over plain paper it mixes with the paper colour; raise
  `color` toward 1 for more of its own colour.
- A smudge keeps dragging what it has already smeared, so one long zigzag
  stroke along an edge blends it better than many short ones. Wet paint mixes
  only with the paint that was there before the stroke.
- Inside a `group`, they only move that group's paint.
- They cannot erase, use a blend mode or take `effects`; `wet` needs a solid
  stroke colour.

```ts
v.curve(ZIGZAG_ALONG_EDGE, false, { stroke: "#000", weight: 14, brush: "smudge" }), // blend two areas
v.curve(SKY_STREAK, false, { stroke: "#f1c40f", weight: 18, brush: "wet" }),       // a glaze that mixes in
```

Example: [`paint-mixing`](./src/examples/paint-mixing-tea.ts) — a zigzag smudge softens a seam; a wet glaze mixes into the sky.

## Gestures

A style's `gesture: { pressure, wobble, seed }` sets how the hand moves for
its brushed marks. Without a brush it does nothing.

- `pressure` is a value over the mark's length, from its start (0) to its
  end (1):
  - a number, e.g. `0.6`
  - a preset: `"even"`, `"taper"` (thin at both ends), `"taper-in"`,
    `"taper-out"`, `"swell"` (thick in the middle), `"press"` (heavy start,
    lighter end)
  - keyframes `[[0, 0.2], [0.3, 1], [1, 0.4]]`, sorted by position

  The default is `"taper"` for open shapes and `"even"` for closed ones.
- `wobble` moves the line sideways by up to that many pixels, smoothly, like a
  hand. The default is 0.
- `faint: true` says the mark is meant to be faint, so it gets no faint-mark
  warning (see "Faint marks").
- `seed` fixes a mark's random character (wobble, scatter, bristle drying).
  Without a seed, a mark's randomness comes from its own points only. Adding
  or removing **another** mark never changes this one, and changing its brush,
  pressure, width or colour keeps its wobble. Moving one of its points changes
  all of its randomness, unless you give it a `seed`.

`--seed` on the command line does not change brush marks.

Example: [`paint`](./src/examples/paint-tea.ts) — pointer strokes on the default taper, each with its own `seed`.

## Paper

Grainy brushes (pencil most of all) show the paper's tooth. The grain is fixed
to the coordinates where a mark is drawn, so a shape moved with `at` keeps its
texture. `v.paper({ scale, contrast, seed }, children)` sets the paper for
every brushed mark and paper effect in its children: `scale` is the size of
the tooth in pixels (default 3), `contrast` is 0..1 (default 0.7). Wrap the
whole drawing to change the paper everywhere; an inner `v.paper` wins inside
it. A picture uses its own `paper` option (default the default paper), not
the scope it is placed in; headless runs give a hint when the two differ for a brush or paper effect in
the picture.

`effects: { paper: amount }` on a group shows the paper's tooth in what the
group drew, only where it drew, so flat fills and gradients look printed on
paper. 0.3–0.6 is a typical range.

Example: [`paint-mixing`](./src/examples/paint-mixing-tea.ts) — one `v.paper` around the whole drawing.

## Groups, blend, erase

```ts
v.group({ opacity: 0.6, blend: "multiply" }, [
  // drawn on its own layer, then composited once
])
```

- **Opacity** applies once, to the finished group. Opaque shapes inside the
  group do not darken where they overlap.
- **Blend** is how the finished group combines with what is under it:
  `"normal"`, `"multiply"`, `"screen"`, `"overlay"`, `"darken"`, `"lighten"`,
  `"soft-light"`, `"hard-light"`, `"color-dodge"`, `"color-burn"`, `"add"`
  (light sums toward white: sparks, fire), `"difference"`, `"exclusion"`,
  and `"hue"`, `"saturation"`, `"color"`, `"luminosity"` (take that property
  from the group, the rest from what is under it: `"color"` tints a grey
  drawing). An unknown name is an error.
- A style's `blend` does the same for one shape.
- A style with `erase: true` removes pixels: the fill, stroke or mark cuts a
  hole. Inside a group it removes only the group's own pixels. Elsewhere,
  including inside `at`, it removes the canvas's pixels.
- Groups nest.
- `clip([shapeA, shapeB, …], children)` clips to the union of several shapes,
  for example one light pass over a whole figure made of parts. A group's
  `clip` option cuts after its effects (a soft shadow stops at the clip); a
  `clip` scope inside the group cuts before them.

## Effects

A group's `effects` work on the finished group as it is composited. A style's
`effects` do the same for one shape.

```ts
v.group({ effects: { shadow: { x: 4, y: 6, blur: 6, color: "rgba(0,0,0,0.4)" } } }, drawCard(v)),
v.group({ effects: { blur: 3 } }, drawDistantHills(v)),
v.group({ effects: { saturation: 0.3, brightness: 1.1 } }, drawMemory(v)),
v.group({ effects: { wash: { edges: 0.6, blotch: 0.3 }, paper: 0.4 } }, drawRoom(v)),
v.group({ effects: { hatching: { amount: 0.8 } } }, drawStatue(v)),
```

| Effect | Value |
| --- | --- |
| `blur` | radius in pixels |
| `glow` | `{ blur, color, strength? }`: a halo in `color` around what the group drew; `strength` 1–6 (default 2, fractions too) builds it brighter |
| `shadow` | `{ x?, y?, blur?, color }`: a drop shadow, offset and softened |
| `hue` | rotate hues, degrees |
| `saturation`, `brightness`, `contrast` | factors: 1 unchanged, 0 grey / black / flat |
| `grayscale`, `sepia`, `invert` | amounts 0..1 |
| `wash` | `{ granulate?, edges?, blotch?, bleed? }`: watercolour. `granulate` (default 0.5) settles pigment into the paper; `edges` (0.5) darkens where a colour meets paper or another colour; `blotch` (0.4) pools pigment unevenly, with blooms above about 0.2; `bleed` lets edges wander by that many pixels |
| `hatching` | `{ amount, angle?, spacing?, color? }`: pencil lines that show tone. The lightest third of the group's own tone range stays bare, half tones get single lines, shadows crossed lines. `angle` in radians (default π/4), `spacing` in pixels (default 6) |
| `paper` | paper tooth in what the group drew, 0..1 |
| `shader` | `{ code, inputs? }`: your own WGSL per pixel (see [Your own shader](#your-own-shader)) |

Colour adjustments apply first, then `blur`, `wash`, `hatching`, `paper` and `shader`.
The glow and the shadow are drawn beneath the group, from what it drew
before these effects. For another order, nest groups: the inner group's
effects come first. The glow does not brighten the group itself (add
`blend: "screen"` or `"add"` for that). Hatching reads tone across its whole
group, so give it a group with light and dark parts.

Lengths (blur, glow, shadow offset, bleed, hatch spacing) are in the
coordinates where the group is: under `at({ scale: 0.5 })` a blur is half as
wide, and a shadow's offset turns with a rotation. A group's layer grows to
hold its blur, glow and shadow, and a picture keeps what spills past its box
(one without a size takes all of it into its box).
Effects work under scales along the axes and under rotation with a uniform
scale; under `skew`, or a rotated non-uniform scale, an effect is an error.
A `blur`, glow or shadow blur is at most 100 pixels. A large blur (above 4
device pixels) is drawn at half resolution, and above 16 at a quarter, so a
wide soft shadow costs about what a small one does.

Each shape or group with effects is a layer of its own, with two to six passes
over it, every frame it is drawn. Twenty glowing shapes are twenty layers:
put shapes that share an effect in one group with the effect, draw a soft glow
as a radial gradient, or keep the drawing in a picture (drawn once, then
reused). A run warns when a frame does too much of this (see
[Cost warnings](#cost-warnings)).

Examples: [`looks`](./src/examples/looks-tea.ts) — wash and hatching on one still life; [`effects`](./src/examples/effects-tea.ts) — blur, glow, shadow, mask fade and colour adjustment.

### Your own shader

`effects.shader` recolours each pixel the group drew with a WGSL function you
write. `code` defines `fn shade(px: Pixel) -> vec3f` and may define helper
functions, structs and constants:

```ts
const DUSK = `
fn hash(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn shade(px: Pixel) -> vec3f {
  let grain = hash(floor(px.pos / 1.5));
  return mix(px.color.rgb, px.color.rgb * inputs.tint, inputs.dusk) - 0.05 * grain;
}`;
v.group({ effects: { shader: { code: DUSK, inputs: { dusk: model.dusk, tint: [0.55, 0.45, 0.8] } } } }, scene)
```

- `px.color` is the pixel's colour (straight, alpha above 0), `px.pos` its
  centre in the group's coordinates, `px.size` the group's units per device
  pixel. Return straight RGB; it is clamped to 0..1.
- `inputs` are named numbers, or 2–4 numbers for `vec2f`–`vec4f` (a colour
  as `[r, g, b]`), at most 16. Read them as `inputs.<name>`.
- Changing values go in `inputs`, never into `code`: each new text compiles
  a pipeline and stalls a frame, and a run warns when the text keeps
  changing. There is no clock: pass time in as an input. Inside a picture,
  an input that changes goes in `deps` too.
- Alpha is kept: the shader cannot paint where the group drew nothing.
- Loops stop after 256 iterations per pixel, all loops together; a run warns
  naming the group. Not allowed: `@` attributes, bindings, textures,
  `discard`, derivatives (`dpdx`, `fwidth`), and names starting with `cl_`.
- A compile error names the group and the line. In a browser that cannot
  compile it, the group draws without the shader and the console says why.
- The work counters count one pass; the shader's own cost shows in
  `--timing` (`effect` GPU time).

Example: [`shader`](./src/examples/shader-tea.ts) — paper and pigment over a washed dusk scene.

### Making something glow

Three tools, often used together:

- **A glow effect** (`effects: { glow }`) puts a coloured halo around a shape
  or group. It does not light anything else.
- **An emissive material** (`material: { emissive: 1 }`) keeps a shape's own
  colour inside a lit group, however dark the lighting.
- **A light** (`v.light`) lights the shapes around it in a lit group.

A glow is the shape's silhouette blurred, so its strength comes from the
shape's area: a blur many times wider than the shape spreads it too thin to
see. For a small flame, keep `blur` near the flame's size and raise
`strength`, or glow a larger soft shape around it:

```ts
v.circle(lx, ly, 14, { fill: "rgba(255,190,90,0.5)", effects: { glow: { blur: 16, color: "#ff9a2e", strength: 4 } } })
```

Halos add up. Over many small lights, the blurred silhouette tends toward the
share of the area the lights cover, so the halo becomes an even haze over
everything around them. 35 windows of 10×14 px, 26 px apart, each with
`blur: 10`, lay a quarter-strength orange haze over the whole facade, yet one
such window alone barely shows a halo. For each of many small lights to get
its own halo, keep `blur` near half the light's size and raise `strength`,
and put the lights in one group so one glow draws them all:

```ts
v.group({ effects: { glow: { blur: 4, color: "#ff9a30", strength: 3 } } }, litWindows.map((w) => v.rect(w.x, w.y, w.w, w.h, WINDOW)))
```

A lit lamp: the flame is an emissive shape with a glow, and a light sits at
the flame.

```ts
const FLAME: Style = { fill: "#ffd27a", material: { emissive: 1 }, effects: { glow: { blur: 14, color: "#ffb347", strength: 3 } } };

v.group({ lighting: { ambient: "#2e3448" } }, [
  drawRoom(v),
  v.circle(240, 110, 8, FLAME),
  v.light({ kind: "point", at: [240, 110], height: 120, energy: 1.5, color: "#ffd9a0" }),
])
```

A group's own glow is drawn beneath the group, so its wash does not paint over
it. A shape's glow inside a washed group is part of the group's drawing, so
the wash paints over it. To keep a flame's glow clean, draw the flame after
the washed group, outside it.

Examples: [`effects`](./src/examples/effects-tea.ts) — a lamp glow composited with `screen`; [`night-room`](./src/examples/night-room-tea.ts) — an emissive lamp shade with a light at it.

## Lighting

A group with `lighting` is lit by the lights inside it:

```ts
v.group({ lighting: { ambient: "#2e3448", shadows: "soft" } }, [
  v.rect(0, 0, 480, 300, { fill: "#d8cbb3" }),                                  // a floor
  v.rect(200, 180, 60, 40, { fill: "#8b5a2b", material: { castsShadow: 40, bevel: 4 } }),
  v.light({ kind: "point", at: [240, 110], height: 120, energy: 1.5 }),
])
```

- **`lighting`:** `ambient` (the light everywhere, default `"#4d4d4d"`),
  `shadows` (`"none"`, `"hard"`, `"soft"`, default soft), `exposure` (stops,
  default 0), `toneCurve` (0..1, default 0: lit colour clips at white; toward
  1, deeper shadows and highlights that roll off).
- **`v.light({ kind, at?, height?, color?, energy?, reach?, direction?, cone? })`:**
  `kind` is `"point"`, `"spot"` or `"directional"`. `at` is in the
  coordinates around the call. `height` above the page (default 80): higher
  gives a wider, softer pool and shorter shadows. `energy` default 1,
  `reach` (where it fades out) default 400. `direction` (spot, directional)
  is radians from +x, clockwise, as `arc` (default π/2, down); `cone` is a
  spot's half-angle (default π/6). A directional light's `height` is its
  slope: 100 is 45°.
- **Starting values:** ambient `"#2e3448"` and a point light at `height: 120`,
  `energy: 1.5` show a lamp's pool on the first render. `run --scene` prints
  each light's peak: `peak +0.83 below (240,110), over ambient 0.20 (a white
  floor there: 0.49 → 1.00)`. A peak several times the ambient reads as a
  pool; one near the ambient barely shows.
- **`material`** in a style: `bevel` (rounded edges, pixels), `relief` (0..1,
  how far the surface rises), `shine` (highlights, 0..1), `emissive` (0..1),
  `castsShadow` (`true` stands 32 pixels above the page, or a height up to
  1024: taller casts longer), `receivesShadow: false` (no shadow falls on it:
  a sky behind a figure in a side view). A shape with no material is flat
  matte. Outside a lit group, materials are ignored.
- A light lights only the nearest lit group around it, including inside
  pictures placed there: a picture holding a lamp brings its light. A light
  outside any lit group, or in mask art, does nothing and warns. A lit group
  with no light warns.
- `v.place(picture, x, y, { material })` gives that material to the
  picture's shapes that have none, so an unlit drawing can cast shadows.
- A lit group inside a lit group is lit only by its own lights; to the outer
  group its result counts as emissive.
- Lighting comes before the group's effects, so a wash paints over the lit
  result. To light several parts that each have their own wash with one
  light, put them in one lit group, give each part its wash as an inner group,
  and put the lights in the outer group.

Example: [`night-room`](./src/examples/night-room-tea.ts) — a lit room: lights, materials, caster heights, tone curve, a flickering lamp.

## Gradients

`ellipseGradient(x, y, rx, ry, stops)` is a radial gradient that fills an
ellipse with radii `rx` and `ry` (like `ellipse`), for flat pools of light and
oval glows. `radialGradient` is always circular.

## Colour tips

- A translucent colour mixes with what is under it: pink at 50% over green
  turns brownish grey. For a clean tint, paint an opaque core and soften its
  edge with `wash` or `airbrush`.
- `blend: "screen"` lightens toward white; it does not add colour. For
  coloured light, use `"normal"` at a lower opacity, or `"overlay"`.

## Faint marks

A mark whose strongest pixel lands below about 8% opacity (after its paint,
brush and paper grain) is too faint to see. Headless runs warn with the
mark's line: `faint mark (curve): its paint, brush and paper grain reach only
5% opacity, so it will barely show`. For a mark that is meant to be that
faint, give its style `gesture: { faint: true }`. The `opacity` of the groups
and placements around a mark is not counted, so fading a stain or a banner
out with `place(…, { opacity })` does not warn.

Shading inside a shape: fill the shape, clip to it and draw marks, then draw
its outline last. The clip includes the inside half of the outline, so marks
drawn after the outline cover part of it.

```ts
const HATCH: Style = { stroke: "#3f7f3a", weight: 2.5, brush: "pencil" };
const OUTLINE: Style = { stroke: "#1f2a1f", weight: 3, brush: "ink" };
const ROWS = Array.from({ length: 20 }, (_, i) => i);

return [
  v.curve(BODY, true, { fill: "#7ccf6a" }),                                   // 1. flat base colour
  v.clip(v.curvePath(BODY, true),                                             // 2. marks, kept inside the shape
    ROWS.map((i) => v.line(100 + i * 8, 300, 140 + i * 8, 200, HATCH))),
  v.curve(BODY, true, OUTLINE),                                               // 3. the outline, last
];
```

## Transforms

Brushes follow `v.at({ translate, rotate, scale }, children)` as strokes do:
`scale: 2` doubles a mark's position and width. Under a non-uniform scale the
brush stays round.

## Animation and pictures

Brushed marks, effects and lighting cost the most per frame. Keep what does
not change in a [picture](./TEA.md#pictures) and draw only the moving parts
each frame:

- A still background goes in one picture with no `deps`. A static part that
  changes with a param puts the param in `deps`:
  `v.picture({ key: "sky", deps: [p.dusk] }, () => drawSky(v, p.dusk))`.
- A thing that moves but keeps its look (a character, a boat, a cloud) is a
  picture placed at a new position each frame. Draw each pose as its own
  version (`deps: [pose]`) and switch between them. A pose not shown for a
  while stays kept, so a walk cycle draws each pose once:
  `v.picture({ key: "walker", deps: [kind, pose] }, () => paintWalker(v, kind, pose))`.
  Do not pack poses into one sheet picture and clip to one.
- The renderer keeps a placed picture's pixels while its version and scale
  stay the same; a move reuses them, since placements snap to whole device
  pixels. A picture placed outside other pictures that turns, or scales
  within one step of about 19% (steps of 2^¼), is drawn once per step and
  then only turned and resampled: a dragged card, a spinning logo or a
  breathing figure costs one draw per step it passes. Turned or between
  steps, it looks slightly softer (resampled once, by under a device pixel);
  unturned at a step's scale (scale 1 included) it is exact. Effects inside
  it (wash, hatching, smudges) work on the whole picture before it turns. A
  picture whose turned layer would pass 4096 device pixels a side or 8 M in
  all, a squash past 2:1, or a frame whose turned layers pass its budget (the
  lesser of 128 MB and 16 canvas backing stores, working storage counted), is drawn
  again at each new turn and scale instead, and the cost warning names it.
  A scale that keeps crossing steps draws each time, and headless runs give
  a hint: hold the scale, or draw that part as a group.
- A new version costs what the first draw did: its body runs, and its marks
  are drawn again at every scale it is placed at. A tree of a few hundred
  brushed marks takes about 5–20 ms to record and as much again to draw. A
  picture that grows, wilts or changes shape through `deps` pays this at
  every step, and a frame that meets several new versions drops. Grow in a
  few steps (8 levels, not 100), let things share levels, and fade from one
  kept level to the next with `place(…, { opacity })`.
- Each drawing call is a draw of its own, even a three-pixel leaf. A crown
  of a thousand leaves in a few colours is cheaper as one `v.path` per
  colour, each leaf a closed subpath (`move`, `line`s, `close`): in a
  55-tree scene that took a frame's draws from 103,000 to 6,000 and its new
  leaf versions from about 100 ms to 8 ms each to record.
- To see which pictures cost: `--timing` lists, per captured frame, the new
  versions by key with their milliseconds; in a browser,
  `figure.surface.pictureCosts()` (the figure from `mountSketch`'s `inspect`
  option) gives the same since its last call.

```ts
const boat = v.picture({ key: "boat" }, () => paintBoat(v));             // drawn around its waterline's middle
return v.place(boat, x, y + Math.round(Math.sin(model.frame / 30) * 3));  // bob
```

- A mark's randomness comes from its points, so a mark whose points move
  re-rolls its wobble every frame: the line "boils", as in hand-drawn
  animation. To keep it still, give its style `gesture: { seed }`.

Examples: [`paint`](./src/examples/paint-tea.ts) — a chain of pictures, one stroke each; [`lamps`](./src/examples/lamps-tea.ts) — tweens of the frames since a click.

### Recipes

- **Distance.** Place far copies of a picture with a `tint` toward the sky's
  haze, stronger with distance:
  ``v.place(tree, x, y, { tint: `oklch(0.86 0.03 230 / ${0.5 * depth})` })``.
  One picture serves every depth.

- **Light under a night shade.** Darken the page with a multiply rect, then
  draw lit windows and lamps after it with `blend: "screen"` in their style,
  or as a picture placed with `{ blend: "screen" }`. For real light and
  shadows, use a [lit group](#lighting).
- **Someone behind a window frame.** Draw the person, then the window's frame
  and glazing bars on top; or clip the person to the window opening
  (`v.clip(openingRect, drawPerson(v))`).
- **Randomness on the draw side.** `draw` gets no `random`. `v.noise(x, y?,
  z?)` gives smooth seeded noise for flicker. Scatter that never changes
  (stars, grass) can be computed once into module `const` arrays from a small
  seeded generator; a mark's own jitter comes from its `seed`.

## Seeing what you made

- `run --zoom x,y,w,h[@scale]` (repeatable) writes an enlarged crop of that
  region beside each captured frame (`frame-0000-zoom1.png`, nearest-pixel,
  scale 3 by default). At 1× a frame hides grain, bristle streaks and edges.
  `cli zoom out/frame-0000.png x,y,w,h` crops a frame you already have.
- `run --ratio 2` renders at twice the pixel density, as a phone screen does.
- `run --scene` writes each captured frame's drawing into the transcript as an
  indented outline, with picture versions and each light's peak;
  `--scene first` writes only the first frame's. Use it to check what `draw`
  returned: what is inside which group, and in what order.
- `run --outline` draws over every captured frame the box of each placed
  picture (magenta, labelled with its key), each clip region (cyan), and each
  `v.debugBox(label, x, y, w, h)` the drawing returns (yellow; e.g. its hit
  areas). Without the flag, `debugBox` draws nothing.
- `run --timing` renders every frame (not only the captured ones) and adds,
  per captured frame, lines for its render passes, brushed strokes, work
  counters, and CPU and GPU time; at the end, the average, 95th percentile and
  worst `draw` and `update` times, the GPU and CPU percentiles over every
  frame with the worst frame named, the first frame apart (it fills the
  caches), how many frames had GPU timestamps, and the drawings that did the
  most work. Times vary run to run; time with `--ratio 2`, the screen most
  people see.

### Cost warnings

Every run judges each frame it renders by the renderer's work counters:
texel reads and passes by effects, brushed strokes prepared afresh, brush dab
pixels, picture tile pixels redrawn, clip edge tests (a clip that is not one
simple shape tests every edge of its outline at every pixel of its box),
texel reads by lighting, and pixels composited from layers (groups and
picture placements laid over one another). A bristle stroke's dab pixels count
about half a dab per bristle, since each bristle lays its own strip. A run that draws more than 400
different picture keys warns once: a key made new each frame defeats the
kept raster. A frame over budget writes a warning
to the transcript and to the terminal, once per counter and top drawing:

```
slow frame 0: 120 effect passes, over the budget of 100 effect passes for ratio 2. Most from circle "spark-0" (5 effect passes), …
```

In a browser only development figures warn (the playground, live pages, a
figure mounted with `costWarnings: true`); a published figure says nothing.
It names up to three drawings (by `name`, else by call and position) and the
change that fixes them, at most twice per counter in a run. Without `--timing`
only captured frames are judged; with it, every frame. Ratio 1 and ratio 2
have budgets of their own; other ratios use ratio 2's. A lit group is judged
by its own counter (its layer's pixels times its lights, and its bevels'
blurs). A frame that refills emptied caches (the first, a figure waking, or a
captured frame after frames a run did not render)
is not judged on brush preparations or picture tiles, and a picture's first
paint is not judged on the frame it is first drawn; a picture drawn again (a
new version, a new scale step) is, and so is one replayed in a lit group. A turned picture refused its one layer (too large, or past
the frame's budget for turned layers) is named once, with its size. New
picture tiles a frame draws are capped too (the lesser of 256 MB and 64
backing stores, at least 64 MB): one past it waits for a later frame, named
once. `examples:check` fails
on these warnings like any other.

Two more warnings compare each drawing with earlier ones, on every frame of a
run and in the same development figures. A redraw counts only when the model
or params are new objects. One says when `draw` returned the same drawing for
10 redraws in a row in `cli run`, 60 on a development page (numbers within a
billionth, so an ease that never quite arrives counts): return the same model
from `tick` instead. The other says when parts of 100 or more nodes, glyphs and
outline points stayed exactly the same for 30 redraws while the rest changed
(400 for 60 on a development page), and names the largest: keep them
in a picture. A placed picture weighs nothing. Each is said once a run.

An effect whose blur passes 256 device pixels, or a shadow whose offset and
blur together pass 1,024, is drawn cut to that and warns once (a scale-up can
widen a legal blur that far).

The counts are the same run to run only for the same lowered input: the same
ratio, canvas, frame sequence and cache history, and the same fonts, since
text drawn in a fallback font takes that font's widths. The budgets were set
with the repository's pinned fonts.
- `cli diff before.png after.png` shows what changed between two frames.

## Determinism

The renderer is WebGPU: in a browser, and headless through Dawn. A render is
byte-identical every time within one runtime on one machine. A browser and a
headless run, or two machines, can differ slightly in antialiasing and in
the strength of marks built from many faint dabs; the look is the same.
