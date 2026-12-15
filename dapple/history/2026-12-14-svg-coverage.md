# SVG coverage, 14 December 2026

The owner, 14 December 2026, in their words

> Finish up svg.

This is Astra's implementation and assessment of [stage 5](2026-12-12-svg-plan.md)
on the branch based on a27bfd5. The choices and comparisons below are Astra's.
Current GPU comparison and visual sign-off remain with Claude.

## What changed

- The [renderer table](../docs/svg.md#renderer-coverage) comes from
  [coverage.ts](../src/svg/coverage.ts). The same rows supply omission names
  and reasons to the renderer and manifest checks. The type checks cover
  scene nodes, paints, geometry, styles, light kinds, effects, brushes and
  blend modes. Tests also read the declarations and compare the generated
  facts, topic and index. Regenerate with
  `node --import tsx test/docs/svg-topic.ts --write`.
- SVG applies the seven color adjustments in sRGB, then blur, wash,
  hatching and paper. Shadow and glow use the original alpha. The layer
  composites over both, with its clip, opacity and blend applied once.
  All 17 GPU blend modes have CSS spellings. Only `add` changes name,
  to `plus-lighter`. A viewer can lack that mode.
- Destination-out becomes a mask on earlier siblings. Plain transforms
  and clips pass the cut to their backdrop. An isolated group, symbol or
  mask starts a separate target. Later siblings paint over the result.
- The SVG brush pass uses the same prepared contours, pressure, seeds
  and paper as the GPU. Ink builds a union of round segments in paths.
  Stamp brushes accumulate individual dabs, with per-dab flow and an
  optional soft tip. Stroke opacity applies once. Pressure fades, small
  tips, transformed grain and overlap can differ. Large documents are a
  cost of explicit geometry. Pointer Forest's cover took 105,639,936 bytes
  even with the unsupported bristles omitted.
- `cli svg` runs init and draws immediately, or replays a named moment.
  Text measurement, image decoding, hit testing and control stand-ins
  use the CPU. The CLI test rejects imports of the WebGPU module. Both
  this command and `cli run --svg` write the manifest title and description,
  root image role, real text and drawing labels. Manifest checks can
  discard the SVG tree before serialization.

## Limits

Wash approximates pigment with displacement, turbulence, pooling and
a drying rim. It misses backrun blooms and treats color boundaries
differently. The hatch tile uses absolute tone and two fixed line families
in place of the GPU's histogram and contour-dependent marks. In Looks,
lines reach slightly beyond the mug rim and handle. The paper tile can
resample under transforms. Fonts and vector antialiasing depend on the
viewer. There is no current GPU measurement for these differences.

Forced SVG reports each of these omissions and keeps the remaining art.

| Kind | What is lost and why |
| --- | --- |
| `shader` | SVG filters cannot run the figure's WGSL program. |
| `lighting` | The group draws unlit. Diffuse and specular SVG filters derive normals from alpha. They cannot consume the GPU material and relief layers or reproduce emission, cast shadows and tone mapping. |
| `bristle` | The stroke is absent, including oil, acrylic and gouache. SVG lacks the bristle strip, relief and paint pickup passes. |
| `smudge` | Each dab needs the target as changed by the preceding dab. The stroke is absent. |
| `wet` | Each dab mixes new pigment with the changing target. The stroke is absent. |

## Which figures

Of 43 named moments in 40 figures, 27 had no omissions. All moments
passed for 24 figures. Astra also checked the 12 untimed starts. Brushes
passed at preview and opened on bristles, leaving 23 figures with SVG
checks, including the four that already had them. Paint opens blank but
uses bristles in its preview. Neither qualified for a change.

Astra added SVG to the checked renderers of 19 figures after running
the SVG side of manifest verification on temporary copies with only
SVG selected. The GPU side still needs to run on the actual manifests.

- Examples — bounce, creature, effects, images, lamps, looks, motion,
  orbit, pendulum, scale, sound and town-map.
- Gallery — call-of-cthulhu, fence-weaving, pendulum-lab,
  powderhorn-atlas-plate, powderhorn-picture-book, silhouette-theatre
  and swiss-water-poster.

Town Map now follows automatic selection and starts in SVG. Looks and
the Powderhorn atlas keep their explicit GPU preference pending visual
comparison. Timed figures keep their previous default.

## Measurements

Astra recorded the scene fixtures in `test/gpu` and rasterized the SVGs
with Sharp and librsvg 2.62.90 at ratio 1. The committed PNGs in
`test/fixtures/scene-parity` are frozen **Skia** output from the former
painter. No GPU ran. Software Chrome failed to open its DevTools port
in the sandbox. The results below describe only that older baseline
and this SVG viewer.

For each pixel take the largest absolute difference in premultiplied
R, G, B or alpha on a 0–255 scale, rounding RGB after premultiplication.
The last column counts pixels strictly over 8 as a percentage of the
crop. The whole sheets include the missing bristle row and the viewer's
additive blend failure. The wash rows are the **brush**, separate from
the wash filter.

| Sheet or crop | Mean | Max | % over 8 |
| --- | ---: | ---: | ---: |
| compositing | 1.441 | 162 | 1.41 |
| opacity | 0.578 | 25 | 0.28 |
| erase-shape | 0.239 | 63 | 0.54 |
| erase-group | 0.151 | 34 | 0.29 |
| erase-soft | 0.395 | 4 | 0.00 |
| erase-clip | 0.280 | 57 | 0.48 |
| clip-single | 0.375 | 53 | 0.80 |
| clip-union | 0.354 | 49 | 1.10 |
| mask-gradient | 0.190 | 17 | 0.05 |
| mask-blur | 0.251 | 3 | 0.00 |
| group-clip-opt | 0.267 | 30 | 0.33 |
| clip-in-body | 0.300 | 3 | 0.00 |
| blur | 0.316 | 3 | 0.00 |
| glow | 0.314 | 49 | 0.43 |
| shadow | 0.198 | 29 | 0.27 |
| adjust | 1.003 | 24 | 0.25 |
| shape-fx-multiply | 0.233 | 3 | 0.00 |
| combo | 0.205 | 18 | 0.06 |
| blend-multiply | 0.466 | 43 | 0.66 |
| blend-overlay | 0.370 | 32 | 0.57 |
| blend-add | 35.333 | 162 | 34.01 |
| blend-difference | 0.630 | 65 | 0.91 |
| blend-color-burn | 0.473 | 44 | 0.69 |
| blend-hue | 0.467 | 34 | 0.60 |
| blend-luminosity | 0.417 | 33 | 0.54 |
| ink-thin | 0.532 | 50 | 2.41 |
| brush-sheet | 5.584 | 215 | 10.10 |
| ink strokes | 3.705 | 215 | 4.75 |
| ink crossing | 0.531 | 26 | 2.77 |
| marker strokes | 3.570 | 140 | 7.94 |
| marker crossing | 1.730 | 90 | 7.42 |
| pencil strokes | 1.562 | 132 | 4.56 |
| pencil crossing | 2.097 | 104 | 5.41 |
| chalk strokes | 8.041 | 176 | 14.44 |
| chalk crossing | 13.590 | 142 | 23.12 |
| airbrush strokes | 1.355 | 30 | 4.64 |
| airbrush crossing | 0.417 | 4 | 0.00 |
| wash strokes | 2.927 | 58 | 13.38 |
| wash crossing | 3.043 | 30 | 12.57 |
| bristle strokes | 17.962 | 176 | 22.88 |
| bristle crossing | 29.328 | 169 | 34.65 |
| shapes | 0.373 | 253 | 1.37 |

## Remaining comparison

Run the paired capture and Chrome raster comparison for every declared
moment. Rank by percentage over 8 and inspect the actual pairs at the
top, separating known omissions from regressions. Check additive light
in Effects, the first wash and preview hatch in Looks, the atlas paper,
Town Map's riverbanks and labels, and the brush crossings. Compare erasing
through a plain group with erasing inside an isolated group. Run
`cli manifest <figure-dir> --check` with both renderers on the 19 changed
manifests. The [experiment log](../EXPERIMENTS.md#svg-coverage-against-the-frozen-painter)
records the viewer checks and discarded approaches.
