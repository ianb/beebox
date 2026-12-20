[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Brushes for strokes
<!-- Produced from dapple/facts/brush-strokes.yaml at threshold topic; edit the base, not this file. -->

`brush`: `ink`, `marker`, `pencil`, `chalk`, `airbrush`, `wash`, `bristle`, `oil`, `acrylic`, `gouache`, `smudge`, `wet`.

## Brushes

dapple can draw with real-looking brushes, paint effects and light. A
brush is part of a shape's style, and it changes how **strokes** look. Fills
stay flat.

```ts
import type { RootDrawing, Style, DrawTools } from "@ianb/dapple";

const INK: Style = {
  stroke: "#1d2a44",
  strokeWidth: 4,                                   // stroke width in pixels, at full pressure
  brush: "ink",                                // strokes are ink marks
  gesture: { pressure: "taper", wobble: 1 },
};

export function draw(d: DrawTools): RootDrawing {
  return [
    d.background("#f6f2e7"),
    d.curve([[40, 80], [120, 40], [200, 90]], false, INK),        // a smooth curve through the points
    d.circle(260, 70, 20, INK),                                   // any stroked shape takes the brush
    d.line(40, 120, 300, 120, { stroke: "#1d2a44", strokeWidth: 4 }),  // no brush: a plain stroke
  ];
}
```

See [draw-styles.md](draw-styles.md) for paint styles,
[input-hits.md](input-hits.md) for `name` and `hitPad`, and
[draw-basics.md](draw-basics.md) for how `draw` returns its drawing.

A style's `brush` is a preset name or a preset with fields changed. The presets:

| Name | Kind | Looks like | Typical `strokeWidth` |
| --- | --- | --- | --- |
| `ink` | ink | smooth ink line; pressure thins it | 2–8 |
| `marker` | ink | alcohol marker with a chisel tip and a faint rim. Overlaps darken to a limit | 8–24 |
| `pencil` | stamp | graphite that darkens with pressure. Wide strokes shade like the side of the lead | 2–5 |
| `chalk` | stamp | chalk that leaves gaps in the paper's valleys. Press harder to fill more of them | 8–20 |
| `airbrush` | stamp | soft, even spray with no texture: glows and gradients | 20–80 |
| `wash` | stamp | smooth, translucent color with feathered edges for broad soft tone and shadows | 20–80 |
| `bristle` | bristle | a dry brush whose hairs wander and leave separate tracks as they run dry | 12–40 |
| `oil` | bristle | thick opaque paint: soft raised rims, grooves, a gloss on the ridges; drags the color under its start | 6–40 |
| `acrylic` | bristle | opaque paint with faint brush lines and a slight sheen. Runs dry sooner than oil | 6–40 |
| `gouache` | bristle | flat, matte, opaque paint that tapers smoothly as the brush lifts | 6–40 |
| `smudge` | smear | drags the paint already under it along the stroke; adds no color | 10–40 |
| `wet` | smear | wet paint: lays down the stroke color mixed with the paint it crosses | 10–40 |

![Every brush preset: a thin stroke and a wide tapered stroke crossing a dark bar and a light bar](brush-samples.jpg)

Open the picture before choosing a brush: the words in the table do not
separate `oil` from `acrylic` or `wash` from `airbrush` the way the marks do.
It shows each preset at the two widths beside its name, the wide
stroke with `pressure: "taper"`, over paper grain 0.2 and across two filled
bars. It is the render of the [`brush-samples`](../src/examples/brush-samples/figure.ts)
example, written by `pnpm run brush-samples:build`.

The `wash` brush is one stroke of tone; `effects: { wash }` ([effects.md](effects.md)) turns a
whole group into watercolor.

By default, `marker` multiplies over the drawing. The dye reaches its limit
in about three full passes of the same color, including crossings within
one stroke. To turn off this build-up, use
`brush: { preset: "marker", blend: "normal" }` or `blend: "normal"` in the style.

Texture needs size and contrast. A brush in a color close to the color under
it, or a bristle or chalk mark shorter than a few widths, reads as flat tone
or as noise. Use `--zoom` ([perf.md](perf.md)) to see what a mark really looks like.

To change fields, give the preset as data:
`brush: { preset: "ink", thinning: 0.3 }`. A field that does not apply to the
preset's kind is an error, which names the valid fields. A preset kept in a
variable needs the `BrushPreset` type:
`const SHADE: BrushPreset = { preset: "wash", opacity: 0.4 }`.

| Field | Kinds | Meaning |
| --- | --- | --- |
| `opacity` | all | opacity of the whole mark, 0..1. Marker dye builds up even at self-crossings. A smear brush applies opacity to each dab. |
| `grain` | all | strength of the paper texture, 0..1. Ignored by `marker`, `wash` and dry `bristle` |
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
| `pickup` | bristle | with a `medium`: how much of the color under the stroke's start it drags along, 0..1 (`oil` 0.5, `acrylic` 0, `gouache` 0) |
| `hueJitter` | stamp, bristle | each dab or bristle shifts its hue by up to ± this many degrees, 0..180 |
| `lightJitter` | stamp, bristle | each dab or bristle shifts its lightness by up to ± this much, 0..1 |
| `tip`, `spacing`, `flow`, `sizeByPressure`, `opacityByPressure` | smear | as for stamp brushes |
| `strength` | smear | how far the picked-up paint is carried, 0..1; higher drags it further |
| `color` | smear | how much of the stroke color goes into the brush at each dab, 0..1; 0 is a pure smudge |

Example: [`brushes`](../src/examples/brushes/figure.ts) — ten brush presets and five pressure profiles, chosen with params.

## Oil, acrylic and gouache

`oil`, `acrylic` and `gouache` lay opaque paint. As pressure eases to zero,
individual bristles taper away.

- `oil` has raised rims, grooves and glossy ridges. A light from the upper
  left brings out the detail. A 10 px dab shows a lit rim and a dark rim,
  a 40 px stroke shows its grooves. Oil drags the color under its start
  and leaves fine, dry streaks as the brush lifts.
- `acrylic` has a smoother surface, a narrow sheen along the edges and
  faint bristle lines. It runs dry sooner than oil.
- `gouache` gives flat, matte shapes. Like `acrylic`, it leaves the color
  underneath alone unless you set `pickup`.

```ts
d.curve([[40, 80], [90, 70], [140, 84]], false, { stroke: "#e8a030", strokeWidth: 14, brush: "oil" })
```

An `oil` stroke drags the color under its start along its bristle
lanes, in streaks that fade within one or two widths: leaves pull the sky
into their starts, dabs pick up their neighbors. The renderer chooses
that color: the color of the latest earlier brushed stroke whose center
line passes within its half width of the start, in the same symbol (or
at the top level). Lower it with `pickup`:
`brush: { preset: "oil", pickup: 0.2 }`; `pickup: 0` turns it off.

- Only brushed strokes are picked up. Paint an underpainting meant to be
  dragged with a brush; a flat fill or a background is not picked up.
- A stroke at `opacity: 0` or inside a clip, a mask, or a group with a `clip` or opacity 0
  is never picked up, and an eraser does not stop it.
- One drawing picks up one color, at its first point, for all its
  contours.

- A paint brush needs a solid stroke color, not a gradient.
- On `oil` and `acrylic` the light is fixed, from the upper left, and baked into the stroke's
  color, so a kept symbol that is turned turns its light with it. It
  is not a lit group's light, and `material.relief` is a different
  setting that works only inside a lit group.
- A mark shorter than one sample step (an eighth of its width, at most
  3 px) draws as a flat dot.
- Opaque paint covers the rims of strokes underneath.

How the marks are laid matters more than the brush. To paint a landscape in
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
Headless runs warn once when a tick has at least 30 brushed marks in
total, at least 30% are that short and those dots cover at least 2% of the
canvas: `dotting: 100% of 1800 brushed marks are shorter than 1.5× their
width and cover 77% of the canvas`.

## A fading trail

A fading trail is one ink stroke along a moving point's history, oldest
point first, with `opacityByPressure` and a pressure that rises to the head:

```ts
const [first, ...rest] = model.history; // oldest first
first !== undefined && rest.length > 0 &&
  d.path([["M", ...first], ...rest.map(([x, y]) => ["L", x, y] as const)], {
    stroke: "#ffb040", strokeWidth: 4,
    brush: { preset: "ink", thinning: 0, opacityByPressure: 1 },
    gesture: { pressure: [[0, 0], [1, 1]] },
  })
```

- The guard keeps an empty or one-point history from throwing.
  `d.curve(history, false, style)` with the same style draws a smoothed
  trail. `thinning` above 0 also thins the tail. Without `pressure`, an
  open mark tapers at both ends, so it also fades at both ends.
- It is one stroke: one draw in `--timing`'s count. Where the trail
  crosses itself, the brighter, newer part shows, with no darkening. Its
  ends and corners are round: `strokeLinecap`, `strokeLinejoin` and `strokeMiterlimit` on a fading
  ink stroke are errors.
- `opacity` fades the whole mark; `opacityByPressure` fades it where the
  pressure is low.
- Keep the history in the model and cap its length: sampling it is the
  figure's job.
- A click hits a brushed stroke on a band of `strokeWidth / 2` along its whole
  length, faint tail included. Name a trail only when a click on its tail
  should count.

## Color variation

Real paint is never one flat color. `hueJitter` and `lightJitter` give each
dab (stamp brushes) or each bristle (bristle brushes) its own nearby shade,
fixed by the mark's seed. Small values read as paint: `lightJitter: 0.08`
on a bristle brush, `hueJitter: 10` on chalk. Large values read as confetti.
They need a solid stroke color, not a gradient.

```ts
d.curve(STEM, false, { stroke: "#4f7a3a", strokeWidth: 24, brush: { preset: "bristle", hueJitter: 12, lightJitter: 0.1 } })
```

Example: [`paint-mixing`](../src/examples/paint-mixing/figure.ts) — jittered bristle hills and pencil grass.

## Smudge and wet paint

`smudge` and `wet` move paint that is already drawn, so put them **after**
what they should mix with.

- `smudge` ignores its stroke color (any color will do). Drag it from a
  color into its neighbor to soften an edge or blend two areas. Over empty
  or flat paper it changes nothing.
- `wet` lays down its stroke color and mixes it with what it crosses: yellow
  over blue turns green. Over plain paper it mixes with the paper color; raise
  `color` toward 1 for more of its own color.
- A smudge keeps dragging what it has already smeared, so one long zigzag
  stroke along an edge blends it better than many short ones. Wet paint mixes
  only with the paint that was there before the stroke.
- Inside an isolated `group`, they only move that group's paint. In a
  plain group they can also move earlier paint beneath it.
- They cannot erase, use a blend mode or take `effects`; `wet` needs a solid
  stroke color.

```ts
d.curve(ZIGZAG_ALONG_EDGE, false, { stroke: "#000", strokeWidth: 14, brush: "smudge" }), // blend two areas
d.curve(SKY_STREAK, false, { stroke: "#f1c40f", strokeWidth: 18, brush: "wet" }),       // a glaze that mixes in
```

Example: [`paint-mixing`](../src/examples/paint-mixing/figure.ts) — a zigzag smudge softens a seam; a wet glaze mixes into the sky.
