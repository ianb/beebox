# Group effects, blend and erase
<!-- Produced from canvas-loop/facts/effects.yaml at threshold topic; edit the base, not this file. -->

`effects`: `blur`, `glow`, `shadow`, `saturation`, `wash`, `hatching`, `paper`, `shader`; group `opacity`, `blend`, `erase`.

## Groups: opacity, blend, erase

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
| `blur` | radius in pixels, or `[x, y]`: a radius along the group's x and one along its y (`[8, 0]` streaks sideways) |
| `glow` | `{ blur, color, strength? }`: a halo in `color` around what the group drew; `strength` 1–6 (default 2, fractions too) builds it brighter |
| `shadow` | `{ x?, y?, blur?, color }`: a drop shadow, offset and softened |
| `hue` | rotate hues, degrees |
| `saturation`, `brightness`, `contrast` | factors: 1 unchanged, 0 grey / black / flat |
| `grayscale`, `sepia`, `invert` | amounts 0..1 |
| `wash` | `{ granulate?, edges?, blotch?, bleed? }`: watercolour. `granulate` (default 0.5) settles pigment into the paper; `edges` (0.5) darkens where a colour meets paper or another colour; `blotch` (0.4) pools pigment unevenly, with blooms above about 0.2; `bleed` lets edges wander by that many pixels |
| `hatching` | `{ amount, angle?, spacing?, color? }`: pencil lines that show tone. The lightest third of the group's own tone range stays bare, half tones get single lines, shadows crossed lines. `angle` in radians (default π/4), `spacing` in pixels (default 6) |
| `paper` | paper tooth in what the group drew, 0..1 |
| `shader` | `{ code, inputs? }`: your own WGSL per pixel (see [effect-shader.md](effect-shader.md)) |

Colour adjustments apply first, then `blur`, `wash`, `hatching`, `paper` and `shader`.
The glow and the shadow are drawn beneath the group, from what it drew
before these effects. For another order, nest groups: the inner group's
effects come first. The glow does not brighten the group itself (add
`blend: "screen"` or `"add"` for that). Hatching reads tone across its whole
group, so give it a group with light and dark parts.

## Effects and scale, and what they cost

Lengths (blur, glow, shadow offset, bleed, hatch spacing) are in the
coordinates where the group is: under `at({ scale: 0.5 })` a blur is half as
wide, and a shadow's offset turns with a rotation. A group's layer grows to
hold its blur, glow and shadow, and a picture keeps what spills past its box
(one without a size takes all of it into its box).
Effects work under scales along the axes and under rotation with a uniform
scale; under `skew`, or a rotated non-uniform scale, an effect is an error.
A `blur: [x, y]` with two different radii works only under scales along the
axes and quarter turns, and not inside a picture's body (a placement may turn
it): blur the placed picture in a group instead.
A `blur`, glow or shadow blur is at most 100 pixels. A large blur (above 4
device pixels) is drawn at half resolution, and above 16 at a quarter, so a
wide soft shadow costs about what a small one does.

Each shape or group with effects is a layer of its own, with two to six passes
over it, every frame it is drawn. Twenty glowing shapes are twenty layers:
put shapes that share an effect in one group with the effect, draw a soft glow
as a radial gradient, or keep the drawing in a picture (drawn once, then
reused). A run warns when a frame does too much of this (see
[perf.md](perf.md)).

Examples: [`looks`](../src/examples/looks-tea.ts) — wash and hatching on one still life; [`effects`](../src/examples/effects-tea.ts) — blur, glow, shadow, mask fade and colour adjustment.
