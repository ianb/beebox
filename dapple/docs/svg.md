[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# SVG export and renderer coverage
<!-- Produced from dapple/facts/svg.yaml at threshold topic; edit the base, not this file. -->

`dapple svg`, `--moment`, `run --svg`, `renderers.checked`, `renderers.accepted`

## Export

Run `dapple svg src/examples/lamps --moment warming --out lamps.svg`.
Omit `--moment` to draw the initial state before any input or tick.
The default file is `<figure-name>.svg` in the current directory.
The exporter uses CPU text metrics and needs no GPU. Like headless PNGs,
exports show stand-ins for controls and HTML. For paired GPU and SVG
snapshots use `dapple run --svg`. Compare with [raster and diff](../USING.md#svg-and-raster-comparison).

The file has `role="img"`. Manifest title and description become `<title>`
and `<desc>`. Names give drawings an `aria-label` and title. Text stays
as `<text>`. Install the same fonts in the viewer to keep glyphs aligned.

## Renderer coverage

An untimed figure tries SVG first unless the host or manifest selects a renderer.
An unsupported feature in the first drawing sends automatic selection to the GPU.
A forced SVG still draws the supported parts. A difference alone allows SVG.
Run `dapple manifest <figure-dir> --check` to replay each named moment on each
checked renderer. This checks for omissions at the resulting position. Compare
the rendered images separately to judge visual differences.
To accept a known omission, list its exact kind in `renderers.accepted`.
The recognized kinds are `bristle`, `smudge`, `wet`, `shader`, `lighting`.

The table covers drawing features. Layout and hit testing are shared before
rendering. Both renderers apply group opacity and blend once after filtering
and clipping. Erasing cuts earlier pixels in the nearest isolated target.
Plain groups pass the cut through to their backdrop. Every blend has a CSS
equivalent. The last column gives its `mix-blend-mode` spelling.

| Feature | GPU | SVG | Details |
| --- | --- | --- | --- |
| `background` | draws | draws |  |
| `shape` | draws | differs | Vector edges, joins and subpixel strokes use the viewer’s antialiasing. |
| `at` | draws | draws |  |
| `group` | draws | draws |  |
| `clip` | draws | differs | Antialiased clip edges can show seams. |
| `mask` | draws | draws |  |
| `erase` | draws | draws |  |
| `opacity` | draws | draws |  |
| `isolate` | draws | draws |  |
| `use` | draws | differs | Nested placements keep vector coordinates. Only outer placements snap to device pixels. |
| `symbol` | draws | draws |  |
| `pixels` | draws | differs | Embedded PNGs use viewer sampling. |
| `image` | draws | differs | Decoded pixels use viewer sampling. |
| `tint` | draws | draws |  |
| `multiply` | draws | draws |  |
| `text` | draws | differs | Real text at measured positions. Fonts, ligatures, halos and rasterization can differ. |
| `debug` | draws | draws | Only in the headless outline overlay. |
| `light` | draws | unsupported | Lit groups draw unlit. SVG derives normals from alpha and lacks dapple’s material buffers, emission, cast shadows and tone curve. |
| `lighting` | draws | unsupported | Lit groups draw unlit. SVG derives normals from alpha and lacks dapple’s material buffers, emission, cast shadows and tone curve. |
| `material` | draws | unsupported | Lit groups draw unlit. SVG derives normals from alpha and lacks dapple’s material buffers, emission, cast shadows and tone curve. |
| `point` | draws | unsupported | Lit groups draw unlit. SVG derives normals from alpha and lacks dapple’s material buffers, emission, cast shadows and tone curve. |
| `spot` | draws | unsupported | Lit groups draw unlit. SVG derives normals from alpha and lacks dapple’s material buffers, emission, cast shadows and tone curve. |
| `directional` | draws | unsupported | Lit groups draw unlit. SVG derives normals from alpha and lacks dapple’s material buffers, emission, cast shadows and tone curve. |
| `fill` | draws | draws |  |
| `fillRule` | draws | draws |  |
| `stroke` | draws | differs | Vector edges, joins and subpixel strokes use the viewer’s antialiasing. |
| `strokeWidth` | draws | differs | Vector edges, joins and subpixel strokes use the viewer’s antialiasing. |
| `strokeLinecap` | draws | differs | Vector edges, joins and subpixel strokes use the viewer’s antialiasing. |
| `strokeLinejoin` | draws | differs | Vector edges, joins and subpixel strokes use the viewer’s antialiasing. |
| `strokeMiterlimit` | draws | differs | Vector edges, joins and subpixel strokes use the viewer’s antialiasing. |
| `strokeDasharray` | draws | differs | Vector edges, joins and subpixel strokes use the viewer’s antialiasing. |
| `strokeDashoffset` | draws | differs | Vector edges, joins and subpixel strokes use the viewer’s antialiasing. |
| `translate` | draws | draws |  |
| `pivot` | draws | draws |  |
| `rotate` | draws | draws |  |
| `scale` | draws | draws |  |
| `skew` | draws | draws |  |
| `matrix` | draws | draws |  |
| `clipRule` | draws | draws |  |
| `align` | draws | draws |  |
| `valign` | draws | draws |  |
| `wrap` | draws | draws |  |
| `fit` | draws | draws |  |
| `lineHeight` | draws | draws |  |
| `keepInside` | draws | draws |  |
| `fontSize` | draws | draws |  |
| `fontFamily` | draws | draws |  |
| `fontStyle` | draws | draws |  |
| `fontWeight` | draws | draws |  |
| `halo` | draws | differs | Vector edges, joins and subpixel strokes use the viewer’s antialiasing. |
| `name` | draws | draws | Named drawings have accessible labels and titles. |
| `gesture` | draws | differs | Pressure and wobble use the same envelopes and seeds. Sampling precision differs. |
| `rect` | draws | differs | Vector edges, joins and subpixel strokes use the viewer’s antialiasing. |
| `ellipse` | draws | differs | Vector edges, joins and subpixel strokes use the viewer’s antialiasing. |
| `arc` | draws | differs | Vector edges, joins and subpixel strokes use the viewer’s antialiasing. |
| `poly` | draws | differs | Vector edges, joins and subpixel strokes use the viewer’s antialiasing. |
| `path` | draws | differs | Vector edges, joins and subpixel strokes use the viewer’s antialiasing. |
| `linear-gradient` | draws | differs | The viewer interpolates stops and samples hard edges. |
| `radial-gradient` | draws | differs | Ellipses use a gradient transform. Sampling can differ. |
| `effects.hue` | draws | differs | One sRGB adjustment per step. Intermediate rounding can differ. |
| `effects.saturation` | draws | differs | One sRGB adjustment per step. Intermediate rounding can differ. |
| `effects.brightness` | draws | differs | One sRGB adjustment per step. Intermediate rounding can differ. |
| `effects.contrast` | draws | differs | One sRGB adjustment per step. Intermediate rounding can differ. |
| `effects.grayscale` | draws | differs | One sRGB adjustment per step. Intermediate rounding can differ. |
| `effects.sepia` | draws | differs | One sRGB adjustment per step. Intermediate rounding can differ. |
| `effects.invert` | draws | differs | One sRGB adjustment per step. Intermediate rounding can differ. |
| `effects.blur` | draws | differs | Gaussian blur. Kernels and large-radius downsampling differ. |
| `effects.wash` | draws | differs | Seeded displacement, grain, pooling and drying edges. Different noise and color boundaries, no backrun blooms. |
| `effects.hatching` | draws | differs | Tiled lines follow absolute luminance. Spacing and angle round to whole cycles per tile. No group histogram, hand breaks or turns along contours. |
| `effects.paper` | draws | differs | Same repeated paper texture. Transforms can resample the tile. |
| `effects.shader` | draws | unsupported | SVG cannot run WGSL. The layer draws without the custom shader. |
| `effects.glow` | draws | differs | Blurred original alpha with the same strength curve. Blur and rounding differ. |
| `effects.shadow` | draws | differs | Blurred original alpha. The GPU rounds offsets to device pixels. |
| `brush.ink` | draws | differs | Presets include ink, marker. Round outlines with sampled pressure and fades. Marker gets one translucent coat per stroke, with round ends and no rim or limit on darkening between strokes. |
| `brush.stamp` | draws | differs | Presets include pencil, chalk, airbrush, wash. Round dabs with pressure and flow. Pencil and chalk use a paper mask, lighter for pencil. Airbrush and wash use overlapping soft dabs. Overlap and transformed grain can differ. |
| `brush.bristle` | draws | unsupported | Presets include bristle, oil, acrylic, gouache. Stroke omitted. SVG lacks bristle strips, paint relief and pickup from earlier strokes. |
| `brush.smudge` | draws | unsupported | Presets include smudge. Stroke omitted. A smudge repeatedly samples the changing target. |
| `brush.wet` | draws | unsupported | Presets include wet. Stroke omitted. Wet paint mixes with the changing target at each dab. |
| `blend.normal` | draws | draws | `normal` |
| `blend.multiply` | draws | draws | `multiply` |
| `blend.screen` | draws | draws | `screen` |
| `blend.overlay` | draws | draws | `overlay` |
| `blend.darken` | draws | draws | `darken` |
| `blend.lighten` | draws | draws | `lighten` |
| `blend.soft-light` | draws | draws | `soft-light` |
| `blend.hard-light` | draws | draws | `hard-light` |
| `blend.color-dodge` | draws | draws | `color-dodge` |
| `blend.color-burn` | draws | draws | `color-burn` |
| `blend.add` | draws | differs | `plus-lighter` Requires CSS plus-lighter. Some standalone viewers use normal instead. |
| `blend.difference` | draws | draws | `difference` |
| `blend.exclusion` | draws | draws | `exclusion` |
| `blend.hue` | draws | draws | `hue` |
| `blend.saturation` | draws | draws | `saturation` |
| `blend.color` | draws | draws | `color` |
| `blend.luminosity` | draws | draws | `luminosity` |
