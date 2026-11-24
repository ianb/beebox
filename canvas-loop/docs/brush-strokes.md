# Brushes for strokes
<!-- Produced from canvas-loop/facts/brush-strokes.yaml at threshold topic; edit the base, not this file. -->

`brush`: `ink`, `marker`, `pencil`, `chalk`, `airbrush`, `wash`, `bristle`, `oil`, `acrylic`, `gouache`, `smudge`, `wet`.

## Brushes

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

[draw-styles.md](draw-styles.md) lists every style key and how `draw` returns its
drawing.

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
| `oil` | bristle | thick opaque paint: soft raised rims, grooves, a gloss on the ridges; drags the colour under its start | 6–40 |
| `acrylic` | bristle | the same body with crisp rims, little gloss, and paint that runs dry sooner | 6–40 |
| `gouache` | bristle | flat, matte, opaque paint with almost no relief | 6–40 |
| `smudge` | smear | drags the paint already under it along the stroke; adds no colour | 10–40 |
| `wet` | smear | wet paint: lays down the stroke colour mixed with the paint it crosses | 10–40 |

The `wash` brush is one stroke of tone; `effects: { wash }` ([effects.md](effects.md)) turns a
whole group into watercolour.

To stop a marker multiplying, set the blend: `brush: { preset: "marker", blend: "normal" }`,
or `blend: "normal"` in the style.

Texture needs size and contrast. A brush in a colour close to the colour under
it, or a bristle or chalk mark shorter than a few widths, reads as flat tone
or as noise. Use `--zoom` ([perf.md](perf.md)) to see what a mark really looks like.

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
| `sizeByPressure` | stamp | how much low pressure shrinks each dab |
| `opacityByPressure` | stamp, ink | how much low pressure fades each dab, or an ink line |
| `scatter`, `sizeJitter` | stamp | random sideways offset and size variation |
| `bristles` | bristle | number of bristles |
| `load` | bristle | paint per bristle, as a fraction of the mark's length; lower is drier |
| `spread` | bristle | random variation between bristle lines; a paint body (`medium`) keeps its own |
| `medium` | bristle | `"oil"`, `"acrylic"` or `"gouache"`: one opaque paint body with that medium's relief, rims and sheen; absent, separate bristle lines |
| `pickup` | bristle | with a `medium`: how much of the colour under the stroke's start it drags along, 0..1 (`oil` 0.5, `acrylic` 0.1, `gouache` 0) |
| `hueJitter` | stamp, bristle | each dab or bristle shifts its hue by up to ± this many degrees, 0..180 |
| `lightJitter` | stamp, bristle | each dab or bristle shifts its lightness by up to ± this much, 0..1 |
| `tip`, `spacing`, `flow`, `sizeByPressure`, `opacityByPressure` | smear | as for stamp brushes |
| `strength` | smear | how far the picked-up paint is carried, 0..1; higher drags it further |
| `color` | smear | how much of the stroke colour goes into the brush at each dab, 0..1; 0 is a pure smudge |

Example: [`brushes`](../src/examples/brushes-tea.ts) — every preset under every pressure, chosen with params.

## Oil, acrylic and gouache

`oil`, `acrylic` and `gouache` are paint: each stroke is one opaque body
of paint with raised rims along its edges, grooves left by the bristles,
a loaded start and a ragged, cut end. A fixed light from the upper left
lights the rims, so each mark reads as raised paint at any size. Detail
scales with the mark: a 10 px dab shows a lit rim and a dark rim, a 40 px
stroke shows its grooves.

- `oil` invites wet blending and glazing: soft rims, a gloss on the
  ridges, and strokes that drag the colour under their start.
- `acrylic` invites layering and hard edges: crisp rims, little gloss,
  and paint that runs dry and breaks up sooner.
- `gouache` invites flat, opaque shapes: matte, almost no relief, no drag.

```ts
v.curve([[40, 80], [90, 70], [140, 84]], false, { stroke: "#e8a030", weight: 14, brush: "oil" })
```

An `oil` stroke drags the colour under its start along its bristle
lanes, in streaks that fade within one or two widths: leaves pull the sky
into their starts, dabs pick up their neighbours. The renderer chooses
that colour: the colour of the latest earlier brushed stroke whose centre
line passes within its half width of the start, in the same picture (or
at the top level). Lower it with `pickup`:
`brush: { preset: "oil", pickup: 0.2 }`; `pickup: 0` turns it off.

