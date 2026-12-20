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
| [Checkpoints for a seek](#checkpoints-for-a-seek) | A seek back costs a checkpoint's spacing, not the run so far | Adopted | this change (uncommitted, 14 December 2026) |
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

## Checkpoints for a seek

The owner asked on 14 December 2026 for a scrubber on time in Codapple
("if there's time, then there should be a scrubber on time"). The design
is the agents': the browser runtime replays its recorded inputs to seek
back (`src/browser/runtime/timeline.ts`), and keeps the state at the end
of a tick every 120 ticks (the model, params, random stream, schedule and
input gate) so a seek back starts from the nearest one before its target.
The spacing doubles each time there are 128 checkpoints. A figure with a
wall clock or a `sound` export keeps none and replays from the start.

Question: is replaying from the start fast enough for a drag, or are
checkpoints needed? Measured in Node 24 on an Apple M2 Pro, the runtime
alone with a surface that draws nothing: a sweep of 120 seeks from the end
of a run to its start and forward again, as a drag does. The second arm
turns checkpoints off (the figure declares `sound`). One run per arm.
Designed and run by the agent that built the change.

| Figure, ticks | Checkpoints: median / p95 / max | From the start: median / p95 / max |
|---|---|---|
| 1 particle, 3,000 | 0.05 / 0.13 / 0.75 | 0.07 / 3.0 / 4.4 |
| 1 particle, 12,000 | 0.08 / 0.18 / 1.7 | 0.20 / 11.3 / 12.8 |
| 300 particles, 3,000 | 8.5 / 16.8 / 19.3 | 15.5 / 411 / 462 |
| 300 particles, 12,000 | 26.5 / 45.0 / 57.1 | 49.4 / 1,929 / 2,076 |

The 300-particle update costs about 0.17 ms a tick. With checkpoints a
seek back replays at most the spacing; what remains in the last row is the
forward half of the sweep, 200 ticks a step, which no checkpoint shortens.
Without them every seek back replays the whole run. Decision (the
agent's): keep the checkpoints. The cost is one retained model per
spacing, at most 128. Not measured: memory with a large model, and the
draw after each seek.

## A symbol against the same nodes inline

14 December 2026. Agents migrating figures in another repository reported
that moving static text and shapes into a `d.symbol`, as the rebuilt-nodes
warning suggests, changed about 9,400 pixels per capture in one figure.
The owner asked that the report be fixed ("This is something we should fix
in this stream"). Question: is that a bug, and if not, what differs and by
how much? Designed and run by the agent (Claude); one run per case.

Method: headless on the GPU renderer (Apple M-series, Metal), a 520×160
canvas on `#f4f1ea`. Each case draws the same nodes twice, once as
`d.group(place, art)` and once as `d.group(place, d.use(d.symbol({ key }, () => art), 0, 0))`,
and compares the two PNGs: pixels with any channel different, pixels with
a channel more than 8 in 255 apart, and the largest difference. Art:
`text` (two lines, 16 and 11 px), `shapes` (a stroked rectangle, a circle,
a 1.5 px diagonal line, a triangle at opacity 0.6), `translucent` (a
200×40 rectangle at alpha 0.37 and a circle at alpha 0.5). Placing by
`d.use(symbol, x, y)` in place of a group gave the same numbers in every
translation case.

Ratio 1 (differ / over 8 / max):

| Place | text | shapes | translucent |
|---|---|---|---|
| `translate: [20, 20]` | 571 / 0 / 1 | 935 / 206 / 41 | 7,998 / 45 / 23 |
| `[20.5, 20.5]` | 1,364 / 1,201 / 134 | 1,183 / 695 / 170 | 8,241 / 605 / 82 |
| `[20.25, 20.25]` | 1,359 / 1,157 / 210 | 1,148 / 658 / 94 | 8,241 / 576 / 49 |
| `[20.3, 20.7]` | 1,302 / 1,121 / 148 | 1,151 / 690 / 114 | 8,240 / 582 / 57 |
| `scale: 2` | 1,192 / 0 / 1 | 2,410 / 435 / 52 | 32,000 / 76 / 25 |
| `scale: 1.5` | 904 / 0 / 1 | 1,465 / 319 / 52 | 18,000 / 92 / 22 |
| `scale: 1.37` | 806 / 0 / 1 | 1,803 / 624 / 50 | 15,067 / 57 / 28 |
| `[20.4, 20.4]`, `scale: 0.8` | 896 / 753 / 128 | 854 / 550 / 132 | 5,313 / 476 / 70 |
| `[40, 40]`, `rotate: 7` | 550 / 0 / 1 | 1,152 / 453 / 58 | 8,245 / 134 / 25 |

Ratio 2 gave the whole-pixel numbers at `[20.5, 20.5]` (a whole device
pixel there) and the fractional pattern at `[20.25, 20.25]` and
`[20.3, 20.7]`: text 3,398 / 3,084 / 210 and 3,099 / 2,711 / 159.

One shape at a time, ratio 1, `translate: [20, 20]`, with a third arm, the
same nodes in `d.group({ isolate: true })`:

| Art | Inline against symbol | Isolated group against symbol |
|---|---|---|
| filled rectangle | 0 / 0 / 0 | 0 / 0 / 0 |
| rectangle, 1 px stroke | 188 / 4 / 31 | 4 / 4 / 31 |
| rectangle, 2 px stroke only | 0 / 0 / 0 | 0 / 0 / 0 |
| circle, radius 14 | 100 / 50 / 40 | 102 / 46 / 40 |
| diagonal line, 1.5 px | 182 / 122 / 41 | 182 / 122 / 41 |
| triangle | 45 / 30 / 32 | 30 / 30 / 32 |
| triangle, opacity 0.6 | 465 / 30 / 20 | 60 / 30 / 20 |
| rectangle, alpha 0.37 | 8,000 / 0 / 1 | 0 / 0 / 0 |
| circle, alpha 0.5 | 140 / 47 / 26 | 138 / 45 / 27 |

Reading (the agent's): three causes, all in `RENDERER.md` already and none
a bug.

1. A use's translation is rounded to whole device pixels (R7), and inline
   art keeps the fraction. This is the large one: at a fractional place
   most of the pixels text touches differ by more than 8 in 255. A symbol
   placed at `[20.3, 20.7]` is byte-identical to one at `[20, 21]`.
2. A flat symbol is drawn from triangles at four samples per pixel; inline
   shapes use area coverage (Edge coverage). Edges on the pixel grid match;
   slanted and curved ones differ by up to about 40 in 255 at whole pixels.
   An isolated group differs from the symbol in the same way, so the layer
   is not the cause.
3. A symbol composites as a layer: text and translucent fills differ by 1
   in 255 over their area. For the translucent rectangle an isolated
   group matches the symbol exactly, so this is the layer (text was not
   run in an isolated group).

Decision (the agent's): no renderer change. `docs/draw-symbols.md` now
has "The same art inline" with these amounts, the rebuilt-nodes warning
says a symbol is not pixel-identical and links there, and
`test/gpu/symbol-inline.gpu.test.ts` holds the three properties. Not
measured: brushed strokes and effects in a symbol against inline, the SVG
renderer, and the figure in the report itself (it is in a private
repository).

## 2026-12-17 · Using a recording as the animation clock

Agent experiment. Can a recorded track and a 60 Hz figure share one scrubber?
In headless Chrome, a Codapple drawing with a 196-second MP3 reached tick
960 on a paused seek to 16 s. After a seek during playback the media element
read 48.331 s at 2,899 completed ticks. After looping it read 0.212 s at
12 ticks. Switching tabs and returning gave 18.081 s at 1,084 ticks.
These are individual samples of the browser clocks, not measurements of
speaker or display latency. The runtime test also advances a fake media
clock during suspension and checks the resulting model against replay.

Kept the recording as the pacing source for soundtrack figures in
`src/browser/runtime/playback.ts`. A long gap or loop uses silent timeline
replay. Ordinary figures retain the existing frame clock.

## 2026-12-17 · Union Yard, one block in three finishes

Agent experiment. Can a projected street keep a uniform pixel grid when the
same geometry also drives a vector drawing and a painting? I ran the scripted
inputs in `gallery/union-yard` on Metal at ratio 1. I counted distinct
RGBA values in the first three PNGs and checked all 98,304 aligned 3 × 3
blocks in each image for differences within the block.

| Golden hour, sawtooth roof | Colors | Blocks with more than one color |
| --- | ---: | ---: |
| Pixel | 30 | 0 |
| Projection | 5,898 | 16,955 |
| Gouache | 77,802 | 98,304 |

This tests the exported 1152 × 768 images. A browser can resample them to fit
its window. Pixel draws at 384 × 256 with evenly spaced rectangular panes and
expands the pixels before handing them to Dapple. Gouache uses seeded strokes
and restores thin details from the original shapes. The color counts include
antialiasing and paint grain. They do not measure legibility. I kept both
passes local to the figure in `gallery/union-yard/surface-tea.ts` so the
comparison can guide any later library changes.

## 2026-12-17 · Union Yard in motion

Agent experiment. Does rounding the projected truck position once reduce
changes inside a rolling wheel? In the Metal snapshots from
`gallery/union-yard/inputs.json`, I sampled one pixel from each 3 × 3 block
in the 10 × 10 art-pixel region starting at (131, 153). I compared input
19 at rest with inputs 14 and 22 half a unit along the road, shifting the
sample area right by one pixel to follow the rounded displacement. With
one translation for the truck, 1 of 100 samples changed. Redrawing each
edge at the fractional position changed 24. The region includes background
around the rim. At two units both modes changed zero samples. I kept both
choices for comparison. The windows now share a sloping sill, replacing
the screen-aligned rectangles in the earlier experiment.

## 2026-12-17 · Union Yard between pixels

Agent experiment. In the default Pixel scene, advance position from 0
to 2 in steps of 0.125. On Metal at ratio 1, Stepped changed the image on
3 of 16 advances. A first attempt to translate a Dapple symbol changed
9 of 16 because the renderer rounds placements to device pixels. Smooth
changed all 16 by blending coverage at the edges of the enlarged cells
inside a stationary strip. The truck and its shadow share the same offset.

I kept the change local to `gallery/union-yard/surface-tea.ts`. Limiting
sampling to each moving layer’s bounds left the 40-input run byte-identical.
Two 2.2 s samples of the local viewer in headless Chrome at 1360 × 890
gave median animation callback intervals of 23.8 ms before this optimization
and 16.8 ms after. These are individual callback samples, not display timing.

## 2026-12-17 · Compositing Union Yard's moving layers

Agent experiment. In the local viewer I recorded two 2.1 s Chrome screencasts
at 1360 × 890 with quality 93 JPEGs, starting the default drive from rest.
For consecutive frames I summed absolute red-channel differences in a
340 × 266 crop at (320, 535), divided by 1,000 and rounded. I omitted
the first four pairs for startup. The old Smooth view gave a median of
153 and a maximum of 262 over 122 pairs. With the truck and its lighting
on separately translated layers I got 165 and 170 over 123 pairs. This
measures variation in the captured image, not distance traveled or
physical display pacing. I kept the compositor path in the local viewer
in `gallery/union-yard/drive.ts`. Scripted headless draws still use the
fixed strip and coverage calculation for individual positions.

The following character and lighting measurements use local studies.
Commands and files under experiments/ require a separate local workspace.
Paths marked local are relative to that workspace. Skip those commands
in a fresh clone.
The reusable helpers and their tests live in this repository.

## 2026-12-17 · Walking from recordings

Agent experiment in the local figure study. How much does restoring individual
step intervals help a repeated average stride follow a recorded walk? For two
CMU passes I measured the root-relative 3D position error at both ankles and
both wrists, before fitting the figure. Each cell gives ankle / wrist RMS
distance as a percentage of leg length, over all frames, both sides pooled.

| CMU pass, zero-based inclusive frames | Fixed average | Same poses, recorded timing | Cubic interpolation at four source poses per second |
| --- | ---: | ---: | ---: |
| 91_29 normal, 403–1032 | 10.8 / 8.3 | 4.7 / 6.5 | 3.5 / 1.7 |
| 91_24 acted hurt leg, 2768–3358 | 14.1 / 9.9 | 6.7 / 7.3 | 3.9 / 1.7 |

The timing landmarks are alternating peaks in ankle separation. All methods
use information from the evaluated pass. The measurements describe reconstruction
error, with no inference about perceived naturalness or generalization. I kept
all three for visual comparison. Run the checks (local figure-study/verify-capture.js)
after fetching the takes (local figure-study/README.md).

## 2026-12-17 — Heading through a walking corner

I compared three continuous bends in the same 100STYLE Neutral_FW recording
in the corner study (local figure-study/corner.html). I chose the
windows and measured horizontal head heading minus pelvis heading, signed
toward the turn and averaged over all frames. The tighter left (1640–1940)
averaged 3.1°, the sweeping left (5305–5545) 14.5°, and the sweeping right
(4205–4445) 13.1°. These are angular differences for one performer, sensitive
to where the excerpts start and end. They do not establish a time delay
or a general rule about corner radius. I kept all three for comparison.
Run the checks (local figure-study/verify-corner.js) from the study directory.

## 2026-12-17 — Timing and spacing in a drawn reaction

I used News from home (local figure-study/reactions.html) to vary
one control at a time in an authored recoil. With an eight-frame attack
from frame 25 to 33, the early and late spacing curves put the head pivot
15.89 drawing pixels above and 2.31 below its reading position at frame 29.
Both peak at 7.28 pixels per frame vertically, on frames 27 and 32.
Changing the attack from twelve frames to two at neutral spacing raised
that peak from 2.31 to 9.31. These are differences of adjacent positions
at 24 fps. I kept a synchronized pose strip and the full curves because a
peak alone misses the spacing change. No viewer judgments were measured.
Reproduce with the checks (local figure-study/verify-seaside.js).

## 2026-12-18 — Recorded walks and an authored gesture in Dapple

I tested whether the Promenade (local promenade/README.md) could
use small pose tracks in place of Three.js at playback. At 480 phases
per cycle I compared the 18 joint positions from the offline cycle sampler
to the linear interpolation of 40 integer-millimeter samples. The three
tracks occupy 31,325 bytes of TypeScript together. Root mean square position
errors in millimeters were 0.682 forward, 0.579 backward and 0.628 for the
weary walk. The largest single error was 8.230 mm. I kept the compact tracks.
These numbers compare against the already extracted loops, before foot
placement, projection and drawing. They say nothing about fidelity to the
whole original recording.

In the starting view the wave disappeared into the head in silhouette.
Moving the target outward separated the shapes, but a straight wrist path
passed close to the shoulder and the elbow jumped 274.9 mm between adjacent
60 Hz frames. I kept a forward arc and adjusted the target. The biggest
elbow step during the two seconds at rest became 48.1 mm. Across twenty
start times per direction it reached 67.9 mm walking forward and 60.6 mm
backward. Reproduce with the checks (local promenade/verify.mjs)
and the capture option in the study README.

## 2026-12-18 — A pixel courier on Tide Road

I tried the Promenade walk at 36 drawing pixels per meter in a 432 × 240
side view. A dynamic full-screen pixel symbol triggered the cache warning
at tick 32 after 33 distinct draws. I kept static scenery strips as pixel
symbols and grouped horizontal runs of moving pixels into paths by color.
The 271-tick replay (local tide-road/inputs.json) then finished
without warnings. I inspected twelve poses four ticks apart through a stride
and enlarged the face during the turn. I replaced the procedural face
with three authored pixel views (local tide-road/portrait-tea.ts).
Checks (local tide-road/verify.mjs) cover mirrored views, the two
paces, jump height and landing, and drawing across a scenery strip edge.

## 2026-12-18 — Reusing a stride and checking the planted foot

I moved the three aligned walks into a [material collection](src/core/movements.ts)
and the Tide Road raster operations into [pixel helpers](src/core/pixel-pen.ts).
Before changing the controller, the 18 Tide Road and 20 Promenade snapshots
were byte-identical to the prior runs. Against the source cycles, the
40-sample tracks had root mean square position errors of 0.682 mm forward,
0.579 mm backward and 0.628 mm weary.

The inspector (local figure-study/inspector.js) compares a source pose,
an upper-body mix and a cut-paper bird at eight headings. In the separate
floor check, at half right steering and full forward drive, the largest
horizontal ankle displacement during a support interval was 167.1 mm.
I aimed the late swing toward the midpoint of the upcoming support arc and
adjusted the reach limit. The same three seconds after one second of warmup
measured 0.0 mm at 60 Hz. Across nine fixed steering values in both directions
the [regression](test/exports/body.test.ts) bounds drift below 1 mm and ankle
travel per tick below 65 mm after warmup. This covers steady steering.
Sudden reversals, changing targets and the illustrated soles require separate
inspection. I rendered the two studies again after changing foot placement.

## 2026-12-18 — One surface across the hips

I built a standalone study (local figure-study/drape.js) in Three.js.
Both thighs share seven inner vertices between the front and back of a
32-vertex pelvis ring. I inspected a weight shift, a high step and a
captured walk in Chrome. The first cloak intersected the seat on a high
step. I added a clearance bound behind the pelvis and checked the rear
view again. A Tide Road frame served as a test print on the cloak grid.
The raised thigh still crowds the inner fold. This tests procedural
deformation and delayed motion, with no physical cloth simulation.

## 2026-12-18 — Flat color and joint contours

I compared flat garment colors with shaded surfaces in the hip study.
I replaced the separate arm pieces with a continuous sweep, dropped the
trouser bridge, and added five smoothing passes to the hip and leg grid.
In Chrome I checked the weight shift, high step from both sides of the
pelvis, and the walking profile. Flat color hides shading seams, but a
raised knee can disappear against the other leg in a three-quarter view.

## 2026-12-18 — The hip at 1.15 seconds and the courier hem

I reproduced a break in the trouser outline in Weight shift at 1.15 seconds.
I smoothed the outside vertex rows lengthwise from the waist to the thigh
and compared the same time in Weight shift, High step and Walk in Chrome.
The indentation softened while the inner leg seam stayed in place.
In Tide Road the coat previously reached 12 pixels forward at full profile
regardless of stride. Both knees now determine the hem before pixel rounding.
I compared both directions and the raised knee in the 271-tick replay.

## 2026-12-18 — A continuous full figure

I extended the hip study (local figure-study/whole-body.js) through
the torso and shoulders, wrists, neck and feet. A raised arm initially
twisted at the shoulder. Rotating the shoulder opening's reference axes
toward the upper arm gave a smoother overhead contour. I inspected the
crouch, intermediate lift and overhead pose in Chrome, including an upper
body close-up. Each variant uses 4,246 body vertices and 8,488 triangles.
The mesh check (local figure-study/verify-whole.mjs) found paired
edges with opposite winding and finite positions and normals at 60 phases
of each of four motions per variant. It does not detect self-intersection.

## 2026-12-18 — Coat and reaching shoulders

In the whole figure (local figure-study/whole-body.js) I carried the
upper rib cage forward with the reaching shoulders. I checked the crouch
at 1.60 seconds in Chrome. The first coat allowed the raised knee to pierce
the front panel. I attached the hem panels to the waist vertices, rolled
each panel around its thigh and added local clearance. I checked the
crouch, overhead reach and high step again. The front can still bunch
where the legs separate. The coat uses pose-driven geometry.

## 2026-12-18 — Headland, a 3D performance painted by Dapple

I sampled the coat study into 5,651 vertices and 10,759 triangles with
a shared index order. Headland (local headland/README.md) uses
Dapple to interpolate, project, resolve visibility and paint. The first
pass lost the near sleeve against the coat. Separating the sleeve ink
made the gesture readable from more angles. A repeated hatch triggered
a cost warning. Recording the lines as symbols removed it. The final
126-tick Metal run produced nine snapshots without warnings. I inspected
the interactive SVG fallback in headless Chrome on desktop and mobile
layouts and corrected fractional values rejected by whole-step controls.

On this machine three 60-pose Node runs of interpolation, projection and
path construction averaged 11.92, 10.94 and 10.87 milliseconds per pose,
excluding Dapple drawing and browser work. The contour checks cover all
512 occupancies of a three-by-three grid, holes, diagonal contact and a
front-to-back visibility change. Thin features remain sensitive to the
sampling grid.

## 2026-12-18 — Reinterpreting Headland after projection

I tested how far the study (local headland/README.md) could simplify
the visible shapes while keeping the captured motion. I kept an A/B switch
in the figure. Across all 24 walk samples at 62 degrees in Woodcut, the
combined outline and region paths went from 51,643 quadratic segments to
14,438. That includes removing the projected head and merging tones. It
excludes the separately drawn portrait and says nothing about frame rate.

In left stance samples 3 through 10 the original heel and toe sole vertices
were 39–47 mm above and 5–11 mm below the ground respectively. The second
shoe construction put both at zero throughout that interval. I checked
13 Metal snapshots of the two actions and the paused switch in Chrome.
A separate 22-image side view caught the swinging foot turning end-on.
I limited the bearing as the toe passes under the ankle and checked that
sequence again. These adjustments assume a forward walk in this coat.

## 2026-12-18 — Headland on a pixel grid

I tested whether the same projected figure would read at 240 by 152 with
four screen pixels per cell on each axis. The pixel treatment (local headland/pixel-tea.ts)
chooses a material from 16 samples per cell and paints from a palette for
that material. I kept a custom small portrait and a separate button rule
after inspecting the profile and front views. The 100-tick Metal run
produced 14 snapshots across Walk and Reach. The smallest features can
still change by a whole cell during a turn.

## 2026-12-18 — Headland at sprite scale

I kept the 240 by 152 coast and reduced the traveler to about 40 pixels
tall. The first 14 snapshots showed the two trouser legs merging during
the stride. I retained the source leg panels through projection and gave
the far leg a darker color. I checked another 14 snapshots over 100 ticks,
including a full scene and enlarged views. The silhouette now reads more
clearly in profile. Overlapping hands are still coarse during Reach.

## 2026-12-18 — Moving between gaits on Headland

I phase-aligned an exaggerated 100STYLE Neutral_FR run with the existing
walk, then added a pair of authored braking poses and a weight transfer
into rest. The controller (local headland/pace-tea.ts) changes
cadence and pose together. In a Node sweep I requested Stop at each of
540 positions in the nine-second sequence. All reached rest within 69
ticks, including the delay to the next landing. This checks controller
state, not foot slip. A 540-tick Metal run produced 37 images and a
repeated-path performance advisory. I kept the sprite paths dynamic, with
the larger background already cached. I also checked manual Run and Stop
and scrubbing into the brake pose in Chrome.

## 2026-12-18 — A lighter stop at walking pace

I weighted the braking pose by the square of the run blend and reduced
the walking settle from 29 to 20 ticks. Stop reached rest from all 540
sequence positions, with no braking crouch at zero run weight. Compared
with the prior Metal render, frames 250, 255, 259, 266 and 279 of the
running stop were byte-identical. The walking stop at frame 450 stayed
upright and the trailing foot came forward by frame 460.

## 2026-12-18 — Breakwater, a fixed camera platform playground

I baked 28 small frames from Headland and used the same Dapple pixel pen
and movement simulation in two browser previews. In local headless Chrome,
the SVG page averaged about 22 animation callbacks per second during a
keyboard and screenshot probe. Direct ImageData painting averaged about 60
under the same probe. These are short local samples including screenshot
overhead. I kept the canvas page (local breakwater/README.md) for play
and the figure for scripted captures. The 156-tick run returned 26 images
and a repeated-path advisory in the figure. The controller checks include
a route through all seven pickups, respawning, jumping just before and
after contact, dash distance and reversal. Touch was checked by emulation.

## 2026-12-18 — Breakwater starts, catches and jumps

I replaced the direct switches between standing, running and three jump
poses with 35 clips (444 baked frames). The jump uses the same mesh and
coat throughout. I checked strips of the first steps, launch, flight,
touchdown and brake. Top speed is unchanged. The ramp to full speed takes
eight ticks and coasting to a stop from full speed takes seven. I tested
interruptions on the first 36 movement ticks with a release, short hop
and held jump. The seven-star route still passes. A 156-tick render had
the same repeated-path advisory. The canvas page averaged 59.8 animation
callbacks per second during the local headless Chrome keyboard probe.
The standalone page grew from about 65 to 796 KiB.

## 2026-12-18 — Timing a leap against predicted contact

I replaced the six-tick proximity check with a forecast of the first
platform crossing under continued input. The leap uses elapsed time and
prepares to land in the last 15 ticks. In the edge test in Breakwater's
verification script (local breakwater/verify.mjs), steering on
tick 26 changed the estimate from ten ticks to the first raised pier to
18 ticks to the bottom deck. The pose relaxed by one frame. I checked
contact time, position and platform against the controller, viewed the
one-third-speed overlay in Chrome and inspected Dapple snapshots. The
existing repeated-path advisory remained in the 156-tick run.

## 2026-12-18 — Gathering the legs through the leap

I replaced wide ankle targets with coordinated thigh, shin and arm angles.
The baker now samples 37 flight poses per leading leg. The controller uses
the predicted airtime to spread the gathering motion over the ascent and
reserves the last 15 ticks for extension. I compared 48 frames each before
and after, from standing and running starts. Short, intermediate and full
standing jumps traversed the tuck and reached frame 36 before contact.
The 156-tick Dapple check retained its repeated-path advisory. Where the
legs overlap in profile the two boots can read as one at sprite scale.

## 2026-12-18 — From a Three.js pose to visible inks

Can we keep Three.js in the workshop and share the projection between
path and pixel figures? I split the depth-resolved grid out of
`projectSilhouette` as `projectInks` in `src/core/silhouette.ts`. Headland
and the Breakwater baker now read the grid directly. Regenerating both
files preserved their hashes, including all 474 sprite frames in 35 clips.
The esbuild input lists for the two previews contained 258 and 16 files
respectively, with zero Three.js modules in either.

I also tested a separate CPU mesh adapter with a skinned quad and a
morph target. The first six-view sheet showed speckles across the hair
and hem. Disabling diagnostic meshes before export cleared them. Keep
the adapter in `experiments/figure-study/three-mesh.mjs`. It transfers
posed geometry and selected groups. Shader effects stay in the inspector.

I moved the leap timing into `landingFrame` in `src/core/landing.ts`.
The two traces in `experiments/character-review.mjs` agree until steering
changes at tick 26. Forecast time increases from 10 to 18 ticks and the
pose backs up one frame. The two landings occur at ticks 35 and 44.
The 100-tick Headland sprite render ran cleanly. The 156-tick Breakwater
run still warns about repeated drawing at tick 30. See the
[character guide](for-agents/character-animation.md) for reproduction.

## 2026-12-18 — Mr Quill on the stairs

I separated the house into `experiments/wick-lane` for local work, keeping
Busy Square intact. The route still follows a diagonal. Each flight now
defines twelve treads shared by the drawing and the alternating foot
targets. The free foot clears the riser early going up and drops late
going down. Dapple's reach solver supplies knee and elbow bends. The
hand slides along a rail. The step sequence is planned from the route.

Across 2,304 samples on three flights in both directions,
`node --import tsx experiments/wick-lane/verify.mjs` found zero error in
the planted foot targets and checked rail alignment and ankle reach.
This measures the interior of each step, excluding entry and exit.

The first 3× replay exceeded the symbol cache limit. Cropping the set
and omitting the wash in the replay removed that warning. The 676-tick
script checks both directions, replay exit and a knock on the door.
The full scene still has a repeated-drawing advisory. The slippers
overlap in profile, particularly on descent.

## 2026-12-18 — Breakfast at Wick Lane

I reduced level travel from 240 to 220 pixels per second, extended the
step from 16 to 24 pixels and eased the ends of travel. Quill's day grew
from 80 to 86 seconds. Breakfast now lasts about 4.5 seconds. A common
meal phase drives hand, food, gaze and posture. The first version lifted
toast across his spectacles. I lowered it and checked nine frames in the
323-tick breakfast replay. The 676-tick stair and door script still has a
repeated-drawing advisory in the full house. The two replays now use
the routine's stop times. Press B or S in the standalone figure.

## 2026-12-18 — Arthur Quill, contact and assembly

For 12 Wick Lane I chose Arthur as Mr Quill's first name. I moved his
eating hand to the pocket side and reused the reach drawing for a flannel,
a brush and a hammer. The workshop now shows finishing a birdhouse.
The tilted roof, nail and hammer share one phase relative to the work
stop. The first pass took the tool across his spectacles, so I shortened
the swing. The postman uses the same body and gait with a separate head,
uniform and bag.

The locomotive faced against the tangent. I changed the facing and spaced
the coaches by distance on the oval. The local verifier samples 1,000
track positions, checks coach order on both straights and tests the
hammer face against the nail at all three strikes. The 924-tick detail
script and 676-tick house script each retained a repeated-drawing
advisory. Inspect the close-ups with B, S, W, H, P, F and T.

## 2026-12-18 — Arthur at breakfast, three treatments

I chose six moments from Arthur's meal in 12 Wick Lane. I rendered the
actor and chair on a 3 by 2 grid and the kitchen separately. I used the
grid to generate a four-view character sheet, then provided both sheets
for a colored pencil redraw. For a screen print treatment I gave the
image model only the pose grid and individual directions for the acting.
Style and direction changed together, so this comparison cannot isolate
the effect of a character sheet.

The pencil chair's rear foot measured x=103 in all six 512-pixel cells.
The print foot measured 120, 101, 128, 120, 101, 128. Pinning the bottom
five rows of that foot fixes translation but leaves changes in the chair
back. I separated the free toast by connected component in the first
and last cells and placed it on the plate. While held it stays part of
the hand drawing. The print has the strongest head tilt and cheek
movement. Neither redraw supplies the missing motion between poses.

Local study in experiments/arthur. Run bash experiments/arthur/source.sh
from the root to refresh the guide and kitchen, then node --import tsx
experiments/arthur/build.mjs with the local model.png, pencil.png and
print.png to rebuild experiments/figure-study/arthur.html. I checked
all eighteen composites in Chrome. The six holds use my own timing.

## 2026-12-18 — A guest for breakfast

I took Arthur's print sheet into an 18-second standalone scene. Two
more six-pose sheets used the print as the sole visual reference, one
for entering and sitting, one for reacting to a robin. I drew the room,
bird, tea steam, crumb and empty chair in Canvas 2D. The original six
breakfast poses still come from the redraw of Dapple's meal guide.
The rear chair foot in the reaction sheet ranged from x=99 to 127
in a 512-pixel cell. I kept the same registration procedure.

Showing one walking drawing per quarter cycle made the entrance advance
in 97-pixel jumps. I kept three printed torso and arm exposures, clipped
at their own hems, and solved knees from hips and planted slippers at
24 exposures per second. The change to the seated pose is still abrupt.
I checked frames in headless Chrome, including the sit, bite, suspicious
look and peck. Moving the robin left on the sill separated it from the
teapot. The chair back still changes with the seated drawings.

Build locally with node --import tsx experiments/arthur/build.mjs --short
using print.png, walk.png and guest.png in experiments/arthur. The result
is experiments/figure-study/breakfast.html. A URL fragment such as #12.91
opens the scene paused at that second. No changes to the house figure.

## 2026-12-18 — Programmable Arthur

I redrew Arthur in Canvas 2D using the screen prints as visual references.
The local build uses node experiments/arthur/rig-build.mjs and writes
experiments/figure-study/arthur-motion.html. It shares the breakfast
camera, kitchen and bird. It needs no image sheets. The character lives
in experiments/arthur/arthur.js.

I tied the slippers to world positions, bent the knees and elbows from
their endpoints, and used the moving mouth to position the bite. The
pupils follow the food and then the robin with 55 ms of anticipation.
The first pass crossed the ankles and obscured the face during the offer.
I swapped the seated foot targets and lowered both the hand and the
robin's perch by 45 scene units. Chrome checks included three pointer
targets and frames across the 18-second scene. At extreme reaches the
arms can stretch and cover the face. The drawing assumes a right-facing
three-quarter view. This is a scene-specific rig.

## 2026-12-18 — Arthur back in the house

I translated the print study's face shapes to Dapple paths in the local
12 Wick Lane figure. The head shares the house expression and blink
clock across the portrait, sleep, stairs, meals and work. The existing
distance-based gait and contact targets remain in charge. I added elbow
bends, a pitched cardigan, fingers and slipper shapes, adapted the
postman's uniform and face, and changed the kitchen and workshop inks.
The first kitchen pass put the toaster on Arthur's head in projection.
Moving it right cleared his hair.

I replaced the static watercolor wash with a variant of the print shader
from docs/print-styles.md. The first shader made the night sky look snowy.
I reduced the wear and reused the speck sample for the paper grain.
The 924-tick detail run and 676-tick stairs and house run each reported
a repeated-drawing advisory. I reran the latter after the grain adjustment
and checked the full house and B close-up in Chrome. The local verifier
reported zero planted-foot target error across 2,304 poses, and passed
the three hammer contacts and train checks. Those are target checks.
The separate short retains the robin sequence and free toast control.

## 2026-12-18 — Objects across Arthur's day

I redrew household and garden props at the scale of the whole house.
The first blossom canopy hid the forks, so I reduced the clusters and
left more sky between them. The laundry machine now lifts and drops
colored folds. Garments appear individually on the line. The screen
of the sitting-room television shows a miniature train. I kept the
existing machine interaction and added a test sequence in
experiments/wick-lane/day.json for points across the 86-second day.

The 5,160-tick run exposed the arms reaching past the newspaper and
basket. I gave the hands shared grip targets, added a fern under the
watering can, and checked those revisions at ten-tick intervals in a
temporary accelerated copy. Hanging clothes are timed to the arm
motion but do not have continuous hand-to-peg contact. I also ran
the 924-tick detail sequence and a 96-tick washer click test. Each
reported a repeated-drawing advisory. Chrome showed 59.9 frames/s
at the house check and 60 at breakfast. These are spot readings.

## 2026-12-18 — Wick Lane grips and print

I replaced the newspaper and basket hand offsets with named points under
the props’ drawing transforms and moved the print shader into the light
preset. All 27 PNGs from a 516-tick run at ten times the story speed
matched the earlier sample byte for byte. I checked the two grips in
crops at ticks 147 and 228. The repeated-drawing advisory remains.
This checks preservation of the sampled poses. It leaves contact between
samples untested.

### Future exploration — botanical drawing

On 18 December 2026 the owner asked, “Put botanical stuff in as a future
exploration for us to do.” I propose drawing the same backyard tree in
winter and summer, then a second species at the same size. Can we tell
them apart by branch angles, taper and gaps in the crown? Try wind on
the same branch structure before deciding what to share across figures.

## 2026-12-18 — What does an inspection add to the picture?

I used the stairs in 12 Wick Lane to test one constraint. Arthur’s
palm should stay on the rail. Run
`node --import tsx experiments/wick-lane/inspect.mjs` from the repo root.
It makes three temporary copies, renders each in turn and writes a local
comparison page in experiments/figure-study. Each run reported a
repeated-drawing advisory. The original figure stays untouched.

A was the original. In B I hid the palm with zero opacity. In C I let
the body bob carry the grip vertically. I compared the same six replay
ticks from 102 to 122, at intervals of four. Three independent agent
reviewers each got one sheet, without the answer key.

- Fixed crop. The reviewer saw B’s missing hand and left A and C alone.
- Crop following the rail at the palm’s x. The reviewer saw B and a
  slight shift in C, with no obvious loss of contact.
- Same moving crop plus signed perpendicular distance from the transformed
  palm origin to the line. The reviewer saw B even though the numbers
  read zero, and identified C’s largest sampled drift at tick 114,
  2.02 replay pixels, about 0.67 at the full house scale.

My reading is that the measurement localized a known error too small
to make the action look broken. This was one reviewer per condition
on one step, with no test of playback. Following the rail at the hand’s
x cannot tell us about slip along the rail. The probe replays the
drawing calls with a partial stand-in for the drawing tools. It knows
this particular rail and palm by stroke width, position and rotation.
It ignores visibility and can disagree with the renderer.

I would keep ordinary renders and crops as the default. If there’s a
specific promise about the motion, measure it between independently
placed features and show the matching pixels. For a long sequence the
useful next step would be selecting the worst moment and its neighbors
for review. A general inspection command can wait.

## 2026-12-18 — D4a Windward

Can one gust read differently on a dress, flag and two hat ribbons at
several drawing scales? I built a standalone Canvas 2D study with a
fixed-step model (local figure-study/wind-motion.js) and
three drawing treatments plus a thread view (local figure-study/wind.js).
From the repo root run `node experiments/figure-study/build-wind.mjs`,
open Windward (local figure-study/wind.html), choose Calm, let it
settle, send a gust and pause. Change styles without advancing the pose.

All three loads use damped bending and twisting angles along fixed-length
chains at 120 steps per second. The dress hangs from 41 points, with a
limit on the upwind angle for the stationary legs. The flag has a fixed
hoist and a moving top edge. The lower surface is an authored deformation.
The swallow and skirt border use coordinates on the moving fabric.
There is no self-contact, collision with moving legs or constraint on
the distance between neighboring dress strips.

The first skirt spread like a fan. I varied the phase of out-of-plane
bends across the pleats and increased the strand count from 17 to 41.
The ribbons first lost width in calm air. Offsetting across the direction
of travel kept them visible. At 120 × 65 I removed the tiny flower marks
and placed the eye and mouth explicitly after palette reduction.
I inspected Chrome snapshots in calm and gust conditions, including
the silhouette, threads and two small grids. A calm flag compresses
the emblem dramatically. Small stripes still break up at the lowest scale.

`node experiments/figure-study/verify-wind.mjs` sampled 3,000 steps of
changing wind, calm, steady wind and two added gusts. Maximum absolute
dress link length error was below 5e-14 scene units. No sampled cell
reversed the sign of its first projected triangle. The free outer hem
ranged from x = 388.55 to 462.90. These checks say nothing about fabric
stretch across the rows or visual quality between samples.

I kept this local. The next comparison is a moving knee under the same
hem, using an identical gust and camera for both contact methods.

## 2026-12-18 — D4a Windward in a lull and a gust

I changed the hanging flag from translated vertical strips to five
overlapping folds radiating from the upper pin. I clipped the design to
each fold. In wind the folds open onto the existing fluttering surface.
The resting fly corner now hangs one diagonal length from the pin.
The dress’s leading edge follows the stationary leg with a small fabric
allowance. Spreading the correction over the pleats initially inverted
207 sampled triangles. Blending in a taut fan under pressure removed
those inversions in the 3,000-step check.

Run `node experiments/figure-study/verify-wind.mjs`. With the gust at
step 1900 the front edge at 1990 tracked the leg with 1.5 scene units of
clearance within 0.001 below the waistband. The same check found over
30 units of clearance near the knee in calm air. This tests a fixed
leg profile. A moving leg and self-contact remain open.

I sampled the illustration without smoothing before reducing the palette,
then scaled the grid directly to device pixels with smoothing disabled.
I checked calm, falling wind, peak wind and the pixel view in Chrome.
Thin details like gulls needed explicit pixel marks. The 240 by 130
view had distinct square edges. Narrow highlights can still flicker.

## 2026-12-18 — D4a Seeing the contact profile

I added Body study to Windward (local figure-study/wind.html)
to compare the original drawing with the skirt hidden, a transparent
skirt with its leading edge and the solver profile, and the full drawing.
The legs start at y = 319 and 322. The belt ends near y = 252. The
front contact curve bridges that blank region and changes direction at
y = 384, about 70 units above the sole. The pressure can carry that
corner into the silhouette. The figure has no complete underlying pelvis.
I left the pose and motion unchanged. I checked calm and gust frames in
Chrome and toggled back to the same paused drawing with identical pixels.

## 2026-12-18 — D4a Forward knee

I redrew both legs under Windward’s skirt, joined them to the waist
with fitted shorts and moved the near knee from y = 384 to 346. Its
leading edge now lies about 12 scene units ahead of the line from hip
to ankle. The painter and the solver use the same near-leg contour.
The rear leg is still painted separately. This is a fixed side pose.

In the 3,000-step Windward check the old calm clearance at link 16 fell
from over 30 to 19.73 with the knee farther forward. I changed the
release check to cover the knee and hem separately. At rest the measured
gaps were 6.37 and 33.44. During the test gust both were 1.50. The
link-length and orientation checks passed. I checked the body study in
Chrome in calm and gust poses, including the silhouette and pixel view.

## 2026-12-18 — D4b Clothes around a moving leg

I used the forward 100STYLE stride from the movement helpers for
Walking dress (local figure-study/README.md).
One side view drives a free skirt, the same cut with contact, and fitted
trousers. I used the minimum projected width of the body as a constraint.
The skirt spans both legs. Each trouser leg spans one. The boots contain
the shins and tucked cuffs and turn around the same ankle as the feet.
The body drives the garment in one direction. It can enlarge the cut.
The garment cannot restrict the stride.

In the geometry check (local figure-study/verify-cloth.mjs) over
810 steps at 120 Hz, including two gusts, the free skirt crossed a leg
profile on 740 steps. Minimum horizontal gaps in scene units were 2.00
for the fitted skirt boundaries, 2.61 for trousers and 2.00 for shafts.
These checks cover piecewise-linear sections over shared heights.
The curved hem, foot rotation and final pixel coverage need separate review.

My first color scan picked up skin in 48 of 162 poses, including the
swinging hand. I changed the browser check (local figure-study/verify-coverage.mjs)
to give the leg skin a unique test color. In calm air the uncovered
control showed the color in all 162 poses. The fitted trousers including
boots showed it in zero, the covered upper part of the skirt in zero,
and the same region with contact off in 68. The cropped region, color
threshold and absence of wind explain why these counts answer a
different question from the geometry check. I also checked the displayed
drawings in Chrome. This does not establish coverage for every scale,
angle, antialiased edge or garment opening.

I kept [coverRows and fabricPoint](src/core/fabric.ts) in the geometry
helpers. The manual's knee and badge snippet rendered in Dapple without
warnings. Fit after motion and retain the extra width briefly on release.
The actual character, cut, visibility order and boot shape stay local.

## 2026-12-18 — D4c Wind across a clothesline

I reused the moving surface coordinates for Wash Day (local figure-study/wash-line.js).
The towel and shirt have two pins each. Each sock has one. A delayed
gust travels along the rope. Neighboring strips originally swung the
sock heels too far apart or pinched them together. I shared one swing
across each sock’s width and kept separate loads on the larger pieces.
The same 810 steps held all six attachment points fixed on the rope.
The largest difference in segment lengths within one column was below
1.1e-13 scene units. I checked Chrome frames in calm, gust and falling
wind, including the pixel treatment. This tests longitudinal length.
It leaves crosswise stretch, collisions between garments and tension
in the rope open.

## 2026-12-18 — D4d Geometric containment around a bend

The owner wrote on 18 December 2026, “clothes can also stretch, and stretching is a better failure mode than exposure”.

I used [successive pairs of disks](src/core/containment.ts) around a
folding arm, rolling ankle and lined hand. In The fitting room (local fit-study/README.md)
I used eight drawing units of added radius as a warning. At full bend
the sleeve took 13.1, the boot 12.9 and the mitt 9.0. The default
keeps the pose. A second pass shortens the bend and mirrors the drawing.

I rendered 302 ticks twice on the Dapple GPU renderer at 960 × 644,
changing only the covered paint from pink to green. With the outer
garments removed, the dependent pixel counts were 8,358, 9,290 and
12,650 in each row. In the first 120 ticks the original cuts leaked
in 89, 77 and 79 frames respectively. With three units of clearance
the fitted panels had zero changed pixels in all 120 frames and all
120 mirrored frames. At zero clearance the 61-frame sweep to full
bend showed up to 135, 92 and 248 changed edge pixels per garment.
The peak channel differences were 64, 63 and 65 out of 255.
This is consistent with antialiasing at coincident edges. Recheck
at the target scale. I kept the two-paint test in
[coverage.mjs](for-agents/coverage.mjs). It detects color contribution,
leaving excessive width and implausible stretching to visual review.

## 2026-12-18 — D4e Ease at the elbow

In Room to move (local sleeve-study/figure.ts) I compared an
uncovered arm, radial expansion and a separately shaped sleeve on the
same motion. The radial solution preserved coverage but looked inflated
at the joint. I kept a small opaque inner shell and drew an asymmetric
cut around it. As the arm bends, the underside can hang below the
forearm, then pull closer. The inner folds ride the approximate
intersection of the two inside edges, a distance of radius times
the tangent of half the bend angle from the elbow. This works for
the illustrated range. It would diverge as the arm folds completely.

The paired render check (local sleeve-study/verify.mjs) compares
covered paint for 181 frames. It switches to flat silhouettes with
minimum spare cloth on the return stroke. I kept this artistic treatment
local. It does not track fabric length or model friction.

### D4e follow-up — closing the inside of the elbow

At maximum flexion, the ridges on both sides of the sleeve kept
growing into the narrowing gap. I tapered their heights as the arm
closed, rotated the crease into the bend and let its secondary branch
shrink away. The upper contour also needed a vertical tangent where
it meets the fold. Its former control point could pass its endpoint
at full bend and leave a little ledge. Check ticks 65, 75, 82 and 90
for this transition. The timing is specific to this cut and pose range.

### D4e follow-up — keeping the elbow visible

Flattening the folds at contact lost the elbow. The visible edge of
the gap travels up the sleeve while the cloth still pulls into the crook
near the joint. I drew the crease between those two positions and let
the inside edges yield toward the covered arm at full flexion. Compare
the bare arm, silhouette and shaded views at tick 90. The hidden paint
test alone cannot distinguish these treatments. The stretch cue here
comes from the changing distance between two points in projection.

## 2026-12-18 — D5a Dialogue portraits

I compared six takes for Mara (local portrait-study/README.md)
across one generated gouache sheet, an articulated path drawing and a
hand-coded 60 × 60 sprite. The first angry ink mouth showed a broad
white arc that I read as a grin. I gave the clenched teeth a separate
angular drawing and split the upper and lower teeth with a dark line.
The laughing jaw needed more room under the open mouth. I kept the
brows independently replaceable to test how they affect the reading
of an unchanged mouth. The Dapple sequence captures each full take
and the intermediate eye and mouth combinations. Reader judgment of
the expressions and consistent identity is still open.

## 2026-12-18 — D5a The Night Watch

I gave Mara (local portrait-study/README.md) two
11-second encounters with the same first cue. I wanted a viewer to see
her try to hide amusement in one and hear something beyond the frame in
the other. The gaze moves at 0.84 seconds, then the head follows at 0.97.
The ink drawing uses continuous curves. The 60 × 60 version rounds them
and changes clusters. At the first review the pixel eyes could differ
by four rows during a tilt while the mouth stayed horizontal. I reduced
that angle and gave the mouth corners some of the same tilt.
I sampled 16 instants in each style and checked the browser presentation.
Whether the intention reads with dialogue hidden remains an open question.

### D5a follow-up — jaw silhouette and voiced replies

I separated the jaw from the same-colored neck with an angular edge
and a moving under-chin shadow. I rendered local synthetic dialogue
at 24 kHz, inspected 25 ms windows of energy and sign changes, and
hand-timed lip shapes against the replies. The closure before “blew”
falls about 0.64 seconds into the second reply in take one. The
ink and sprite painters share the cues (local portrait-study/speech-tea.ts).
I checked posed frames and exercised voiced playback, seeking, take
selection and the return to the first take in Chrome. This tests clock
behavior. The naturalness of the voices and perceived sync need a
listening review.

### D5a review — what survived the change of style

On 18 December 2026 the owner wrote, “Much better. The lip sync was decent (even if the voices weren't).”

I checked all 1,320 program frames for nonfinite numeric values in the
performance and rendered 12 selected frames per style (local portrait-study/closures.json)
at 360 × 360. At frames 407, 429, 463 and 1155 both painters showed a
closed seam with no exposed teeth. In the lamp reply, the ink half-width
and opening changed from 24 and 0 at frame 429 to 14 and 10 at 437.
The sprite kept the narrow release. Frames 1166 and 1170 differ slightly
in ink and read almost identically in pixels. The jaw shadow separates
the chin from the neck throughout these samples.

My conclusion is to reuse the separation of performance, speech and
drawing. Keep Mara's curves, proportions, expression thresholds and
voice recordings local. The two painters share one character and one
set of recordings. This leaves automatic alignment, delivery quality,
broad head turns and the legibility of subtle expressions at small size
open. The review procedure (local portrait-study/README.md)
names the frames and the files to change when retiming a line.

## 2026-12-18 — E1a Lamplight

I used two custom Dapple shaders in Lamplight (local light-study/README.md).
On the stone, authored veins stay fixed while facet normals respond to the
lamp. I separated the view through a glass sphere from the bright arc on
the table. The latter is an approximation. Soft shadows on every ray
initially exceeded the 256-iteration budget and tinted the glass green.
With nine shadow samples on primary hits and one on secondary hits the
17-input run completed without warnings. Clear at index 1 matched the
capture with glass removed.

In the second study, 530 nm light through a grating spaced 1,580 nm
apart predicts the first positive order at 19.6 degrees, near x = 582.
At y = 66, green exceeded 160 on pixels 572–591 with eight slits and
578–585 with twenty. I kept this as a demonstration of narrowing at a
fixed order. Display gain and approximate spectral colors limit intensity
comparisons. The controlled E1 comparison of painted stamps remains open.

## 2026-12-18 — E1 After hours

I compared three pixel treatments (local lamplit-pixels/README.md)
on the same 208 × 116 stamp. With the lamp on the right, the baked
pitcher highlight stayed on the left. The pool brightened the body and
handle together. The directional version moved the glint right while
the print stayed registered. The stone used a direction per facet.
The standing post can obscure the comparison, so the host lets the
viewer disable its shadow. The two moving approaches also differ in
glints, which limits attribution of the effect on glossy surfaces.

The nine headless captures at x = 32, 120 and 191 across three methods
and the facing map matched the shared pixel buffer byte for byte.
Chrome's canvas at x = 120 in C matched the Dapple capture across all
96,512 RGBA bytes. The comparison leaves display scaling and perceived
motion for visual review.

## 2026-12-18 · Moving light on pixel art

Which cues make a moving lamp reveal a shape? In a 208 × 116 scene,
a highlight painted directly on a pitcher stayed left when the lamp
moved right. A circular pool of light brightened the handle and body
together. Giving the pixels a facing let the glint cross the pitcher
while its printed motif stayed in place. The directional treatment also
changed the glint itself, so this comparison cannot isolate the effect
of facing alone. For angular stone, one direction per facet was enough
to make neighboring planes respond differently.

Can the same shape show different finishes? Five identical disks used
the same palette and relative lamp position, with no secondary light.
As a control, assigning copper to all five yielded byte-identical
41 × 41 RGBA crops in Chrome. This checks the comparison setup. Whether
a viewer recognizes the material is still a visual judgment.

To repeat the comparison in a new figure, paint a disk of radius 20
using a nine-color palette. For each pixel inside the disk, set
`step: 3` and `facing: [dx / 20, dy / 20]`, where dx and dy are offsets
from its center. Use the same 41 × 41 surface coordinates for each
sample, centered at [20, 20]. Sweep a lamp from [−23, −16] to [63, −16]
with reach 107 and power 1.42. Set `base: -1.15` and `dither: 0.43`.
To isolate the floor, set the lamp power to zero. With these settings,
the wax floor holds step 3 where the other finishes drop to step 2.
Keep the palette and light fixed when comparing these starting values.

| Finish | Diffuse | Shine | Sharpness | Transmission | Floor |
| --- | ---: | ---: | ---: | ---: | ---: |
| Wool | 0.65 | 0 | 12 | 0 | 0 |
| Copper | 0.31 | 1 | 8 | 0 | 0 |
| Glaze | 0.68 | 1 | 32 | 0 | 0 |
| Leaf | 0.58 | 0 | 12 | 0.65 | 0 |
| Wax | 0.46 | 0 | 12 | 0.53 | 3 |

The [pixel surface](docs/pixel-art.md#light-a-pixel-surface) applies
palette shading and the per-lamp `visibility(x, y)` you supply. The artist chooses the palette,
the shape of cast shadows and where to add a second lamp. A wax
floor preserves the candle's color. Lighting its neighbors requires
another lamp. The study assets are local and optional.

## 2026-12-18 — D4f The Return

Can a drawn sleeve enclose a spatially bent arm when the wrist comes
toward the viewer? The agent's prediction was that the outline would
flatten as the hand approached the shoulder on screen, even if the
cloth continued to cover the skin. The local Return study uses two links
of 178 and 163 units, a downward elbow guide and a rounded path through
the bend. The two sleeve cuts share the glove. The wider cut also changes
the underside, fold shadows and lag after the bird arrives.

At −24°, −9°, 0°, 12° and 25°, sample 97 poses at 12 Hz including
both ends of the eight-second loop. Rasterize each bare arm and both
sleeves into the same 520 × 368 grid. For each visible arm pixel, test
whether the corresponding clothed pixel is occupied. All 970 comparisons
had zero exposed pixels. Neither garment touched the grid boundary.
Maximum wrist error was below 0.000001 drawing units. The grid test
cannot detect interpenetration inside a covered outline or a bad drawing
of the hand. It excludes the torso and bird.

In the 4.75-second silhouette at 25°, the face and bird merged.
Keep the angle available to test staging. Coverage passed, while the
appearance of the folds and weight transfer awaits review. The bird is
an authored animation attached at the glove, not a landing simulation.
The local study uses original code-drawn art, Dapple reach and visible
inks. See [the research queue](research/depth.md#d4f) for the next test.

## 2026-12-18 · D4f wing fold

The owner on December 18, 2026 said “The wings shrinking into the falcon's body is freaky. Generally bad wing work. I feel like you aren't going to pull off wings without source material and study”.

Agent trial. Discard the shrinking open drawing over a static folded wing.
In the second approach in [Supplementary Video 1](https://pmc.ncbi.nlm.nih.gov/articles/PMC9259480/),
the Harris’ hawk continues balancing after contact. Study 9.25–11.1 s at
12 samples per second. Use the order of actions only. Use the [pigeon
wing study, Fig. 2](https://pmc.ncbi.nlm.nih.gov/articles/PMC5582118/)
for the arrangement of joints. Neither supplies measured falcon poses.

The local Return trial keeps three rigid links, nine primaries and eight
secondaries per side. At 120 Hz over eight seconds (961 poses), all
link and feather lengths stayed within 0.000001 drawing units of their
starting values. On each side the most distant projected primary tip
stayed at least 91 units from the shoulder. That test catches collapse
but cannot tell whether the feathers are visible or the wing looks right.
A 20-frame comparison exposed pointed stroke joins and a zigzag over
the elbow. Round the joins and span the bend with a continuous patch
of coverts. Keep the trial open for visual judgment.

## 2026-12-18 · D4f taper and flight timing

Agent follow-up in The Return. The wool sleeve widened again before the
gauntlet. Remove the local bulge, reduce the hanging allowance and taper
to a cuff with a 38-unit outer radius instead of 46. All 970 mask
comparisons still passed with no boundary clipping. The scarf now yields
under the projected chin and is painted behind it. Compare Touch and Turn.

Keep the 2.07 s landing. Compare the approach at 1.25 s with the flare at
1.86 s. A bank rolls out, the body rises after a downstroke and the
longest feathers respond to the recent change in hand angle. Continuous
tangents carry motion through intermediate poses. The 65 ms history and
bank angles are authored choices. The 961-pose geometry check still passed
with minimum projected reach above 91 units. The figure remains a profile
drawing and the stroke still needs visual judgment in motion.

## 2026-12-18 · D5b Night tide

Agent trial. A 12-second profile portrait tests whether anchored locks
can respond to a gust without stretching. Each path starts at a rotated
head landmark. Accumulate 72 equal steps with angles sampled at increasing
delays. Paint bands and thin flyaways along the resulting curves.

For 15 locks at wind settings 0, 0.5, 1 and 1.25, sample 721 times per
setting at 60 Hz including the endpoint. All roots matched their landmarks.
Maximum length error and endpoint loop mismatch were each below 0.000001
drawing units. These checks cover the steady wind cycle. A nine-frame
sheet showed locks crossing the shoulder in fixed layers and long ends
leaving the frame in calm air. Contact, gust dynamics and the quality of
the motion remain open. Original code-drawn artwork and timing.

## 2026-12-18 · D5b shared hair guides

On December 18, 2026 the owner wrote “There's some cool effects, but it's mostly like tentacles from her head.”

Agent trial. The original cap ended at a circular edge. Fifteen bands
had their own waves, widths and bright rims. Replace that construction
with nine guides starting along the hairline. Paint the silhouette and
highlights between guides. Apply a common traveling bend with less wind
underneath and vary the ends. The [references](research/credits.md#hair)
informed the grouping and wind exposure. This approximation does not
simulate friction, collisions or true wind occlusion.

Repeat the first length and loop checks at 721 times for four wind
settings. Maximum errors were below 0.000001 drawing units. Only guides
are measured. In the nine-frame sheet the separate cap edge disappeared.
A tight bend folded the outer color layer over the ear in calm air.
Distribute the turn over more of the outer guides. Compare the still and
windy poses at 2 s. Whether the moving mass reads as hair remains open.

## 2026-12-18 · D5b settled silhouette

Agent trial. At zero wind the guides still traveled backward, opening
a wedge of sky between hair and neck. Sample a separate resting curve
by distance for each guide, blending its angles into the wind response.
At six samples per second over the 12-second cycle, the settled silhouette
had no background pixels in the 85 by 85 patch starting at (715, 350).
The length and loop checks still passed. This checks a fixed region of
one portrait. It cannot detect hair passing through the shoulder or
establish how much volume looks natural.

## 2026-12-18 · D5b gust response

Agent trial. Separate the onset of wind from the traveling wave of
curvature. Start in still air and sample twelve frames from gust onset
through five seconds. With a large onset delay across the depth of the
hair, the outer layer stretched away from the inner guides. Reduce
the difference in onset across depth to 45 ms. Use a longer release
varying with depth and distance along the guide. This is an authored
response. How much the ends should separate remains open. The temple
was redrawn using an [image reference](research/credits.md#hair).

## 2026-12-18 · D5b hair depth

Agent trial in Night tide. In profile the single surface funneled the
hair into one bend behind the ear. Give six guides behind the neck
their own path to the far shoulder and fan the nine nearer guides
over the near shoulder. Joining the rear tips with a straight edge
left a corner during a gust. Taper each painted strip and its highlights
toward the same point instead.

Checked 721 poses at each of four constant wind strengths. All 15 roots
stayed attached and the maximum length and loop errors were below
0.000001 drawing units. Inspect the jaw in silhouette and the gust in
color. The tests cannot judge depth or contact with the body. This
profile uses authored paths and a fixed drawing order.

## 2026-12-18 · D5b turning in still air

Agent trial. Turn from profile toward a three-quarter view twice in
twelve seconds. Sample earlier head angles farther down each guide
and subtract a weaker, later response to produce a return swing.
In still air from 7.24 to 7.52 seconds the seventh near guide moved
less than one drawing unit horizontally at its root and 47 at its
midpoint. By 7.86 the midpoint had traveled 21 units back.
Length and loop checks passed at four wind strengths.

Inspect the part in color. Keeping the far hair entirely behind the face
exposed a bald wedge invisible in the silhouette. Paint the far crown
across the forehead under the near roots. This arrangement covers one
authored turn and has yet to be tested beyond three-quarter view.

## 2026-12-19 · D5b continuous crown

Agent trial. A separate sweep scaled up over the forehead filled the
gap but produced a divided crown during the turn. Instead, fan the outer
guide roots toward the far temple while the inner roots follow the ear.
Keep a small fill under their ends. Compare eight crops from 1.08 to
2 seconds, including the intermediate outline. The length and loop
checks still pass. The guide roots describe the visible edge of the
hair in projection. They do not track individual follicles in 3D.

## 2026-12-19 · D5b guide extraction

Agent trial. Replace the portrait's point accumulation loop with
`traceGuide` from Dapple geometry. Convert its left-facing radian
convention to clockwise degrees. Leave the wind field, root placement,
turn response and paint in the study. The 15 guides passed attachment,
length and loop checks over 721 samples at each of four wind levels.
The five Chrome comparison sheets for turns, face details, silhouettes,
gusts and steady wind matched their pre-extraction PNGs byte for byte.
The face sheet includes 1.24 seconds. This checks preservation of the
drawing, including any remaining flaws. It does not validate collisions
or a general model of head rotation.

## 2026-12-19 · Estuary

Agent trials in three local, original Canvas studies. The viewer holds
time fixed across mode changes. See [credits](research/credits.md) for
the position-based constraint reference. No external art or motion data.

- **Collar contact.** A 26-link 3D chain follows a moving tie through two
  turns. At 120 steps per second with 18 length and depth passes per step,
  a subsequent link adjustment could leave a node 0.139 drawing units
  inside the clearance envelope. Projecting all nodes onto the allowed
  side at the end of the step reduced the maximum to zero at 721 sampled
  poses. The largest absolute length error was 0.393 on a 12-unit link.
  With contact disabled, maximum penetration was 141.4. These measurements
  cover nodes only. Projected strands and painted edges can cross.
- **Swimming.** Compare a traveling bend, a simultaneous bend and a glide
  with identical nose paths. The lead fish's 50-step spine kept length
  205 within 1e-8 over 721 samples per mode. The fin strokes remain in
  all versions. The choice of which motion reads best is open.
- **Botany.** Compare the same fork structure with and without hanging
  leaf clusters, then a tiered pine at 320 by 180. Separate random
  streams for secondary detail keep changes in foliage from rearranging
  the foreground. The reflection reuses the painted rows. The check
  covers one resolution and two silhouettes. Test multiple scales before
  treating the planting rules as general.

## 2026-12-19 · Estuary staging

Agent trials. Compare a rear-to-profile turn using separate scaled
shapes with a single head boundary that reveals features. Inspect ten
intermediate views for changes in volume. The revised drawing keeps
one contour. The test cannot establish whether the turn reads naturally.

For a second comparison, drive the gaze and reach of an animal from a
shared target. Hold the choreography fixed under continuous color, a
screened print and a reduced nine-color raster. At 60 samples per second
the closest distance between the paw center and the leaping fish's nose
was 24.32 drawing units. This measures timing, not outline separation.
The returning moth stays six units above the animated nose at the sampled
hold. The moving targets and paw return to their initial positions after
12 seconds. Inspect the reach, recoil and resolution at playback speed
before selecting a rendering style.

## 2026-12-19 · Local visual studies

- **East shore.** Can an illustrated map preserve its geography during motion?
  Sampled 600 positions on each of six skating loops against lake and island
  polygons. All 3,600 centers were on the lake outside the island. Compare
  six elm portraits against their map marks to judge within-species variation.
  Keep branching rules experimental. No measurements of actual crowns were used.
- **Two winters.** Can individual marks survive a dense seasonal comparison?
  Counted 17,982 SVG marks against the three cause totals in the 24 monthly
  records. Keep the table and rate view for precise comparisons.
- **The Flood Bell.** Can a moving camera follow a flexible body around buildings?
  Sampled a 24-second orbit every two seconds. Buildings blocked the view at
  10, 12 and 18 seconds. Moved the towers and checked those views again.
  Inspect between keys too, especially near gateways. Free camera clearance
  remains open.

Sources and reproduction notes live in the local workshop under shore, winters
and flood respectively. These are Canvas, SVG and Three.js studies. No Dapple
renderer changes were made.

## 2026-12-19 · Branching energy story

Can a first-person journey show a distribution without implying that every
outcome is equally likely? The local photon study draws the distribution
separately from the choices. Its 100 strokes represent incoming energy across
wavelengths. The buttons select stories. Chrome traversed six routes through
15 plates to five endings. The 390 px viewport had no horizontal overflow.
Reader comprehension remains untested. Keep this as a local Canvas study.

## 2026-12-19 · Music cues for animation

Can a listener find where to prepare a visual change? The local signal study
compared acoustic contrast, learned downbeats and direction of bass change.
In Memorize the two main garage transitions were manually placed at 64 and 96 s.
Contrast alone gave 64.75 and 97.25. Nearest proposed bars gave 64.08 and 98.04.
Sustained bass entry and exit gave 64.08 and 96.06. Five of seven bass returns
fell within 100 ms of the six existing color entries. These are retrospective
comparisons with artistic choices on the tuning song.

Measured at 100 ms intervals, the rolling listener emitted a pulse estimate on
1,303/1,960 frames in Memorize, 1,272/1,537 in Dancefloor and 118/4,360 in a
Fulda performance of Beethoven's Fifth, first movement. For a recording, plan
major movements offline and expose the musical evidence for review. Keep
live reactions reversible. [Methods and limits](research/music-visuals.md).

## 2026-12-19 · Scale and viewpoint in the photon study

The local photon study tests whether a familiar object bridges large changes in scale. With a model Sun of 16 cm, Earth measures about 1.47 mm across at 17.2 m. In the 548-unit overview that diameter occupies 0.047 drawing units, so a separate ring locates it. A 3 mm opening spans about 4,839 vacuum wavelengths at 620 nm. The second zoom ends at three periods. Checked both ends and the midpoint of both controls, six paths, and a 390 px layout. Keep these techniques experimental pending the [reader tests](research/storytelling.md).
