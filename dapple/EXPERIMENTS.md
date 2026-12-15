# Experiments

Every measured experiment on dapple's renderers, whether it led to a change
or not. Each entry gives the question, how it was measured, the numbers,
the decision and where the code went. Read this before reintroducing
something that was taken out, or before trying something that was tried.
Longer write-ups live in [the regions plan](history/2026-12-13-regions-plan.md),
[the SVG plan](history/2026-12-12-svg-plan.md) and [RENDERER.md](RENDERER.md); this file is the
index and keeps the deciding numbers.

## Why this file exists

The owner, 13 December 2026, in their words:

> Note we should keep these findings, both positive and negative
> experiments, in committed documents in the repo

> it's okay if some experiments aren't fully reproducible from git
> history, though that's nice when it is possible. But better to document
> than not.

> You have to be careful in a document like that, where principles are
> being kept, that you don't confuse what I said with what you inferred.

**How entries are written** is the agents' practice, not something the
owner set: each gives the question, how it was measured, the numbers, the
decision with who made it, and the commit. Where it is practical, experiment switches are
committed on their own before the commit that removes them, so the code
can be found in history; where they were not (round 17), the entry
describes them well enough to rebuild. Read an entry before reintroducing
what it removed.

Unless noted: Apple M2 Pro, headed Chrome on its own display, Powderhorn
(`gallery/powderhorn-picture-book`), 1440 × 900 at a device pixel ratio
near 2, three runs per arm, figures as run 1 / 2 / 3 → median. Times are
milliseconds. Agent-run experiments say who designed and who ran them.

## Summary