- Only brushed strokes are picked up. Paint an underpainting meant to be
  dragged with a brush; a flat fill or a background is not picked up.
- A stroke inside a clip, a mask, or a group with a `clip` or opacity 0
  is never picked up, and an eraser does not stop it.
- One drawing picks up one colour, at its first point, for all its
  contours.

- A paint brush needs a solid stroke colour, not a gradient.
- The light is fixed, from the upper left, and baked into the stroke's
  colour, so a kept picture that is turned turns its light with it. It
  is not a lit group's light, and `material.relief` is a different
  setting that works only inside a lit group.
- A mark shorter than one sample step (an eighth of its width, at most
  3 px) draws as a flat dot.
- Each stroke has its own relief: a stroke over another hides the rims
  under it.

How the marks are laid matters more than the brush. To paint a scene in
oil or acrylic:

1. Lay a dark, flat underpainting and leave 10–15% of it showing, in
   clusters, between the marks.
2. Mix sizes: a few big slabs first (about twice as long and wide), then
   many small dabs over them.
3. Add dark accent marks (4–8% of the marks) in the shadows and among the
   light ones.
4. Keep thin long strokes rare: for rays and edges only. Many of them read
   as scribbles.

Sky and foliage take loose, varied dabs with clustered gaps. Architecture
takes strokes that follow the surface:

- Walls: horizontal courses, staggered like brickwork. Roofs: strokes
  down the slope, alternate rows slightly darker. Boards and columns:
  vertical strokes.
- Size the mark from the face, about the face's smaller side ÷ 14, and
  overlap the dabs to near-full cover.
- Give each face its own light: lighter toward the upper left, shaded
  under the eaves.
- Clip the dabs to each face, so its edge stays crisp under the outline.
- Keep dark accents subtle, and paint every face, small ones too: one
  flat fill next to impasto stands out.

Marks shorter than about 1.5 of their width read as dots, not strokes.
Headless runs warn once when 30% or more of a frame's brushed marks (at
least 30 of them) are that short and they cover at least 2% of the
canvas: `dotting: 100% of 1800 brushed marks are shorter than 1.5× their
width and cover 77% of the canvas`.

## A fading trail

A fading trail is one ink stroke along a moving point's history, oldest
point first, with `opacityByPressure` and a pressure that rises to the head:

```ts
const [first, ...rest] = model.history; // oldest first
first !== undefined && rest.length > 0 &&
  v.path([["move", ...first], ...rest.map(([x, y]) => ["line", x, y] as const)], {
    stroke: "#ffb040", weight: 4,
    brush: { preset: "ink", thinning: 0, opacityByPressure: 1 },
    gesture: { pressure: [[0, 0], [1, 1]] },
  })
```

- The guard keeps an empty or one-point history from throwing.
  `v.curve(history, false, style)` with the same style draws a smoothed
  trail. `thinning` above 0 also thins the tail. Without `pressure`, an
  open mark tapers at both ends, so it also fades at both ends.
- It is one stroke: one draw in `--timing`'s count. Where the trail
  crosses itself, the brighter, newer part shows, with no darkening. Its
  ends and corners are round: `cap`, `join` and `miterLimit` on a fading
  ink stroke are errors.
- `opacity` fades the whole mark; `opacityByPressure` fades it where the
  pressure is low.
- Keep the history in the model and cap its length: sampling it is the
  sketch's job.
- A click hits a brushed stroke on a band of `weight / 2` along its whole
  length, faint tail included. Name a trail only when a click on its tail
  should count.

## Colour variation

Real paint is never one flat colour. `hueJitter` and `lightJitter` give each
dab (stamp brushes) or each bristle (bristle brushes) its own nearby shade,
fixed by the mark's seed. Small values read as paint: `lightJitter: 0.08`
on a bristle brush, `hueJitter: 10` on chalk. Large values read as confetti.
They need a solid stroke colour, not a gradient.

```ts
v.curve(STEM, false, { stroke: "#4f7a3a", weight: 24, brush: { preset: "bristle", hueJitter: 12, lightJitter: 0.1 } })
```

Example: [`paint-mixing`](../src/examples/paint-mixing-tea.ts) — jittered bristle hills and pencil grass.

## Smudge and wet paint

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

Example: [`paint-mixing`](../src/examples/paint-mixing-tea.ts) — a zigzag smudge softens a seam; a wet glaze mixes into the sky.
