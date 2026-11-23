# Styles, colours and gradients
<!-- Produced from canvas-loop/facts/draw-styles.yaml at threshold topic; edit the base, not this file. -->

This file covers `Style` keys `fill`, `stroke`, `weight`, `dash`, `blend`, `brush`, `effects`, `material`; CSS colours with `oklch()` and `color-mix()`.

## Style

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
| `dashOffset` | where the dash pattern starts along each subpath, as Canvas2D `lineDashOffset`: a positive offset moves it back along the path, so a growing offset marches the dashes forward. Needs `dash` | 0 |
| `cap`, `join` | line ends and corners of a plain stroke, as Canvas2D `lineCap` and `lineJoin` | `"butt"`, `"miter"` |
| `miterLimit` | how long a miter corner may grow, in stroke widths, before it is cut to a bevel, as Canvas2D `miterLimit`; lower it to keep sharp corners from spiking | 10 |
| `effects` | effects on this shape alone (see [effects.md](effects.md); your own WGSL per pixel: [Your own shader](effect-shader.md)) | none |
| `material` | how the shape takes light inside a lit group (see [light.md](light.md)) | flat matte |

A brush preset kept in a variable needs its type, or TypeScript widens
`preset` to `string`: `const SHADE: BrushPreset = { preset: "bristle", load: 0.4 }`.
[brush-strokes.md](brush-strokes.md) lists the presets, their fields and gestures.

The style is checked at each call. An unknown key, a negative `weight`, an
unknown brush name or a color that does not parse throws an error that names
the call and the key. After the run, a drawing that was off the canvas on
every frame, or text with no box (`w`) that crossed the canvas edge on every
frame, gets a warning naming its line.

## Colours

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

- A translucent colour mixes with what is under it: pink at 50% over green
  turns brownish grey. For a clean tint, paint an opaque core and soften its
  edge with `wash` or `airbrush`.
- `blend: "screen"` lightens toward white; it does not add colour. For
  coloured light, use `"normal"` at a lower opacity, or `"overlay"`.

## Gradients and transforms

`ellipseGradient(x, y, rx, ry, stops)` is a radial gradient that fills an
ellipse with radii `rx` and `ry` (like `ellipse`), for flat pools of light and
oval glows. `radialGradient` is always circular.

Brushes follow `v.at({ translate, rotate, scale }, children)` as strokes do:
`scale: 2` doubles a mark's position and width. Under a non-uniform scale the
brush stays round.
