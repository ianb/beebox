[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Group effects, blend and erase
<!-- Produced from dapple/facts/effects.yaml at threshold topic; edit the base, not this file. -->

`effects`: `blur`, `glow`, `shadow`, `saturation`, `wash`, `hatching`, `paper`, `shader`; group `opacity`, `blend`; shape `erase`.

## Groups: opacity, blend, erase

```ts
d.group({ opacity: 0.6, blend: "multiply" }, [
  // drawn separately, then composited once
])
```

- **Opacity** applies once, to the finished group. Opaque shapes inside the
  group do not darken where they overlap.
- **Blend** is how the finished group combines with what is under it:
  `"normal"`, `"multiply"`, `"screen"`, `"overlay"`, `"darken"`, `"lighten"`,
  `"soft-light"`, `"hard-light"`, `"color-dodge"`, `"color-burn"`, `"add"`
  (light sums toward white: sparks, fire), `"difference"`, `"exclusion"`,
  and `"hue"`, `"saturation"`, `"color"`, `"luminosity"` (take that property
  from the group, the rest from what is under it: `"color"` tints a gray
  drawing). An unknown name is an error.
- A style's `blend` does the same for one shape.
- A style with `erase: true` removes pixels: the fill, stroke or mark cuts a
  hole. A plain group lets it erase earlier artwork. To confine it to the
  group's own pixels, use [an isolated group](draw-layout.md) with
  `isolate: true`.
- Groups nest.
- `clip([shapeA, shapeB, …], children)` clips to the union of several shapes,
  for example one light pass over a whole character made of parts. A group's
  `clip` option cuts after its effects (a soft shadow stops at the clip); a
  `d.clip` inside the group cuts before them.

## Effects

A group's `effects` work on the finished group as it is composited. A style's
`effects` do the same for one shape.

```ts
d.group({ effects: { shadow: { x: 4, y: 6, blur: 6, color: "rgba(0,0,0,0.4)" } } }, drawCard(d)),
d.group({ effects: { blur: 3 } }, drawDistantHills(d)),
d.group({ effects: { saturation: 0.3, brightness: 1.1 } }, drawMemory(d)),
d.group({ effects: { wash: { edges: 0.6, blotch: 0.3 }, paper: 0.4 } }, drawRoom(d)),
d.group({ effects: { hatching: { amount: 0.8 } } }, drawStatue(d)),
```

| Effect | Value |
| --- | --- |
| `blur` | Gaussian standard deviation (SVG `stdDeviation`) in pixels, or `[x, y]` for the two axes (`[8, 0]` streaks sideways) |
| `glow` | `{ blur, color, strength? }`: a halo in `color` around what the group drew; `strength` 1–6 (default 2, fractions too) builds it brighter |
| `shadow` | `{ x?, y?, blur?, color }`: a drop shadow, offset and softened |
| `hue` | rotate hues, degrees |
| `saturation`, `brightness`, `contrast` | factors: 1 unchanged, 0 gray / black / flat |
| `grayscale`, `sepia`, `invert` | amounts 0..1 |
| `wash` | `{ granulate?, edges?, blotch?, bleed? }`: watercolor. `granulate` (default 0.5) settles pigment into the paper; `edges` (0.5) darkens where a color meets paper or another color; `blotch` (0.4) pools pigment unevenly, with blooms above about 0.2; `bleed` lets edges wander by that many pixels |
| `hatching` | `{ amount, angle?, spacing?, color? }`: pencil lines that show tone. The lightest third of the group's own tone range stays bare, half tones get single lines, shadows crossed lines. `angle` in degrees (default 45°), `spacing` in pixels (default 6) |
| `paper` | paper tooth in what the group drew, 0..1 |
| `shader` | `{ code, inputs? }`: your own WGSL per pixel (see [effect-shader.md](effect-shader.md)) |

Color adjustments apply first, then `blur`, `wash`, `hatching`, `paper` and `shader`.
The glow and the shadow are drawn beneath the group, from what it drew
before these effects. For another order, nest groups: the inner group's
effects come first. The glow does not brighten the group itself (add
`blend: "screen"` or `"add"` for that). Hatching reads tone across its whole
group, so give it a group with light and dark parts.

## Effects and scale, and what they cost

Lengths (blur, glow, shadow offset, bleed, hatch spacing) are in the
coordinates where the group is: under `d.group({ scale: 0.5 }, children)` a blur is half as
wide, and a shadow's offset turns with a rotation. A group's image grows to
hold its blur, glow and shadow, and a symbol keeps what spills past its box
(one without a size takes all of it into its box).
Effects work under scales along the axes and under rotation with a uniform
scale; under `skew`, or a rotated non-uniform scale, an effect is an error.
A `blur: [x, y]` with two different standard deviations works only under scales along the
axes and quarter turns, and not inside a symbol's body (a use may turn
it): blur the placed symbol in a group instead.
For `blur`, `glow` and `shadow`, `blur` is the Gaussian standard deviation
in pixels, at most 100. A large blur (above 4
device pixels) is drawn at half resolution, and above 16 at a quarter, so a
wide soft shadow costs about what a small one does.

Each shape or group with effects is drawn separately, with two to six passes
over it, every tick it is drawn. Twenty glowing shapes need twenty separate images:
put shapes that share an effect in one group with the effect, draw a soft glow
as a radial gradient, or keep the drawing in a symbol (drawn once, then
reused). A run warns when a tick does too much of this (see
[perf.md](perf.md)).

Examples: [`looks`](../src/examples/looks/figure.ts) — wash and hatching on one still life; [`effects`](../src/examples/effects/figure.ts) — blur, glow, shadow, mask fade and color adjustment.