| Experiment | Result | Decision | Commit |
|---|---|---|---|
| [Regions instead of square tiles](#regions-instead-of-square-tiles) | Faster on both renderers | Adopted | 849e1dd and after |
| [Detail by zoom in the sketch](#detail-by-zoom-in-the-sketch) | No saving worth the complexity | Set aside | 174ce0b |
| [Live SVG definition count limit](#live-svg-definition-count-limit) | Limit slowed revisits, saved ~20 MB | Removed | 39a0b2b |
| [Rust/WASM geometry](#rustwasm-geometry) | Strokes 2.3× faster, ~3–5% overall | Not pursued | none |
| [Mesh chunk sharing across pictures](#mesh-chunk-sharing-across-pictures) | Never used on a real map | Removed | ad514b6 |
| [Settling the camera after a pinch](#settling-the-camera-after-a-pinch) | ~0.5 s slower to rest, no sharper | Removed | ad514b6 |
| [SVG layer regrouping](#svg-layer-regrouping) | Saves ~50 ms style work per regroup | Kept | 4dc690b |
| [SVG clipped layers and the compositor](#svg-clipped-layers-and-the-compositor) | Layer rebuild 46 ms a frame → under 1 on a 10,000-element map; no seam | Kept the layer, added a cover rect | uncommitted |
| [Glyph uploads by page](#glyph-uploads-by-page) | No faster; more bytes | Removed | 1b98477 (switch) |
| [Resident glyph pages and canvas reads](#resident-glyph-pages-and-canvas-reads) | Uploads 20× smaller, glyph work ~45% less; batched reads ~10% | Resident adopted; batched reads not | 0138af9 (switch) |
| [Copying canvas alpha into glyph pages](#copying-canvas-alpha-into-glyph-pages) | Identical pixels, 40% more glyph time | Removed | 691bbfb (switch) |
| [Mesh edges against tile edges](#mesh-edges-against-tile-edges) | 4-sample edges differ on dense small shapes | Documented, not changed | ad514b6 |
| [SVG coverage against the frozen painter](#svg-coverage-against-the-frozen-painter) | Erase means 0.151–0.395, additive blend 35.333 in librsvg | Kept masks and CSS modes, documented viewer limits | uncommitted |
| [SVG painterly tiles](#svg-painterly-tiles) | A tile beyond the viewport lost the hatching and much of the atlas | Kept phase, moved the source tile | uncommitted |
| [SVG renderer choices](#svg-renderer-choices) | 27 of 43 moments without omissions, 19 new checked manifests | Town Map automatic, two visual reviews pending | uncommitted |
| [Oil lift-off](#oil-lift-off) | Dry streaks with a smoother taper | Owner chose 5 | uncommitted |
| [Brush review](#brush-review) | One paper mask made five different marks look mottled | Seven new preset looks and smoother corners | uncommitted |

## SVG coverage against the frozen painter

Astra designed and ran these three CPU experiments on 14 December 2026.
The decisions are Astra's. Software Chrome timed out opening DevTools in
the sandbox, so Astra used Sharp with librsvg 2.62.90. No GPU ran.

How closely does SVG draw the old scene sheets? Record the fixtures with
`SceneRecorder`, lower and serialize them, then rasterize at ratio 1.
Compare each crop with the old Skia PNG by the largest channel difference
per pixel in premultiplied RGBA. The [full table](history/2026-12-14-svg-coverage.md#measurements)
gives means, maxima and fractions over 8.

- Erase means ranged from 0.151 to 0.395. Glow, shadow and the seven
  adjustments together in their respective crops gave 0.314, 0.198 and
  1.003. The clipped screen group with opacity and blur gave 0.205.
  Keep the masks and filter order in `src/svg/erase.ts` and `effects.ts`.
- Six non-additive modes gave means of 0.370–0.630. Add gave 35.333,
  with 34.01% over 8. Replacing `plus-lighter` with `normal` produced
  byte-identical raw pixels across the whole sheet in this viewer.
  Keep the CSS mapping and check Chrome separately.
- Thin ink averaged 0.532. At crossings, airbrush averaged 0.417 and
  chalk 13.590. Keep pressure geometry, dabs and grain in `src/svg/brush.ts`
  with the differences published. The bristle row was blank as intended.
  A horizontal line eraser also gave alpha 0 inside and 255 outside.
- By inspection Astra ruled out SVG diffuse and specular filters for lit
  groups. Alpha-derived normals lose material layers, relief, emission and
  cast shadows. No lighting prototype or matching score was produced.

## SVG painterly tiles

Why did Looks lose its hatch lines? At 560 × 380 the PNG with the source
tile at (−256, −256) was 50,492 bytes. Switching to `xlink:href` alone
left the same size. Moving the tile to (0, 0) gave 209,216 bytes and
visible lines. The offscreen tile also left most of the atlas blank.
Astra chose a whole-period offset near the drawing's center, preserving
phase (`src/svg/effects.ts`). The final 560 × 380 hatch, 920 × 1180
atlas and 480 × 320 map had zero nonopaque pixels at native size.
Rendering the atlas at a reduced scale can show fine tile seams.

An early arithmetic wash lost color when a negative coefficient drove
the intermediate alpha to zero. Astra dropped that version and used
coverage to mix lighter and darker pigment, then restored the displaced
alpha (`src/svg/painterly.ts`). In the final Looks wash, 982 pixels had
alpha below 255, six fully clear. The snapshot shows a soft uneven edge.
The pixel test in `test/svg/coverage.test.ts` checks coverage, line contrast
and transparent space with wash, hatching and paper together.

## SVG renderer choices

Astra replayed the 43 named moments of 40 figures and drew the initial
state of all 12 untimed figures, then checked temporary manifest copies
with just SVG enabled. 27 moments passed, covering every moment of 24
figures. Of those, Brushes opened on unsupported bristles. Four already
checked SVG. Astra added the [remaining 19](history/2026-12-14-svg-coverage.md#which-figures)
and removed Town Map's GPU preference. Looks and the atlas keep theirs
until visual comparison. Expanded geometry can be expensive even in a
partial export. Pointer Forest's forced SVG was 105,639,936 bytes.

## Regions instead of square tiles

**Question.** Should a large map be cut into square tiles, or into local
groups of whole subjects (buildings, trees) with detail chosen by size?

**Result.** Regions won on both renderers: GPU steady animation 26 → 44
frames a second and the mural approach stall 1.5 s → 175 ms once only
visible runs compile; live SVG held 72,601 elements against 122,988 after
the standard script. Full runs: [the SVG plan, stage 4](history/2026-12-12-svg-plan.md#stage-4-layers)
and [the regions plan](history/2026-12-13-regions-plan.md#what-the-experiment-bought).

**Decision** (the agents built regions; the owner approved removing stills, "Seems ok to remove", and the tile recipe, "not worth the distraction of a recipe"). `@ianb/dapple/regions` replaced sketch-level tiling; stills,
the per-frame tile limit and the square-tile recipe were removed (77c5af5).
The renderer's own raster tiles remain.

## Detail by zoom in the sketch

**Question.** Does choosing what to draw by zoom level, in the sketch,
save enough to justify it? See
[the SVG plan, "Detail by zoom, tried and set aside"](history/2026-12-12-svg-plan.md#stage-4-layers).

**Decision** (the agents; the owner did not rule on it). Set aside in favor of detail by subject size (regions).

## Live SVG definition count limit

**Question.** Live SVG keeps unused definitions for 600 frames. A second
rule dropped the least recently used once definitions passed 70,000
elements. Is that limit worth it?

**Earlier evidence.** A Node replay of a four-season tour suggested the
limit cut peak heap from 477 to 333 MB, at the cost of 211–462 ms to
revisit a dropped season.

**Measurement (Claude, 13 December).** Headed Chrome, a fast tour of four
seasons at four views each (whole map and three spots at 5.66×), fast
enough that nothing aged out, then a return to each season; two runs per
arm. The live page's `?defs=all` lifted the limit.

| | With limit | Without |
|---|---:|---:|
| Peak SVG elements | 69,352 | 126,486 |
| JS heap after GC, MB | 143 / 147 | 164 / 164 |
| Long tasks revisiting the seasons, total | 1,205 / 1,321 | 468 / 382 |
| Longest of them | 363 / 418 | 193 / 111 |
| Frames a second, idle and after a pan | 60 | 60 |

The Node figure overstated the memory saving about sevenfold. The heap
figure leaves out the browser's own memory for the extra elements.

**Decision** (the owner: "Sure go ahead and remove, doesn't seem valuable"). Removed (39a0b2b). The age rule alone bounds memory.

## Rust/WASM geometry

**Question.** What would compiling dapple's geometry (or whole sketches)
to WebAssembly from Rust buy?

**Measurement (designed and run by Astra, gpt-6.3-astra; reproduced by
Claude).** Curve flattening, stroke construction and polygon triangulation
ported to Rust (no_std, no dependencies, 21 KB module), replayed on every
call Powderhorn's standard script and mural visit make after cache and
visibility decisions, in Node 24, 18 warmed rounds. Times include copying
in and out of WASM memory.

| Inputs | Calls | JS | WASM | Speedup |
|---|---:|---:|---:|---:|
| Standard: strokes | 39,507 | 391.4 | 169.7 | 2.31× |
| Standard: fills | 53,412 | 19.1 | 15.9 | 1.20× |
| Visit: strokes | 12,958 | 204.0 | 91.6 | 2.23× |
| Visit: clips | 585 | 68.3 | 52.5 | 1.30× |

Output matched exactly across all 123,278 calls (zero difference, signed
zero included), and the packed mesh buffers matched byte for byte. The
first version managed only 1.19× on strokes: the cost of crossing between
JavaScript and WASM decided the result. Against Chrome profiles of the
same scripts, the saving is about 2.9% of sampled JavaScript time on the
standard script and 5.2% on the visit, roughly 50 ms of a 200 ms season
change. Glyph readback and upload took 674 ms of the standard run, more
than all the ported geometry.

**Round 19 attribution of the same run.** Grouping the standard trace's
V8 self samples by caller gives 470.4 ms in `getImageData` under glyph
rasterization and 203.4 ms in `writeTexture` under the glyph page builder.
The first may include canvas work deferred until the read. The second
is CPU time issuing individual cell writes, including cached cells.
Neither figure measures GPU execution. The separate glyph measurements
for `measureText`, `fillText` and `strokeText` were 76.4, 9.8 and 3.6 ms.

**Decision** (the agents' recommendation; the owner asked out of curiosity and made no decision). Not pursued. Dapple stays TypeScript; a shared WASM geometry
module stays possible if geometry becomes the bottleneck.

## Mesh chunk sharing across pictures

**Question.** The GPU mesh cache recognized identical runs of drawing in
different pictures' child lists, so a body shared by several pictures
compiled once. How often does that happen?

**Measurement (switches and counters by Astra; headed runs by Claude).**
`?exp=nochunkshare` keyed chunks by the run array itself, with fixed
128-node boundaries. A synthetic sketch with three pictures sharing 640
dots was the positive control.

| Journey | Field | Sharing | Without |
|---|---|---:|---:|
| Synthetic | Cross-picture hits | 20 | 0 |
| | Compiled bytes | 711,080 | 1,845,800 |
| Map visit | Cross-picture hits | 0 / 0 / 0 | 0 / 0 / 0 |
| | Compiled MB | 97.72 | 97.49 |
| | Whole-run worst gap | 271.3 | 270.3 |
| | Mesh chunks held | 1,324 | 1,156 |
| Four seasons | Cross-picture hits | 0 / 0 / 0 | 0 / 0 / 0 |
| | Compiled MB | 208.73 | 209.20 |
| | Worst latency | 363 | 385.7 (within run spread) |

**Decision** (Claude, on Astra's analysis, while the owner had asked work to keep going). Removed (ad514b6). The mechanism worked (61.5% saved on the synthetic
body) but never fired on a real map; the simpler cache holds fewer chunks.
A sketch that really shares one large body among pictures now compiles it
per picture.

## Settling the camera after a pinch

**Question.** After a pinch, Powderhorn waited 250 ms and then eased over
280 ms to the nearest quarter-octave scale, so saved rasters landed at
their preferred resolution. Do meshes and regions make that unnecessary?

**Measurement.** `?exp=freepinch` left the camera where the gesture ended.
Thirty Ctrl-wheel steps over 480 ms per gesture at the market (zoom 8 →
11.3 or 10.6), the winter canopy (32 → 45.3 or 42.6) and a row of houses
crossing the detail threshold (5.66 → 6.73 or 7.16).

| Gesture | Field | Settling | Free |
|---|---|---:|---:|
| Market | Last input to stable camera | 642.9 | 78.5 |
| | Last slow frame | 730 | 110.5 |
| | Raster area after the gesture, MP | 48.1 | 7.5 |
| | Worst input latency | 123.7 | 123.3 |
| Winter | Last input to stable camera | 558 | 24 |
| | Raster area after, MP | 9.26 | 4.63 |
| Houses | Last input to stable camera | 559.3 | 23.2 |
| | Raster area after, MP | 9.26 | 4.63 |

Stills at each end point were equally sharp (windows, branches, building
edges). At the market the free end point composites 3.5% more area per
frame (GPU time 12.1 against 9.9 ms); both hold 60 frames a second. With
settling, Chrome showed a late 78 ms frame at the market.

**Decision** (Claude, on Astra's analysis, while the owner had asked work to keep going). Removed (ad514b6). Buttons and their glides still stop at set levels.

## SVG layer regrouping

**Question.** When the number of live SVG layers changes, a search keeps
the layer that shares most picture uses with the old one, so most elements
survive (434 of 477 at the opening, up from 37). Does preserving elements
save the browser work, or only DOM identity?

**Measurement.** `?exp=noregroup` skipped the search but kept ordinary
keyed matching. Opening (layers 0 → 2 → 6), first fit (6 → 5) and the
return from the mural (6 → 4 → 5).

| Transition | Field | Regrouping | Without |
|---|---|---:|---:|
| Opening | Largest layout after the split | 8.8 | 9.1 |
| First fit | Style recalculation within 500 ms of the change | 4.7 | 59.6 |
| | Paint | 70.2 | 86.5 |
| Return | Style recalculation within 500 ms of the change | 4.2 | 55.0 |
| | Chrome's longest presentation gap | 263.6 | 199.9 |

**Decision** (Claude, on Astra's analysis). Kept: it saves about 50 ms of style work at each regroup,
repeatably. It did not shorten the longest visible gap, so the visible
benefit is unproven.

## SVG clipped layers and the compositor

Written by a Claude subagent on 14 December 2026. The subagent designed
and ran everything here and the decisions are its own; the owner has not
reviewed them. The task came from the Claude session that launched it,
after another agent's run found the cost.

**Question.** `d.clip` is lowered to `<g opacity="0.9999" clip-path=…>`
(`src/svg/lower.ts`), because Chrome cuts each child of a plain clipped
`<g>` on its own and the lower shapes then show at the clip's edge. An
earlier run the same day found that on a hand-drawn map (Pole to Pole,
about 10,000 SVG elements) those groups made Chrome spend 33–42 ms in
Layerize in every frame in which any transform on the page changed, and
that removing the attribute in the live DOM took a moved frame from 41.7
to 8.3 ms. Which SVG keeps the edge clean without that cost?

**What the cost needs.** Three things together, found by taking a live
page apart:

- A clipped layer that Chrome makes compositor layers of. On the map
  those are the two groups cut by the land outline (a polygon of 2,865
  points) holding `<use>`s of the terrain symbols; either alone costs
  20 ms or 43 ms a frame. The other five clipped layers cost nothing.
- A wheel listener that is not passive on any ancestor of the `<svg>`,
  `window` included. dapple's stage has one, and so does a host that
  pans. A static copy of the same DOM without the listener spends
  0.07 ms.
- A frame that changes any transform, even of an unrelated element, and
  even one with `will-change: transform` (42.8 ms).

Which shapes make Chrome choose compositor layers was not found: 8,000
scattered rects, 200 clipped tiles of 40 items, a 2,000-point clip and 20
`<use>`s of symbols with filters and faded groups all stayed in one layer
and cost under 1 ms.

**Method.** Headless Chrome for Testing 150.0.7871.24 with the GPU on,
Apple M2 Pro, 1440 × 900 at device pixel ratio 1, driven through
playwright-core; no second run of each arm, but every arm was 30–60
frames and the before and after pairs were repeated in three settings.
Each frame sets a transform from `requestAnimationFrame`; a
`devtools.timeline` trace gives Layerize per frame, the frame intervals
come from the callback times (the display runs at 120 Hz, so 8.3 ms is a
frame with nothing late), and `LayerTree.layerTreeDidChange` gives the
compositor layers. Settings:

- *Export page*: the SVG of `dapple svg` inline in a page with a
  composited `<div>` under it and a non-passive wheel listener on `body`;
  each candidate is a rewrite of the SVG text. The moved element is an
  unrelated fixed `<div>` ("other") or the SVG's wrapper ("wrapper").
- *Live page*: `dapple page`, `?renderer=svg`, moving the layer `<svg>`s
  as `live-svg.ts` does on a pan, the figure's host element, or an
  unrelated element.
- *codapple*: the map served by codapple at 1.69× (two stacked copies,
  16,650 elements), the fix made by a DOM edit because codapple links the
  main checkout.

Seams: a black rect under a white rect that covers it, cut by one clip,
on white; the seam is 255 minus the darkest value (64 is a quarter of
black showing). Drawn twice: screenshots of GPU-rastered pages, and
`dapple raster` (software, the SVG as an image). Clips: a triangle, a
concave polygon, a circle, a rect between pixels, and a circle under a
rotated camera.

**Candidates on the map, export page, "other" moved.** Layerize is
milliseconds per frame; town-map and Powderhorn Atlas Plate follow.

| Candidate | Layerize | Frame mean | Layers | Seam, GPU | Seam, software |
|---|---:|---:|---:|---|---|
| As it was: `opacity="0.9999"` on the clipped `<g>` | 45.97 | 46.3 | 20 | none | none |
| No layer | 0.19 | 8.3 | 7 | 64 on circle and rect clips, none on polygons | 64 on every clip |
| `isolation:isolate` | 0.19 | 8.4 | 7 | as no layer | 64 |
| `mix-blend-mode:normal` | 0.20 | 8.3 | 7 | as no layer | 64 |
| `will-change:opacity` | 43.77 | 44.3 | 28 | none | none |
| A filter that changes nothing (`feOffset` 0 0) | 45.71 | 46.0 | 20 | none | none |
| `shape-rendering="crispEdges"` on the clipPath | 0.19 | 8.3 | 7 | as no layer (Chrome ignores it) | 64 |
| `shape-rendering="geometricPrecision"` on the clipPath | 0.19 | 8.3 | 7 | as no layer | 64 |
| `shape-rendering="crispEdges"` on the group | 0.19 | 8.3 | 7 | as no layer | 64 |
| `<mask>` (luminance) in place of the clip | 21.60 | 21.8 | 15 | none | none |
| `<mask mask-type="alpha">` | 21.75 | 22.4 | 15 | none | none |
| A clipPath with its own `clip-path` | 43.08 | 43.4 | 18 | 64 on the rect clip | 64 |
| A clipPath holding text (Chrome clips by mask) | 41.63 | 42.0 | 26 | 9 on 3 pixels of one case | none |
| CSS `clip-path:url()` | 0.19 | 8.3 | 7 | as no layer | 64 |
| Children in a nested `<svg>` inside the clipped `<g>` | 0.19 | 8.4 | 7 | as no layer | 64 |
| The clip on a nested `<svg>` | 0.18 | 8.3 | 7 | as no layer | 64 |
| Children as one `<use>` carrying the clip | 0.19 | 8.4 | 7 | as no layer | 64 |
| The clip on each child | 0.53 | 8.3 | 7 | as no layer | 64 |
| Clip outside, layer on an inner `<g>` | 47.72 | 48.5 | 20 | none | none |
| Layer outside, clip on an inner `<g>` | 43.63 | 43.9 | 19 | 64 | 64 |
| `pointer-events="none"` on the root | 44.47 | 45.1 | 20 | none | none |
| **Layer, with a first child rect over the clip, `fill="none"`** | **0.14** | **8.3** | **7** | **none** | **none** |
| The same rect last | 43.66 | 44.0 | 20 | none | none |
| The same rect first, 1 × 1 | 20.43 | 20.4 | 14 | none | none |
| The rect first, no layer | 0.33 | 8.4 | 7 | as no layer | 64 |

With the wrapper moved, the 16 candidates run both ways gave frames
within 2 ms of these. Town-map (5,291
elements, one clipped layer) stayed at 7 layers and 0.04–0.17 ms under
every candidate except `will-change:opacity` (28 layers, 0.14 ms).
Powderhorn Atlas Plate (3,273 elements, five clipped layers) stayed at
0.10–0.19 ms; its layers were 44 as it was, 43 with no layer, 30 with
masks, 57 with `will-change:opacity` and 24 with the cover rect. The
regions example has no clip in its SVG and its bytes did not change.
At device pixel ratio 2 the layer and the cover showed no seam and no
layer showed 61–64.

Chrome's GPU raster cuts a polygon clip per sample (five levels of edge
coverage), which is why polygons show no seam there without a layer; its
software raster and its circle and rect clips blend coverage, and seam.
A rule that left polygon clips without a layer would be wrong in software.

**Not tried, with the reason.** Clipping the geometry in dapple: the
clipped content on the map is `<use>`s of symbols with strokes, filters
and text. A backdrop of the top fill, or growing the lower shapes: the
lowering does not know which shape is on top where. Moving the pan to an
element whose transform the compositor changes alone: the cost is paid
on any transform change, `will-change` included, so it would not remove
it. The pan sets its transform on the layer `<svg>`, which also costs a
layout and a paint each frame (1.1 and 2.0 ms on the map, 3.8 and 2.3 ms
on Powderhorn); a wrapper `<div>` would avoid them (0.00 and 0.08 ms on
the export page) and is left for later.

**Decision** (the subagent's). Kept the layer and added the cover
(`coverEl` in `src/svg/el.ts`): the first child of a clipped layer is a
`<rect fill="none">` over the box of the clip's shapes. `svg/layers.ts`
gives every stacked copy of a split layer its cover and keeps the cover
with the item after it. Also adopted the one exact part of "only where
needed": a clip around a single outline with a fill or a stroke, not
both, has no layer, since nothing lies under anything. Whether children
overlap under an antialiased edge was not made a rule: it would need the
drawn bounds of symbols, text and strokes, and the cover already makes
the layer cheap.

**Before and after, the code as changed.**

| Setting | Moved | Layerize before → after | Frame mean before → after | Layers before → after |
|---|---|---:|---:|---:|
| Map, live page | layer `<svg>`s (pan) | 45.99 → 0.80 | 49.0 → 8.3 | 18 → 6 |
| | layer `<svg>`s scaled (zoom) | 47.74 → 0.99 | 59.5 → 9.2 | 18 → 6 |
| | host element | 45.86 → 0.54 | 46.2 → 8.3 | 18 → 6 |
| | unrelated element | 46.37 → 0.33 | 46.8 → 8.3 | 19 → 7 |
| Map, export page | unrelated element | 42.56 → 0.16 | 42.5 → 8.3 | 20 → 7 |
| | wrapper with `will-change` | 42.82 → 0.15 | 42.8 → 8.3 | 20 → 7 |
| Map at 5.5× (moment `lakes`), export page | unrelated element | 11.79 → 0.13 | 12.0 → 8.3 | 17 → 7 |
| Map with air currents (moment `winds`) | unrelated element | 43.91 → 0.15 | 44.2 → 8.3 | 20 → 7 |
| Map in codapple at 1.69×, cover by DOM edit | figure element | 29.36 → 1.11 | p50 33.0 → 8.3 | 27 → 14 |
| Town-map, live page | pan | 0.19 → 0.19 | 8.3 → 8.3 | 11 → 11 |
| Powderhorn Atlas Plate, live page | pan | 0.41 → 0.31 | 8.5 → 8.3 | 43 → 23 |
| | zoom | 0.40 → 0.31 | 18.1 → 11.9 | 43 → 23 |

`dapple raster` drew the map, town-map and Powderhorn to identical
pixels before and after. GPU screenshots differ at 1,062 channel values
on the map and 1,850 on Powderhorn (largest 40 and 73): a polygon clip's
edge is now cut per sample where the compositor used a smoother mask,
and small text inside a clip is drawn with the page's text antialiasing.
The subagent looked at the two largest differences and saw no seam.

**What is left.**

- A seam can still show where two separately clipped groups meet along
  an edge, each cut once: that was so before. Inside one clipped layer
  none was found.
- The cost can still appear where there is no cover: a clip with no
  finite box gets none. A clip's box bounds its shapes (a path's control
  points bound its curves), so a cover that is written reaches the whole
  clip. A 1 × 1 rect in its place left 20 ms of the 46, and the same
  rect last left 44.
- The cover is not what Chrome was shown to need, only what was seen to
  work: which content makes a clipped layer a compositor layer was not
  found (above), so a figure whose layers stay costly with a cover cannot
  be ruled out. Five views of three figures were checked.
- Groups with their own opacity, filter or mask are compositor effects
  of the same kind and have no cover. None of the four figures showed a
  cost from one; it was not measured apart.
- The rect is Chrome's layerization as of version 150. Nothing in SVG
  promises it; the pixel test in `test/svg/clip-seam.gpu.test.ts` guards
  the seam, and nothing in the tests guards the frame cost.

**Not measured.** Safari and Firefox. codapple with the changed code
(the cover was a DOM edit there). A second machine or GPU. Real wheel
input on the live pages: the transforms were set from script as the pan
sets them. dapple's own Chrome launcher (`src/headless/perf/chrome.ts`)
stopped delivering animation frames on file pages here, and after
`LayerTree.enable`, so the scripts used playwright-core from codapple;
they are in the session's scratch directory, not committed.

## Mesh edges against tile edges

**Question.** Found by a stronger test, not planned: do meshes and tiles
agree on a body of 640 small circles (radius 2, a 6-unit grid) shared by
three pictures?

**Result.** No: 17.33% of pixels differ by more than 16/255 (the contract
allows 5%), largest difference 40, mean luminance 0.86%. The dots look the
same; their edges differ. Meshes test four sample positions per pixel, so
an edge covers 0, ¼, ½, ¾ or all of a pixel (one dot's row: tiles
`121 51 … 51 121`, meshes `153 51 … 51 102`); tiles integrate the exact
area. The old 300-shape test passed only because its circles were larger,
sparser and half off the canvas.

**Decision** (Astra, accepted by Claude). Kept 4-sample coverage: exact coverage on meshes would be a
renderer project of its own (scale selection, batching, clips, nested
pictures, cache equivalence), and routing small fills to tiles would break
thousands of runs at fit. RENDERER.md now states the difference; the dense
grid instead must render byte-identically with its shapes baked into one
chunk or split into a separate scope.

## Glyph uploads by page

**Question.** Round 10's profile put 674 ms of the standard script in
glyph work: 470 ms in `getImageData` reading new glyphs back from the
canvas, 203 ms in `writeTexture`. Each frame writes every visible glyph
cell with its own call. Would one write per atlas page be cheaper?

**Measurement (switch and plan by Astra; runs by Claude, 13 December).**
`?exp=glyphpages` against `?exp=control`, the switch committed as
1b98477. Glyph pages were byte-identical in both arms, and so were the
rendered pixels. Headed Chrome, 1512 × 945 at ratio 2, round 10's
standard script and the mural visit, three runs each.

| Script | Field | One write per cell | One write per page |
|---|---|---:|---:|
| Standard | Writes | 346,472 / 353,071 / 354,707 | 734 / 736 / 736 |
| | Upload MB | 100.2 / 102.0 / 102.4 | 128.0 / 128.6 / 128.5 |
| | Write calls, ms | 293.7 / 300.1 / 289.5 | 9.9 / 9.9 / 11.5 |
| | Staging pages, ms | 0 | 293.6 / 296.5 / 300.4 |
| | Page building total, ms | 373.4 / 379.6 / 364.3 → **373.4** | 394.5 / 393.3 / 394.6 → **394.5** |
| | p95 frame gap | 35.8 / 34.8 / 35.5 | 34.5 / 35.1 / 34.4 |
| Visit | Page building total, ms | 17.6 / 16.9 / 19.0 → **17.6** | 22.5 / 22.5 / 23.5 → **22.5** |

Fewer calls saved what copying into page buffers spent, and sent 25–50%
more bytes. Frame gaps and input latency did not change. Glyph readback
in the same runs took 234–339 ms of the standard script.

The counts show the real cost: the standard script uploads about 100 MB
of glyphs over some 710 frames, about 490 cells a frame, although 87% of
lookups hit the cache. The glyphs are uploaded again every frame because
the atlas is rebuilt per frame.

**Decision** (Claude). Removed. The next experiment is an atlas that stays on the
GPU, so a cached glyph is uploaded once.

## Resident glyph pages and canvas reads

**Question.** Does retaining R8 glyph pages save time across frames? With
the same resident pages, does reading several new glyphs from a single
canvas save more?

**CPU check (Astra, 13 December 2026).** The round 20 switch in
`src/gpu/glyphs.ts` selects `control`, `resident` or `resident,batchread`.
Astra chose three 1024 × 1024 pages per renderer, evicting the least
recently used page outside the current frame. Overflow uses pooled pages.
The second arm batches level glyphs on a 512 × 512 canvas. Moving a turned,
stroked “q” right by 105 whole pixels changed one alpha sample from 13 to
5 in napi-rs canvas, so turned glyphs still use individual reads.

A synthetic CPU fixture with a fake queue made 8,505 uploads (6,946,338
bytes) in control and 3,773 (3,259,700 bytes) in both resident arms.
Batching reduced canvas reads from 3,773 to 769. Across that fixture and
a mesh revisit after eviction, all 6,941 cell comparisons matched control.
These checks cover cell geometry, alpha and upload destinations. Rendered
pixels and end-to-end performance await the Dawn and headed Chrome runs.

**GPU runs (Claude, 13 December 2026).** Pixels: 32 scenes, including a
revisit after an eviction, hashed identical to control in every arm on
both Dawn and headed Chrome. Timing: headed Chrome, 1512 × 945 at ratio
2, three runs per arm, on the standard script, the mural visit and a new
churn journey (zooming across label scales and changing seasons, which
forces evictions). Milliseconds summed over the run.

| Journey | Field | Control | Resident | Resident + batched reads |
|---|---|---:|---:|---:|
| Standard | Glyph upload MB | 100.1 / 100.6 / 101.6 | 4.4 / 5.0 / 5.1 | 5.2 / 5.1 / 5.4 |
| | Page building | 356 / 381 / 373 → **373** | 30 / 31 / 31 → **31** | 31 / 31 / 29 → **31** |
| | Canvas reads | 330 / 251 / 215 → **251** | 312 / 266 / 241 → **266** | 312 / 222 / 191 → **222** |
| | All glyph work | 806 / 757 / 715 → **757** | 461 / 428 / 397 → **428** | 497 / 401 / 375 → **401** |
| | p95 frame gap | 35.6 / 35.3 / 36.2 | 35.8 / 35.9 / 34.6 | 35.5 / 34.8 / 35.5 |
| Visit | Glyph upload MB | 11.8 / 12.0 / 12.0 | 0.3 / 0.3 / 0.3 | 0.3 / 0.3 / 0.3 |
| | All glyph work | 39.7 / 24.8 / 24.7 → **24.8** | 24.1 / 8.8 / 9.8 → **9.8** | 25.1 / 10.8 / 10.0 → **10.8** |
| Churn | Glyph upload MB | 60.2 / 61.4 / 62.8 | 18.1 / 18.9 / 18.9 | 19.2 / 19.2 / 18.8 |
| | Evictions | 0 | 20 / 21 / 21 | 21 / 21 / 21 |
| | Page building | 217 / 231 / 225 → **225** | 95 / 98 / 93 → **95** | 90 / 93 / 91 → **91** |
| | Canvas reads | 1229 / 927 / 882 → **927** | 1238 / 973 / 857 → **973** | 1104 / 818 / 692 → **818** |
| | p95 frame gap | 40.0 / 41.6 / 42.4 | 39.7 / 43.4 / 40.2 | 42.4 / 44.5 / 41.4 |

Keeping pages on the GPU cut glyph uploads twentyfold and page building
by 58–92%, saving about 330 ms of main-thread work on the standard
script. Frame gaps and input latency did not change: glyph work was not
what set the slowest frames. Batched reads saved 10–15% of read time at
the median but overlapped the run spread. Reading glyphs back from the
canvas is now the larger cost, about 900 ms on the churn journey.

**Decision** (Claude). Resident pages adopted as the only path. Batched reads not
adopted: a small, uncertain saving for a second code path. Next: avoid
the CPU readback (for example by copying the canvas to the GPU).

## Copying canvas alpha into glyph pages

**Question.** With round 20's resident pages in both arms, can a browser
skip reading new glyphs back into JavaScript and still draw identical
pixels? Does the time saved cover the extra drawing and transfers?

**Design and CPU check (Astra, 13 December 2026).** Round 21 selects
`?exp=control` or `?exp=gpucopy` in `src/gpu/glyph-copy.ts`. Control
keeps CPU alpha and writes each missing slot. In the browser copy arm a
cell keeps its drawing parameters. On a page miss it paints at the same
origin as control, even for turned strokes. A one-to-one canvas blit puts
it on a sheet at its slot. Each changed page gets one external copy of
the bounding rectangle into a pooled RGBA texture and one render pass.
The pass loads alpha at integer texels and writes only the new rectangles
to R8. A revisit after eviction paints again. Node and Dawn keep the CPU
path because the queue cannot import napi canvases.

A CPU stand-in took canvas snapshots with napi and simulated the pass
with byte arrays. All 8,457 cell comparisons matched CPU coverage,
including warm frames, four evictions and six overflow cells. The
simulation copied 3,785 cells in 27 rectangles. It cannot check browser
canvas conversion, shader execution, output pixels or speed.

**GPU runs (Claude, 13 December 2026).** Pixels: 35 scenes (cold, warm,
churn with evictions, returns, quarter-pixel shifts, transparent text,
turned outlines and an overflow) hashed identical to control on Dawn and
headed Chrome. Timing: headed Chrome, 1512 × 945 at ratio 2, three runs
per arm. Milliseconds summed over the run.

| Journey | Field | Control | GPU copy |
|---|---|---:|---:|
| Standard | Canvas reads | 321 / 245 / 216 → **245** | 0 |
| | Painting the glyph sheet | 0 | 526 / 451 / 439 → **451** |
| | All glyph work | 478 / 391 / 361 → **391** | 628 / 558 / 550 → **558** |
| | p95 input latency | 81.5 / 75.4 / 75.3 → **75.4** | 94.9 / 95.6 / 100.0 → **95.6** |
| Visit | All glyph work | 23.0 / 8.5 / 10.2 → **10.2** | 19.2 / 13.9 / 10.0 → **13.9** |
| Churn | Canvas reads | 1192 / 935 / 861 → **935** | 0 |
| | Painting the glyph sheet | 0 | 1999 / 1691 / 1527 → **1691** |
| | All glyph work | 1682 / 1440 / 1387 → **1440** | 2285 / 1969 / 1804 → **1969** |

The copies themselves were cheap (25 ms on the standard script). The
time attributed to `getImageData` was mostly Chrome's 2D canvas drawing
the text, deferred until the read forced it; painting the same glyphs
onto a sheet for copying cost more than the read had. What text costs is
drawing it on the canvas, not moving its pixels.

**Decision** (Claude). Removed. A further saving would have to draw less
text or draw it another way, not move it differently.

## Rerunning

The round 17 switches were never committed; rebuild one from its
description above, then use `pnpm cli perf --headed --trace` with the same viewport,
ratio, script and seed, three runs per arm, wrapped in `caffeinate -d -i -u`
so the display does not sleep.

## 2026-12-14 · Sparse delivery and recorded scenes

Would skipping idle ticks change the recorded drawings? The implementing
agent replayed `1bf093a` and the working tree through the headless fold with
a CPU surface using `SceneRecorder`. SHA-256 covered serialized scenes,
stand-ins and HTML, hashing typed arrays by bytes. The 49 runs covered
20 examples, 20 gallery entries, two Powderhorn scripts, the relief and six
stains. Comparisons used simulated positions or the number of actions
through each former tick. The first complete comparison matched 581
observations and lacked two quiet Paint moves. The agent added explicit
snapshots for former ticks 30 and 60. All 583 observations then matched,
as did three WAV and waveform pairs. This measures the drawing inputs to
rendering. GPU image comparison remains separate.

## Oil lift-off

The owner on the site title, 14 December 2026

> I don't like the end of these brush strokes, aesthetically ... It narrows in chunks, loses the texture, feels more like a masked version of the other paintbrush than the easing off of the brush.

Astra designed the five candidates and traced the bristles on the CPU.
Claude rendered the comparisons on the GPU. The diagnosis, treatments
and measurement choices were ours. The owner's words and choice follow.

At the title's width of 11, the brush has just six bristles. The paint
film thins gradually, but an on/off test cut a whole strip whenever its
film fell below a noisy threshold. Each cut took a visible piece of the
outline with it. The outer strips carried the raised rims. The strips
left behind kept their average width and the relief of loaded paint.

On a 406-unit line at width 11, seed 5, bristle 1 of 0–5 ran dry 78.6%
of the way along and came back at 78.9%. Pressure was still 1 at both
points. It only began to fall at 92%. With the default taper the same
bristle first cut out at 78.2%, at pressure 0.93. Treating only the
final lift missed both cuts.

1. **Gathered point.** Bring the bristles and raised rims together into one fine point.
2. **Dry brush.** Keep the bristles spread, thin the film and relief, and let paper show through in long streaks.
3. **Split tips.** Stagger the ends, leaving one central bristle to reach the tip.
4. **Broken dry brush.** Carry strips through early drying, soften light starts, stagger tips and break up wide streaks.
5. **Smooth dry brush.** Keep 2's streaks, join intermittent contacts, taper each last cut and soften light starts.

The owner after round one (1–3), 14 December 2026

> 2 and 3 are both good, but maybe 2 is my favorite

The owner after round two (4), 14 December 2026

> I'm not really a fan of the refined version, the breaking is just a bit too much, I prefer the smoother finish of the original dry brush

The owner after round three (5), 14 December 2026

> 5 looks good, we can go with that

We adopted 5 for oil. In `src/gpu/shader-bristle.ts` the helpers from
`shader-tail.ts` join dry gaps on the final pressure descent and the
plateau before it. A recovery stops the search. Bristle 1 went from five
runs to one on the short release and from three to one on the default taper.
Keeping the loaded width throughout made one strip 31% wider at lift,
so we blend back to the later run's width. Astra checked segment coverage,
the last painted segment and run widths against 2 in 11,520 CPU cases.
`shader-mark.ts` passes the lift to `shader-paint.ts`, which lowers the
relief and opens fine streaks across neighboring strips.

All five candidates compiled on the first try in Claude's GPU runs. Claude
rendered the comparison sheet at 4× and compared 5 with the pre-change
brush at 2× on Metal. Claude reported the share of pixels that changed
by more than 8/255. Astra recounted the saved PNG pairs with Dapple's
`diffStats`, which counts a pixel if any RGBA channel changes by more
than 8/255. We could not establish why the first three counts differ.

| Image | Claude's GPU comparison | Astra's PNG recount |
|---|---:|---:|
| Neon Herbarium cover (tick 0) | 0.26% | 0.616% |
| Cavern Saucer cover (tick 60) | 1.6% | 2.499% |
| Site title (final tick 191) | 1.4% | 2.145% |
| Brushes example (14 captures) | 0% | 0% |

One limit remains. A stroke ending at full pressure still has a small
blocky cut, as in the control that dipped to 0.1 and recovered to 1.

## Brush review

14 December 2026. Can a single stroke identify the medium at its usual
width? Astra diagnosed the original sheet at `2d0895f` and implemented
two comparisons on `986ecb3`, which already had the oil lift-off change.
The owner judged the rendered sheets. The designs and implementation
choices below are the agents' unless quoted as the owner's.

[The sheet](test/gpu/brush-review/figure.ts) draws ten rows on
`#f4efe2`, in `#2a3550` or `#b0563a`. Each row shows falling pressure at
full and half width, a default taper and three short dabs, a curve,
sharp turns, a self-crossing loop and a circle. We added a row for marker
crossings in one and two colors, wide pencil, a pencil pressure ramp and
light and heavy chalk over two grounds. To render the adopted strokes:

```sh
pnpm cli run test/gpu/brush-review --ratio 2 --seed 42 --out out/brush-review \
  --note "Check brush bodies, lift-off, crossings and closed seams"
```

### What the owner saw

The owner's first review, 14 December 2026, from the diagnosis request:

> Ink: quite decent

> Marker: I have no idea what this is supposed to be. Just randomly blotchy? We should be clear what kind of marker we are talking about. Alcohol, probably?

> Pencil: no, quite bad, not even clear what it's trying to be

> Chalk: doesn't make sense? It should have breaks, not different colors. It doesn't apply that evenly to the surface (though really it's very dependent on surface)

> Airbrush: fine

> Wash: not sure what it's trying to be? Just weird.

> Bristle: also weird. This mottled look is a weird and bad addition. I would have guessed a basically dryer brush from "bristle"

> Oil: decent

> Acrylic: not sure how it's supposed to be different than oil. Has the same issues that we just fix in oil

> Gouache: same issues as in oil, but otherwise okay I think

The owner's comments on the plan that day, recorded in the round-two request:

> yes, markers build up until they reach full saturation (which happens fairly quickly). Sometimes a little darker at the edges.

> OK, pencil sounds right. A little variation in the width.

> Wash has the mottled look which I don't get.

> Not sure why bristle has no grain?

### Diagnosis and research

We found one paper mask multiplied over every assembled mark, with a
different strength per preset. A zero strength bypassed it. In the deepest
valleys, `coverage × (1 − grain × paperAt)` kept 90% of marker coverage,
25% of pencil, 20% of chalk, 75% of wash and 65% of bristle before opacity.
The same islands showed through all five. Even chalk covered the valleys
with a paler color. A jump in the path normal also folded the inner
bristles back at sharp turns. Five discrete levels of bristle contact
left steps at lift-off.

A Claude subagent gathered the research digest on 14 December 2026.
It named the Procreate handbook (Texturized), Krita documentation
(Subtract and Height texture modes, bristle contact and ink depletion),
Corel Painter help (grain penetration), Clip Studio help, Curtis et al.
(1997, watercolor), Sousa and Buchanan (graphite), Rudolf, Mould and
Neufeld (crayon), Copic and Vanilla Arts marker guides, and Wikipedia.
The digest supplied source names without individual links. Its main
suggestions were:

- Fix the paper to the canvas. Pressure determines how far dry pigment
  reaches into the valleys. Within a glaze, cap the coverage of successive
  dabs. Separate strokes may darken or cover the ground.
- Give alcohol dye a flat translucent body, a recognizable nib and a
  slight bleed. Let crossings darken. For graphite, try fine tooth
  (1–3 px), a gray ceiling, little width change and pale side shading.
  For chalk, use opaque pigment, coarser clumps (2–6 px), real gaps
  and lengthwise streaks.
- For wet-on-dry watercolor, try a translucent interior, a narrow dark
  edge around the whole stroke, darker valleys and possible pooling at
  lift-off. The final choice for shadows departs from that model.
- Give a dry brush separate tracks that lose contact as paint runs out.
  Distinguish oil's pickup and raised ridges, acrylic's faint drag and
  sheen, and gouache's flat matte body.

The digest explicitly marked three suggestions as unsourced general
knowledge: extra marker dye where the nib rests, square or angled
untapered chalk ends, and a streaky tail on thin gouache.

### Two comparisons

The agents chose these candidates. The control was the original set.
A and B were 1 and 2. Round two and its variant were 3 and 4.

| Brush | A | B | Round two | Variant |
| --- | --- | --- | --- | --- |
| Marker | Round bullet, light bleed and dwell deposits | 38° chisel, faint streaks and estimated revisits | Even chisel, capped dye and faint rim | Same dye on a round bullet |
| Pencil | Fine pressure threshold with holes | Paler, broader side shading with holes | Continuous graphite, tonal tooth and slow width changes | Fine streaks and softer, paler shading from width 10 |
| Chalk | Coarse gaps and squared ends | Flatter face with grooves | Finer, softer gaps and more coverage | Finer again |
| Wash | Translucent multiply glaze, dark outline and slight granulation | Paler with pooling at release | Smooth tint with a thin rim | Faint granulation |
| Bristle | 14 separate tracks with staggered ends | 10 paired tracks with paper skips | 12 independently wandering hairs of varying widths and loads | Added paper skips |
| Acrylic | Level opaque body, slight sheen, no pickup | Earlier drying | B with continuous lift | Same |
| Gouache | Flat with smooth lift | Streakier release | A | Same |

The owner's verdict on A and B, 14 December 2026:

> Marker: B is far better

> Pencil: neither is right, they look more like chalk than pencil

> Chalk: B, I think. Could use another round.

> Wash: A, I guess

> Bristle: A, kind of. But it feels too evenly patterned, not like bristles that move

> Acrylic: B I guess

> Gouache: A and B look the same to me

The agents chose A for gouache after the tie. We also removed the bands
that made the chisel look folded on curves. We checked a concern about
wash width by counting pixels below red 210 in columns 300–459 of A's
first full-pressure line. Its 67–72 device pixels at 2× agreed with the
requested 34 logical pixels.

The owner's final verdict, 14 December 2026:

> OK, marker: stay with round 2, though round the chisel tip just slightly / Pencil: variant is better / Chalk: also variant / Wash: eh. Needs a softer edge, more like the original, but without mottle / Bristle: round 2. Variant isn't bad, but a little too broken / Acrylic: round 2, sure / Goache: fine / I think that's enough to go on now

### What we kept and checked

Astra kept the round-two marker, bristle, acrylic and gouache, the
variant pencil and chalk, and the corner correction on oil. Ink and
airbrush stayed as they were. The comparison switches are gone.

- We rounded the chisel by 14% of its short side. The mark atlas takes
  maximum coverage in alpha and adds new visits in red. Counting in
  units of 85 out of 255 allows three visits. Rounding two half entries
  separately gave 86 in Astra's CPU check. Rounding before subtraction
  gave 85. For `#2a3550` on `#f4efe2` the calculated RGB values for one,
  two and three passes were (118, 122, 130), (57, 62, 75) and (35, 40, 56).
  Four and five stayed at the third value.
- We used the stroke color at 40% opacity for wash, with a flat core and
  a smooth fade across the outer 65% of the radius. Maximum coverage
  across dabs keeps the tint even. We dropped the outline and granulation.
  Grain overrides on wash, marker and dry bristle are checked and ignored,
  like spread on a paint body. Color-jittered stamps still need RGB for
  the dab color and use ordinary round dabs.
- We spread sharp changes of normal across neighboring samples. Dry
  bristle, acrylic and gouache vary contact along continuous strips and
  share a miter at the seam of a closed contour with equal end pressures.
- Astra checked the saved 2× Metal sheets against the new test regions.
  In the variant, 60% of the light chalk sample and 7% of the heavy
  sample showed bare paper. The pencil core had no bare pixels. On
  round two, all 720 points on the acrylic circle had red 179–180
  against the paper's 244.
- Astra measured the review frame with Dawn's null backend. At 2× all
  sets encoded 108 strokes, two brush batches, 15 passes and 14 copies.
  A and B needed 55 draws for the two-part multiply wash. The control,
  both second-round sets and the final brush set needed 36. The final
  set also passed validation at 1× and 2× with peak measurement off and
  on (16 shader modules, eight compute pipelines).

The null backend checks encoding only. The final GPU pixel tests,
especially the new nib corners and wash profile, the full figure
rerenders and GPU timings remain unverified. The sandbox exposed no
adapter. The SVG renderer still draws a round translucent marker and
round stamp dabs, and omits bristle and paint strokes.

### Brush rerender list

This list includes oil for its corners. It excludes the separate
`effects.wash` filter and the pointer marker in Pointer Forest.

| Directory | Figures | Brushes |
| --- | --- | --- |
| `src/examples` | `brushes` | All eight. The inputs file skips oil, acrylic and gouache. |
| `src/examples` | `paint` | Bristle |
| `src/examples` | `paint-mixing` | Bristle, pencil |
| `src/examples` | `town-map` | Pencil |
| `gallery` | `busy-square` | Bristle, wash |
| `gallery` | `cavern-saucer` | Oil, acrylic, gouache |
| `gallery` | `day-and-night`, `thimble-quay`, `watercolor-diorama` | Bristle, chalk, pencil, wash |
| `gallery` | `fence-weaving` | Chalk, pencil |
| `gallery` | `fractal-paint`, `night-canal`, `pointer-forest` | Bristle |
| `gallery` | `neon-herbarium` | Chalk, gouache, oil, pencil, wash |
| `gallery` | `robot-drawing-table` | Chalk, gouache |
| `site` | `debugging/grid`, `favicon`, `sample`, `title` | Pencil, gouache, bristle and oil respectively |
| `src/site` | `file-room` | Bristle, pencil |

Test paths are relative to `test/`. The GPU cases below include the
fixtures and helpers that select the presets.

| Test | What to check |
| --- | --- |
| `gpu/brush-review.gpu.test.ts` | All eight in `gpu/brush-review/figure.ts`, plus marker saturation |
| `gpu/renderer.gpu.test.ts` | `gpu/brush-sheet.ts`, `gpu/brush-cases.ts`, `gpu/peak-cases.ts`, `gpu/cache-cases.ts`, `gpu/renderer-cases.ts`, `gpu/symbol-cases.ts`, `gpu/scene-sketch.ts`, `gpu/dev-loop/cases.ts` (marker, pencil, chalk, wash, bristle) |
| Same renderer test | `gpu/balance-reaction-2/draw-tea.ts` (marker), `gpu/intra-rooms/ink-tea.ts` and `gpu/intra-walk-styles/ink-tea.ts` (pencil, chalk, wash), `gpu/intra-rooms/room-archive-lounge-tea.ts` (chalk), `gpu/intra-rooms/room-yellow-room-tea.ts` (wash) |
| `gpu/brush-pass.gpu.test.ts` | Sheet, `gpu/walker-frame.ts`, walker, pencil and `gpu/stamps.ts` (pencil and chalk) |
| `gpu/mark-atlas.ink.gpu.test.ts` | Sheet, walker and marker crossings |
| `gpu/mark-atlas.bristle.gpu.test.ts` | Sheet, bristle, oil, acrylic and gouache |
| `gpu/mark-atlas.paint.gpu.test.ts` | Bristle, oil, acrylic and gouache |
| `gpu/smear.gpu.test.ts` | Bristle |
| `gpu/renderer.testing-mode.test.ts`, `headless/tea-runtime.cost-warning.gpu.test.ts`, `scene/brush.prepare.test.ts`, `scene/recorder.returned.test.ts` | Pencil |
| `scene/recorder.brushes.test.ts` | Marker, pencil, wash, bristle and oil |
| `browser/mount.test.ts`, `headless/moments.test.ts` | Bristle |
| `examples/town-map-tea.gpu.test.ts`, `browser/runtime/engine.today.test.ts`, `react-ssr.test.tsx` | Town Map, Fence Weaving and the chalk selection in Brushes respectively |
| `svg/lower.test.ts`, `svg/coverage.test.ts`, `docs/svg-topic.ts` | Bristle and oil omissions, marker, wash and pencil rendering, and the preset registry |

For the historical comparisons, `brushes/focused.ts`, `gpu/bristles.ts`
and the frozen parts of the sheet, walker and stamp tests now use explicit
brush data from `brushes/golden-brushes.ts`. The old samples, strips,
dabs and Skia images still test the inputs they recorded. The translated
paper test in `gpu/paint-cases.ts` uses ink with grain so the paper follows
the group.
