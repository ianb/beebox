[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# Styles, colors and gradients
<!-- Produced from dapple/facts/draw-styles.yaml at threshold topic; edit the base, not this file. -->

This file covers `Style` keys `opacity`, `fill`, `fillRule`, `stroke`, `strokeWidth`, `strokeDasharray`, `blend`, `brush`, `effects`, `material`; CSS colors with `oklch()` and `color-mix()`.

## Style

A shape call takes a `Style` as its last argument. A style is a plain object.
Keep the ones you reuse in `const`s and spread to vary them:

```ts
const CARD: Style = { fill: "#f8fafc", stroke: "#334155", strokeWidth: 2 };
const INK: Style = { stroke: "#1d2a44", strokeWidth: 3, brush: "ink" };
const LABEL: TextOptions = { fontSize: 14, fill: "#334155", align: "center", valign: "middle" };

export function draw(d: DrawTools, model: DeepReadonly<Model>): RootDrawing {
  return [
    d.roundRect(20, 20, 160, 80, 8, model.hot ? { ...CARD, fill: "#fde68a" } : CARD),
    d.line(30, 80, 170, 80, INK),
    d.text("Sun", { x: 100, y: 50 }, LABEL),
  ];
}
```

| Key | Meaning | When left out |
| --- | --- | --- |
| `opacity` | opacity of the whole shape, 0..1 | 1 |
| `fill` | a CSS color string, a gradient handle or `"none"` | no fill |
| `fillRule` | interior for fills and hits on paths, polygons and polylines, `"nonzero"` or `"evenodd"` | `"nonzero"` |
| `stroke` | a CSS color string, a gradient handle or `"none"` | no stroke |
| `strokeWidth` | stroke width in logical pixels | 1 |
| `brush` | strokes become brushed marks: a preset name (`"ink"`), a preset with fields changed (`{ preset: "pencil", opacity: 0.6 }`), or a `Brush` | plain strokes |
| `gesture` | how the hand moves for brushed marks: `{ pressure, wobble, seed, faint }` | `{}` |
| `blend` | how the pixels combine with what is under them (`"multiply"`, `"screen"`, …) | `"normal"` |
| `erase` | `true` removes pixels instead of adding them | `false` |
| `strokeDasharray` | lengths on, off, on, … for a plain stroke (`[6, 4]`). All zeros draw solid. A brushed stroke cannot be dashed | solid |
| `strokeDashoffset` | distance into the dash pattern at the start of each subpath, as SVG `stroke-dashoffset`. Increasing it moves the dashes backward along the path. Needs `strokeDasharray` | 0 |
| `strokeLinecap`, `strokeLinejoin` | line ends and corners of a plain stroke, as SVG `stroke-linecap` and `stroke-linejoin`. A brush shapes its own ends and corners: these and `strokeMiterlimit` do nothing on a brushed stroke, and headless runs warn | `"butt"`, `"miter"` |
| `strokeMiterlimit` | how long a miter corner may grow, in stroke widths, before it is cut to a bevel, as SVG `stroke-miterlimit` | 4 |
| `effects` | effects on this shape alone (see [effects.md](effects.md); your own WGSL per pixel: [Your own shader](effect-shader.md)) | none |
| `material` | how the shape takes light inside a lit group (see [light.md](light.md)) | flat matte |

Set alpha in each CSS color or gradient stop for separate fill and stroke
opacity (SVG `fill-opacity` and `stroke-opacity`). A brush's `opacity`
also scales its stroke. Style `opacity` then fades the finished shape once,
after effects and before `blend` or `erase`. An enclosing group's `opacity`
applies last. For example, an opaque fill and stroke at `opacity: 0.5`
inside a group at `opacity: 0.5` reach 25% even where they overlap.

Below 1, a fill plus a positive-width stroke share an isolated layer.
The brush uses its own blend over the fill and the style blends the result.
One paint needs no extra layer for opacity. A lone `smudge` or `wet` stroke
fades its finished change to the target, while brush opacity acts per dab.

A brush preset kept in a variable needs its type, or TypeScript widens
`preset` to `string`: `const SHADE: BrushPreset = { preset: "bristle", load: 0.4 }`.
[brush-strokes.md](brush-strokes.md) lists the presets, their fields and gestures.

Omitting a shape’s `fill` or `stroke`, or setting it to `"none"`, leaves
that part unpainted and unhittable. Use `fill: "transparent"` to keep
the interior hittable without adding color.

The style is checked at each call. An unknown key, a negative `strokeWidth`, an
unknown brush name or a color that does not parse throws an error that names
the call and the key. After the run, a drawing that was off the canvas on
every tick, or text with no box (`w`) that crossed the canvas edge on every
tick, can produce a warning. Off-canvas checks group drawings by source
line. One visible drawing can prevent a warning for others on that line.

## Colors

Colors are CSS strings: hex (`"#38bdf8"`), names (`"tomato"`), `rgb()`,
`rgba()`, `hsl()`, and the perceptual `oklch()`, `oklab()` and
`color-mix()`. A missing CSS color component (`none`) reads as 0. The
standalone paint `"none"` disables painting. Build a palette in OKLCH: lightness 0..1, chroma 0..about
0.37, hue in degrees, so equal steps look equal and a hue keeps its
lightness. Mix two colors with `color-mix(in oklab, a, b 30%)` (also `in
oklch`, the short way round the hue circle, and `in srgb`); the colors
are mixed as given, then fitted. Every color draws in sRGB: one outside it
keeps its lightness and hue and loses chroma until it fits.

```ts
const LEAF = (light: number, hue: number): string => `oklch(${light} 0.14 ${hue})`;
const mist = (c: string, t: number): string => `color-mix(in oklab, ${c}, oklch(0.9 0.03 230) ${Math.round(t * 100)}%)`;
```

- A translucent color mixes with what is under it: pink at 50% over green
  turns brownish gray. For a clean tint, paint an opaque core and soften its
  edge with `wash` or `airbrush`.
- `blend: "screen"` lightens toward white; it does not add color. For
  colored light, use `"normal"` at a lower opacity, or `"overlay"`.

## Gradients and transforms

`radialGradient(x, y, r, stops)` fills a circle. For an oval glow or a flat
pool of light, use `radialGradient(x, y, rx, ry, stops)` with horizontal
and vertical radii, as in `ellipse`. A zero radius on either
axis or coincident linear endpoints give the last stop's color. No stops
give no paint. Offsets clamp to 0..1 and cannot decrease. At a shared
offset the last stop wins.

Brushes follow `d.group({ translate, rotate, scale }, children)` as strokes do:
`scale: 2` doubles a mark's position and width. A non-uniform scale
keeps round tips round. The marker chisel stays at a fixed angle on the canvas.
