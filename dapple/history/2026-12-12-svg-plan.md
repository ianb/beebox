# An SVG backend for dapple

A plan; stages 1 to 4 are done and stage 5 has begun. Written with Astra 6.3 (gpt-6.3-astra), which proposed
much of the design and the list of what SVG expresses better, and reviewed the
draft.

## The idea

A sketch's `draw` returns nodes; the resolve walk turns them into a `Scene`
(`src/scene/nodes.ts`): exact geometry, measured text, transforms, resolved
styles and picture versions shared by reference between frames. Today one
thing reads a `Scene`: `gpu/lower.ts`. The SVG backend is a second reader. The
sketch API, the recorder and the resolve walk do not change.

```text
draw → SceneRecorder.record() → resolve → Scene
                                            ├── gpu/  → WebGPU (unchanged)
                                            └── svg/lower.ts → an element tree
                                                  ├── serialize.ts → an .svg file
                                                  └── surface.ts   → a live <svg> in the page
```

It starts by drawing what SVG can say and skipping the rest, with one warning
per kind of skipped node. Headless, the warning names the sketch line that made
it; in the browser, recordings carry call sites only when auditing is on
(`scene/recorder/view.ts`), so there it names the call and drawing.

## What maps, what does not

| Scene node | SVG |
|---|---|
| `shape` (R1) | `<rect>`, `<ellipse>`, `<path>`; curves kept as curves, arcs as `A` commands (a full circle split in two). Dash, cap, join, miter limit carry over. A non-normal blend emits fill and stroke as two elements, each blending with what is below, as R1 does. |
| `background` | a rect over the canvas (or picture box), undoing the transforms around it as `Lowering` does with `groundMatrix`. |
| `at` (R3) | `<g transform="matrix(…)">`, not isolated. |
| `clip` (R4) | `<clipPath clipPathUnits="userSpaceOnUse">`, the union of its shapes. Must not isolate its children (a blend inside still reads the target). |
| `shape` with `effects` (R2) | fill and stroke drawn together into one isolated `<g>`, filtered, then composited once with its blend. An unsupported effect is dropped but the isolation boundary kept. Color adjustments clamp after each step, as `gpu/shader-fx.ts` does. |
| `group` (R5) | `<g style="isolation:isolate">` with filter, clip, opacity and `mix-blend-mode` in the contract's order. |
| `mask` (R6) | `<mask mask-type="alpha" maskUnits="userSpaceOnUse">` with explicit bounds, art and body each in an isolated group (R6 isolates both). Alpha, not SVG's default luminance: the map's highlight mask is black. |
| `place` (R7) | each `PictureVersion` once in `<defs>` as an **isolated** `<g id>` (not `<symbol>`: a picture may draw outside its box), placed with `<use>`. Isolation matters: a multiply-blended shape inside a picture must blend with the picture's own transparent layer, not with what the picture is placed over (`RENDERER.md` R7). Keyed by version object identity: several versions of one key live at once. `opacity` and `blend` on the `<use>`; `multiply` then `tint` as one `feColorMatrix` per distinct pair with `color-interpolation-filters="sRGB"` (SVG filters default to linear RGB): RGB diagonal `(1 − tintA) × mix(1, multiplyRGB, multiplyA)`, offset `tintRGB × tintA`, alpha unchanged, matching `gpu/shader-draw.ts:181–182`. |
| `pixels` / `image` | `<image href="data:image/png;base64,…">`, encoded once per version. |
| `text` | `<text>`/`<tspan>` with the recorded per-character x positions (`x="x1 x2 …"`), `baselineY` plus line offsets, run sizes and offsets, `xml:space="preserve"`. The recorded "glyphs" are Unicode code points, each drawn alone by the GPU (`scene/recorder/text.ts`, `gpu/text.ts`), so ligatures and combining marks can differ in SVG: test them. Halo as a stroke drawn first (`paint-order: stroke`) with round joins, as `gpu/glyphs.ts` does. Never rewrapped. |
| gradients | `userSpaceOnUse`; an elliptical radial gradient gets a `gradientTransform`. |
| `debug` | only in outline mode. |
| `light`, lit groups (R8) | skipped: the group draws unlit. |
| brushes | the first version skips brushed strokes (and warns); later, the expanded outline as a plain path, without grain. |
| effects | done: `blur` → `feGaussianBlur`; `paper` → a tile of the paper's texture multiplied in (stage 5 below). Still to do: color adjustments → `feColorMatrix`; `glow` and `shadow` from `SourceAlpha`, under the art, matching the strength curve in `gpu/shader-fx.ts`, filter regions grown by `effectsReach()` (`scene/bounds.ts`). `wash`, `hatching`, `shader` skipped. |
| `smudge`, `wet`, `erase` | skipped at first. Erase can later be a mask over everything drawn before it in its target, respecting clips and isolation boundaries. |

Colors go through `scene/colors.ts` to sRGB, so dapple's perceptual colors
come out as the GPU draws them.

## The Powderhorn picture-book map

The first target is `gallery/powderhorn-picture-book`: an animated, interactive
map. It is close to an ideal case.

- **No effects at all.** Its glows are radial gradients and its shadows
  translucent ellipses. It uses clip, a mask, opacity, `screen` blends,
  `multiply` placements (night), mural JPEGs, `pixels` (the canopy) and text:
  everything in the table's first rows.
- **The frame is mostly reused pictures.** Measured by both of us (seed 42,
  1440×900):

  | View | Scene nodes, each picture body once | Outside picture bodies |
  |---|---:|---:|
  | Summer, frame 30 | 27,638 | 463 |
  | Fit all, day | 53,080 | |
  | Fit all, night, houses highlighted | 56,245 (96,873 with placements expanded) | |

  Frame 31 reused all 162 picture versions it placed. So live SVG means about
  27,000 elements written once into `<defs>`, and a few hundred elements
  (cars, buses, walkers, birds, labels, the tile `<use>`s) updated per frame.

- **The open question is painting, not building.** `<use>` saves building the
  DOM, but the browser may still repaint tens of thousands of paths on every
  pan step. Only a prototype answers that.

## Live in the page

`DrawSurface` (`browser/runtime/engine-types.ts`) is what the runtime uses,
but a figure holds a concrete `SceneSurface` (`browser/scene/figure/start.ts:39`)
and relies on its lifecycle: `bind`, `sleep`, `wake`, `state`, `ratio`,
`resize`, `settled`, failure, destruction; `mount.ts` awaits `drawn`. So the
first step is a surface lifecycle interface both surfaces implement, with the
GPU-only diagnostics (cost watch, shader loss) split off. The recording half
of `browser/scene/surface.ts` (text measuring, picture recording, warnings,
HTML nodes, font invalidation) moves into a shared piece. Both surfaces use the same
recorded scene for display and hit testing.

- **Backend choice** in `startFigure()` (`browser/scene/figure/start.ts`),
  before any GPU lease: `mountSketch(…, { renderer: "svg" })`. The gallery
  page (`site/piece-page.ts`) and `cli page` take `?renderer=svg` and skip the
  WebGPU check.
- **Retained `<defs>`.** Picture definitions stay across frames, reference
  counted, evicted under a budget once unused. The outer tree is reconciled by
  position and kind, using names and picture versions where present (ordinary
  nodes are new objects every draw, so identity alone does not match them).
  Attributes change in place.
- **Input stays dapple's.** The canvas stays as a transparent input and sizing
  layer (its opaque CSS background, `browser/figure.css:12`, removed for this
  backend), the `<svg>` sits under it with `pointer-events: none`, and the HTML
  layer stays on top. `wireInput()`, gestures, pointer capture, viewport
  cropping and `HitScenes` are unchanged: dapple's hits test the state at the
  end of frame N−1, honor `hitPad` and named ancestors, ignore mask artwork
  (`scene/hit/walk.ts:8–9`), and run the same headless. DOM hit testing cannot promise that.

## Headless and testing

- `cli run --svg` writes `frame-NNNN.svg` beside each captured PNG, from the
  same assembled scene (`headless/scene/surface.ts` `capture()`). This needs
  its own plumbing: `capture()` returns pixels, and `FrameRecorder` owns the
  output and drops a frame whose PNG equals the last
  (`headless/recorder/frame-recorder.ts`); equal pixels need not mean equal
  SVG, so SVG frames get their own capture rule. Headless cards are estimated
  boxes (`headless/scene/html-boxes.ts`), as they are for PNGs.
- Inline SVG in a page needs per-figure ID prefixes, protection from the host
  page's CSS, and escaped attributes and text.
- Later, `cli svg <sketch> --frame N` without a GPU: the headless text
  measurer is napi-rs canvas, not the GPU.
- Check by frames: rasterize the SVG in headless Chrome
  (`headless/perf/chrome.ts`), diff against the GPU PNG (`headless/diff.ts`),
  and lay both side by side with `cli sheet`. Contract tests per row of the
  table, then scripted Powderhorn runs: night, highlights, murals, seasons,
  pan and zoom, cards.
- Expected differences: antialiasing, joins, font rasterizing, filter
  kernels, gradient interpolation, image sampling, and the seams SVG's
  per-element antialiasing leaves between abutting shapes (the map's ground
  tiles already overlap by a pixel for this). R7's whole-device-pixel
  placement rounding is a decision: keep exact vector transforms, and say so.
- Determinism: the scene and the serialized SVG are exactly reproducible (IDs
  assigned by traversal, not `scene/hash.ts`'s process-local ones). Pixels are
  repeatable only for a pinned browser and fonts. GPU and SVG pixels will not
  be identical.

## Stage 1, done (uncommitted)

`src/svg/` (`lower.ts` the walk, `defs.ts` paints and filters, `geometry.ts`,
`el.ts`, `serialize.ts`, `raster.ts`), `cli run --svg` and `cli raster`, and
`test/svg/lower.test.ts`. Reviewed by Astra 6.3; its ten findings are fixed
and tested.

On Powderhorn frame 30: 28,194 elements, 6.5 MB, of which 6.3 MB is the
picture tiles (written once) and 49 KB changes per frame. Nothing skipped.
Against the GPU frame, 13.2% of pixels differ by more than 8 levels (mean
3.8), almost all along antialiased edges. What it taught:

- **Chrome clips each child of a clipped `<g>` on its own.** Where an
  antialiased clip edge crosses opaque shapes drawn over one another, the
  lower ones show through (conflation): pale seams along every tile edge. A
  clip with nothing blending inside is now drawn on a `<g>` with opacity
  0.9999, which makes it one layer, cut once, and changes no 8-bit pixel.
- **R7's whole-pixel placements matter for comparison.** Without them every
  tile sat a fraction of a pixel off and every outline differed. Placements in
  the scene itself snap at the run's ratio; placements inside pictures cannot
  (a picture's one definition serves every placement): a documented
  difference.
- **Headless Chrome's frames sometimes stop.** A screenshot, or
  `requestAnimationFrame`, then never answers (about one run in eight).
  `cli raster` therefore draws the SVG as an image into a canvas in the page,
  which needs no frame, with a time limit on every step and one retry in a new
  Chrome.
- **A look-alike that acts differently, found on the way:** a linear gradient
  whose two ends coincide paints its first stop on the GPU and its last in
  SVG. The SVG writer matches the GPU for now; dapple itself should follow
  SVG (see the SVG-like API review).

## Stage 2, done

Powderhorn at night (frame 110, the fade done), in winter and with the key
open and the houses highlighted, and a test sketch of six compositing cases
over one striped backdrop: a multiply inside a clip (reads the backdrop, R4),
the same multiply inside a picture (reads only the picture, R7), a picture
placed with `screen` at 0.7, `multiply` then `tint` inside nested clips, a
gradient mask, and group opacity beside an `add` blend. Nothing skipped.

| Case | Pixels off by more than 8 levels | Mean |
| --- | --- | --- |
| Six-case test sketch | 0.7% | 0.42 |
| Night | 4.6% | 1.64 |
| Key, houses highlighted | 9.7% | 3.17 |
| Winter | 10.7% | 3.07 |

The cases agree by eye, cell by cell. Where the map differs (winter, split
by area): flat colors agree to 0.4 levels on average; nearly all the
difference is antialiased edges (10.4% of the frame, mostly 9-24 levels, the
GPU lighter as often as darker, so nothing is shifted); and text, 1.9% of the
frame but the largest deltas (mean 18 levels there).

The text gap had two causes:

- **Turned text was resampled on the GPU** (fixed): glyphs were rasterized
  level and resampled bilinearly under a rotation, which spreads a 1 px stem
  over two pixels at half strength; the map's labels, turned 0.3°, went grey.
  Turned glyphs are now rasterized turned (to 0.25°) and copied. The map's
  labels within 3° of the grid are also drawn level now.
- **Headless glyphs are lighter than a browser's** (not a renderer bug): the
  headless GPU rasterizes glyphs with Skia through napi-rs, which draws small
  text thinner than Chrome on a Mac. Chrome's canvas text and SVG text are
  identical, so in a browser the GPU's labels match the SVG's.

## Stage 3, the live prototype

`?renderer=svg` on a live page (`cli page`), `renderer: "svg"` in
`mountSketch`, and `cli perf --renderer svg`. The SVG surface
(`browser/scene/svg-surface.ts`) records `draw` as the GPU surface does and
shows the scene in one kept `<svg>` over the canvas
(`browser/scene/live-svg.ts`). Every definition is found again by key across
frames (a picture by its version; gradients, clips, masks and filters by
their content), so a picture is built into the DOM once. The body is patched
element by element against the last frame's: a moving car changes one
attribute. A definition no frame has used for 600 frames is removed. The
`<svg>` takes no pointer events, so input, hit testing and the HTML layer are
the runtime's, unchanged; it needs no WebGPU.

Two things mattered for its speed. The DOM is patched in a microtask after
`draw`, not inside it: the controls overlay and the HTML layer read layout
after `draw`, and a read after the SVG changed made Chrome restyle all of it
at once (200 ms a second). And the HTML layer syncs before the patch.

**Measured** with `cli perf` (Chrome 150 headless with its GPU, 1512×945 at
dpr 2, the same input script, medians of 2 runs; the untiled map is the same
sketch with tiles larger than the map, one picture per layer). Frames shown
per second, and the worst frame:

| Step | GPU, tiled | SVG, tiled | GPU, untiled | SVG, untiled |
| --- | --- | --- | --- | --- |
| Steady animation | 31.9 | 31.8 | 60.0 | 54.2 |
| Wheel pan | 28.2 | 15.7 | 52.9 | 21.8 |
| Drag pan | 30.5 | 19.5 | 47.4 | 17.1 |
| Pinch in | 34.8 | 21.8 | 4.8 | 22.1 |
| Season change (worst frame) | 4.2 (1.4 s) | 23.2 (0.48 s) | 21.0 (0.78 s) | 24.7 (0.64 s) |
| Highlight on and off | 27.0 | 32.9 | 52.0 | 50.7 |
| Held | 67 MB heap, about 300 MB on the GPU | 116 MB heap, 150,000 SVG elements | 65 MB heap, about 200 MB on the GPU | 124 MB heap, 171,000 SVG elements |

What the numbers say:

- **Per frame, our JavaScript is small**: recording `draw` 1.7 ms, lowering
  0.8 ms, patching 0.7 ms (medians). New pictures cost more (a season change
  lowers 100 ms and builds 65 ms of DOM), still less than the GPU spends
  on them.
- **The cost is Chrome's raster.** A trace of the tiled map: the GPU process
  rasterizes the SVG 935 ms of every second, so it is saturated; any change
  (a car moving) re-rasters the tiles around it by replaying everything
  under it. The GPU renderer uses 300 ms a second there.
- **Tiles hurt SVG.** Each tile is clipped, and a clip is drawn as its own
  layer (the seams fix), so the tiled map is hundreds of offscreen layers.
  Untiled, SVG's steady animation nearly doubles.
- **The GPU renderer takes the untiled map now**, apart from zooming (about
  0.8 s a step). `about.md`'s numbers (4 frames a second panning, 1.2-2 GB)
  predate today's renderer.

**Decision: SVG stays a second live renderer, not the default.** It draws the
map correctly and live, without WebGPU, and is better than the GPU at
zooming and at new pictures (season changes). It pans at half the GPU's rate,
because Chrome re-rasters the whole SVG layer. Stage 4 is aimed at that:
moving parts in their own composited layers (stacked `<svg>`s), so a car
re-rasters only itself, and panning as a compositor transform.

**Tried by hand** (the owner, a real browser and display, one renderer at a
time): SVG's first frame comes noticeably sooner, and it felt better all
around than the GPU page, though not great. Headless `cli perf` had SVG
panning slower: measure in a headed browser before believing either.

**Later: a prerendered first frame.** A page could show the first frame as a
static SVG (or the image of it) from the build, until the live drawing takes
over: the map would appear at once. `cli run --svg` already writes it.

## Stage 4, layers

**Measured headed first.** In a headed Chrome (`cli perf --headed`), the GPU
page beat SVG on almost every step, against the headless numbers and the
owner's impression: steady frames 17 ms on the GPU and 34 ms in SVG. A
trace had Chrome's GPU process rasterizing the SVG all the time (about 370
tiles a second, 2 ms each): the whole visible map, every frame.

**Why.** A series of small pages, each the map's live SVG saved and one
change made each frame (`requestAnimationFrame` intervals, headed), found it:

| Each frame | Frames a second |
| --- | --- |
| nothing | 60 |
| 70 dots on top of the map, moving | 60 |
| 30 people under the standing tiles, moving | 26 |
| one person, moving | 60 |
| 30 dots at the people's place in the order, moving | 25 |
| the same, the tiles' clip layers (`opacity="0.9999"`) removed | 50 |
| the same, the movers in their own `<svg>` between two others | 60 |

Every clipped tile is drawn as one layer (stage 2's fix for the seams along
tile edges), and Chrome replays a layer whole: anything moving under a tile
makes it raster the entire tile again. Without the layers the seams come back
(an antialiased clip cuts each shape on its own, so where shapes overlap at a
tile's edge the lower ones show through), and neither a pixel-snapped clip
(Chrome ignores `shape-rendering` on clips) nor a nested `<svg>` viewport
avoids that. Growing each clip by half a device pixel hides the seams but
cannot be right at every zoom (the clip is inside a picture definition shared
by every placement). Cutting each clip's children (inside drawn unclipped,
outside left out, only what crosses the edge in layers) made it worse: 984
small layers cost Chrome more than 135 big ones.

**Layers** (`svg/layers.ts`). The live SVG is a stack of `<svg>`s, each its
own composited layer (`will-change: transform`). The body is split in one
list: followed down from the body through the `<g>`s that hold most of the
drawing and can be repeated in every layer unchanged (a transform, a clip
drawn as one layer, a name); for the map, the camera's `<g>` and the map's
clip. The items of that list that changed in two frames running are moving
until they have held still for about 20 frames; each run of moving items and
each run of still ones is a layer, five at most. Source-over compositing is
associative, so the stack draws what one `<svg>` drew (0.015% of pixels
differ, at the map's clipped edge); a list where anything blends is not
split, since a blend reads only its own `<svg>`. The map settles into four
or five layers: the ground, the cars and people, the standing tiles, the
bikes, the top tiles.

**Panning by the compositor** (`browser/scene/live-pan.ts`). A pan changes
the camera's transform, which every layer repeats, so every layer rastered
again. Now the DOM keeps the camera where it was and the layers inside it
are moved by a CSS transform, the difference between the camera now and the
one in the DOM: exact for everything inside the camera, and Chrome moves a
layer without rastering it. What lies outside the camera (the background,
controls drawn in the scene) has layers of its own that do not move. Each
layer is drawn larger than the view by half its size on each side, so what a
pan brings in is there; when the camera has held still 150 ms, moved past
the margin or zoomed by more than half again, the DOM's camera follows (one
raster, sharp at the new zoom). A zoom is the same transform, so a pinch is
scaled by the compositor and sharpened when it stops.

**Following items by key.** A pan brings tiles in and takes them out, and
the patch followed items by index: one tile coming in shifted every item
after it, so the patch rewrote them all (names and pictures swapped between
elements) and Chrome rastered them all again. The patch and the moving-item
tracking now follow an item by its name, or by the picture a `<use>` places;
others by their place.

**Measured**, headed, the same script as stage 3 (frames shown a second;
the season change's worst frame):

| Step | GPU | SVG, stage 3 | SVG, layers | SVG, layers, compositor pan, keys |
| --- | --- | --- | --- | --- |
| Steady animation | 27 | 27 | 50 | 60 |
| Wheel pan | 22 | 16 | 17 | 20 |
| Drag pan | 28 | 22 | 27 | 24 |
| Pinch in | 40 | 23 | 17 | 26 |
| Pinch out | 40 | 23 | 19 | 29 |
| Season change | 7 (0.90 s) | 16 (0.47 s) | 15 (0.45 s) | 30 (0.56 s) |
| Highlight | 24 | 26 | 27 | 53 |
| Idle after | 27 | 19 | 45 | 60 |

The GPU column is from the same harness earlier the same day. Its steady 27
frames shown a second sits beside `requestAnimationFrame` at 58 on the same
page, measured separately; why the probe counts half is not looked into
yet, so compare the columns as the probe counts them.

**What is left in panning**: the pictures a pan brings into view. Their
tiles are recorded again (the recorder lets go of a picture not drawn for a
while) and, as new versions, lowered again: up to 75 ms of lowering in one
frame. Keeping a version's lowering by its content, or the recorder keeping
tiles that leave the view a little longer, would help both renderers.

**Thinning, measured and not built.** How much would a renderer save by
leaving out what is off screen or under a pixel? The Powderhorn SVG
frames, every `<use>` followed into its picture, at 1440×900 (scale 2):

| Zoom | Shapes drawn | Off screen | Under 1 px | Under ½ px |
| --- | ---: | ---: | ---: | ---: |
| 0.35 (fit all) | 50,673 | 0% | 17% | 5% |
| 1 | 35,658 | 15% | 2% | 0% |
| 2.83 | 13,134 | 31% | 0% | 0% |

The tiled map already leaves out most of what is off screen; what is left
is the tile margin. The small shapes are numerous only at fit-all, and
most of them are inside shared picture bodies, which are the same at every
zoom, so a renderer could only drop a whole `<use>`, not the dots in it.
At fit-all half the shapes are under 3 px and 93% under 10 px: the map's
cost there is many small shapes that do show, which thinning does not
touch and detail by zoom (a drawing choice) would.

**Detail by zoom, tried and set aside.** `cli run --detail` lists, for a
captured frame, the shapes drawn by each sketch line (a picture counted
once per placement) and how many are under 1 and 3 device pixels. At the
whole map it named the candidates: about 4,400 houses at five shapes each
and 2,000 trees at six to ten, with the tree highlight 92% under a pixel
and the blossoms and lamps all under one. A trial `far` level below zoom
0.6 drew houses as shadow, walls and roof, and trees as one crown filled
with the mix of its two colours and outlined once (a plain fill alone read
lighter). Shapes at the whole map: 50,588 → 36,111 (−29%). Headed, median
of three, frames shown a second at the whole map:

| Step | SVG full | SVG far | GPU full | GPU far |
| --- | ---: | ---: | ---: | ---: |
| Steady | 60 | 60 | 21 | 21 |
| Season change | 5.5 (worst 883 ms) | 20 (633 ms) | 0.7 | 1.2 |
| Pinch in, past the threshold | 9.2 | 12.5 | 2.9 | 4.6 |
| Settle in | 7.7 | 6.0 | 17 | 16 |
| Settle out | 7.3 | 12.5 | 21 | 21 |
| Idle, back at the whole map | 9.9 | 26 | 20 | 21.5 |

It helped where things were already fine (steady was 60) and in moments
passed through; the slowness the owner feels, settling after a zoom or a
pan, stayed at 6 to 12 on SVG, and the map gained a second version of
every tile to keep in step. Reverted. What the same runs showed instead:
settling is spent recording new tiles (`draw.record` up to 145 ms a frame),
lowering them (`svg.lower` up to 200 ms) and patching; and after a few
zooms the live page holds about **256,000 SVG elements**, nearly all of
them definitions (picture bodies kept for later), with one frame spending
155 ms in style and layout. Whether the page's size is what makes zooming
heavy is not measured yet.

**Recordings the page still holds stay findable.** The recorder let go of
idle picture versions past 16 MiB while the live SVG kept their
definitions for 600 frames, keyed by the version object, so a return to a
part of the map recorded the same tiles again, lowered them again and kept
a second definition (found by Astra). The recorder now keeps findable what
the renderer holds (`PictureTable.holdWhile`), which costs no memory: the
renderer's map holds those objects anyway. Headed, a jump from the whole
map to the north-west corner at 4× and back, twice (median of three):

| | Before | After |
| --- | ---: | ---: |
| Tile versions recorded (standing, ground, canopy, top) | 257 | 100 |
| Longest `draw.record` | 90 ms | 11 ms |
| Elements on the page after | 71,453 | 56,785 |
| Heap after collection | 64.0 MB | 55.7 MB |
| Frames shown a second, out to the whole map (1st, 2nd) | 41, 40 | 46, 43 |

The repeated work is gone; the frame rate barely moved, so the rest of the
settling cost is first visits, lowering and the browser's own work.

**Regions instead of tiles (Astra's experiment, not in the repository).**
Astra rebuilt Powderhorn in a scratch copy with the sketch describing
regions (houses, trees, park pieces, each with bounds, grouped into
recordings up to 164 map units across, found by a bounding-box tree) in
place of square tiles, the ground and streets as map-wide pictures, the
zoom eight times deeper, and 632 new marks of close-up art at the mural
house in four layers that appear by on-screen width (54 to 205 px). A
hybrid keeps the regions for buildings and trees and the old tiles for the
ground and top layers. The new art was never recorded at today's zooms.
Headed, median of three, frames shown a second (worst frame in ms):

| Step | Tiles SVG | Regions SVG | Hybrid SVG | Tiles GPU | Regions GPU | Hybrid GPU |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Wheel pan | 19 (192) | 29 (75) | 26 (142) | 23 | 18 | 18 |
| Drag pan | 32 | 29 | 51 | 28 | 21 | 22 |
| Settle after pinch in | 36 | 51 | 49 | 59 | 44 | 48 |
| Settle after pinch out | 27 | 38 | 39 | 27 | 20 | 20 |
| Season change | 40 (375) | 51 (192) | 46 (275) | 8 (933) | 9 (542) | 10 (767) |
| Corner journey, out to whole | 43 | 52 | 52 | 26 | 19 | 20 |
| To the whole map from the mural | 26 (175) | 42 (108) | 42 (150) | 0 (1417) | 1 (975) | 1 (1075) |
| Approach the mural (to 45x) | 59 | 60 | 60 | 48 | 4 (1558) | 30 (692) |
| Steady | 60 | 60 | 60 | 26 | 19 | 20 |

On SVG, regions are better at nearly every step, with 35-40% fewer
elements held (72,601 against 122,988 after the standard script) and a
smaller heap (67 against 109 MB). On the GPU they are worse: steady
animation drops from 26 to 19, and a deep approach stalls (1.6 s) because
a map-wide picture is prepared whole at each new scale; the hybrid halves
that. Regions as an authoring model suit SVG as it is; the GPU would need
to split big pictures itself.

## Stage 5, coverage (begun)

**Blur and paper as filters** (`svg/effects.ts`). A group or a shape with
effects gets one `<filter>`: `feGaussianBlur` for `blur` (one deviation, or
x and y), then for `paper` an `feImage` of one tile of the paper's texture,
`feTile` to cover the region, and an arithmetic `feComposite` that
multiplies the colors by it (premultiplied, so alpha stays): the GPU's
`color × (1 − 0.18 · amount · valley)`. Both in sRGB, as the GPU works.
Other effects still draw without them, with the warning naming them.

**The GPU's paper changed to repeat.** The texture was value noise over an
unbounded lattice; it now wraps every 256 paper pixels (lattice cells a
period rounded to whole numbers, `scene/paper.ts`, and the same in
`gpu/shader-paper.ts`), so one 256×256 tile is all of it, and the SVG's
tile lines up with the GPU's grain pixel for pixel at the same pixel
ratio. Brush grain reads the same function: the same size and strength,
a different random pattern. GPU tests and examples pass unchanged.

The paper follows the coordinates the effect is called in (a turned group
turns its grain), on both. Pole-to-pole now draws its paper and blurs in
SVG; what still differs there is the inked coastline, a brushed stroke.

## Stages

1. **Static export.** `src/svg/` lowering and serializer: shapes, gradients,
   transforms, clips, isolated pictures, images, text, and placement opacity
   (the summer hillshade is a `pixels` placement at 0.85,
   `street-art-tea.ts:372`, so without it the whole map is off); `cli run --svg`; the Chrome
   comparison. Export Powderhorn frame 30 and compare it with the GPU frame by
   eye and by diff.
2. **Powderhorn compositing.** `screen`, `multiply` and `tint`, alpha masks,
   group opacity. Check night, winter and the key's highlights. A test of a
   blend inside a clip against the same blend inside a picture.
3. **Live prototype.** The SVG surface with retained definitions, existing
   input and HTML. Open Powderhorn with `?renderer=svg`. `cli perf` cannot
   measure it as it is: it builds its own page, mounts without a renderer
   choice and times presents through a GPU wrapper (`browser/perf-page.ts`,
   `browser/perf-probe.ts`). Add SVG timing that separates DOM updates from
   the browser's paint and compositing, plus cold start and DOM and image
   memory. Measure steady animation, pan, pinch and season change against the
   GPU page, **and the untiled map** (one picture per layer) before deciding.
   **Decide here** whether SVG becomes a general live backend or stays an
   export.
4. **Performance, measured first.** Only what stage 3 shows is needed. Big
   drawings without tiles, in the order to try:
   - **Culling by the renderer**: leave out a `<use>` whose picture's box
     (`versionBox`) is outside the view; the sketch draws plainly.
   - **Merging by the writer**: consecutive shapes with the same paint, no
     name and no blend as one `<path>` of many subpaths.
   - **Detail by zoom, in the sketch**: what the drawing shows at a zoom is a
     drawing choice, right on both backends (Codapple's pole-to-pole levels
     of detail are the same idea).
   - Then, if still needed: rasterized static layers under live SVG.

   A sketch is not told which renderer draws it: a scene that differs per
   renderer breaks the GPU-against-SVG comparison and puts both renderers'
   performance code in every sketch. Where the GPU needs tiles, the GPU
   renderer should make them (it already keeps rasters as tiles) rather than
   the sketch.
5. **Coverage.** Effects as filters, more blends, erase as a mask, brushed
   strokes as plain outlines (new machinery: brushes are prepared on the CPU
   but expanded into dabs and strips on the GPU, `scene/brush/expand.ts`), GPU-free `cli svg`, a published SVG
   compatibility table in `docs/` (through `facts/`).

Repeating gradients (below) can go in at any stage; they touch both backends.

## What the duality costs

If dapple keeps one API that both backends draw, what do we lose against
writing SVG directly, and what does SVG lose against the GPU? Powderhorn has
working examples of each.

### Workarounds for GPU cost (SVG might not need them)

| In the map | Why it exists |
|---|---|
| The tiles (`sketch-tea.ts` ~940–1055): 128 and 256 px picture tiles, only those in view drawn | one map-sized picture panned at about 4 fps and held 1.2–2.0 GB |
| Zoom levels on 2^(1/4) steps (`sketch-tea.ts:84`) | so kept pictures raster at exactly their scale |
| `dashedRuns` (`street-art-tea.ts:60–93`) keeping dash phase across pieces | the tiles cut each street into runs |
| The canopy as a raster, with its own scanline fill (`street-art-tea.ts:381–439`) | 1,800 outlines in one path re-tessellated for every new tile |
| Tree shade by `clipToConvex` (`street-art-tea.ts:~1300`) | a clip cost every tree a mask (worth re-measuring: the mesh renderer now stencils simple rings) |

These are not failures of the duality but of the GPU path's costs, and they
show: the piece's `about.md` lists tile seams and slow zoom steps among its
defects. A backend switch alone does not undo them: an exporter cannot recover
the vector canopy or whole streets the sketch already cut up. The stage 4
experiment is how we find out what SVG would let the sketch drop.

### What SVG says that dapple cannot (yet)

Most of these could be added to dapple's API and drawn by both backends.
**New API takes SVG's names and meanings where they fit**: agents already know
SVG well, so an option that reads like SVG is one they use correctly the first
time. So `spreadMethod: "repeat"` (`pad`, `reflect`, `repeat`, as SVG)
with SVG's own spelling, not a shorter one; `fillRule: "evenodd"`; `vectorEffect:
"non-scaling-stroke"`; `paintOrder`; a pattern with SVG's `patternTransform`
meaning; text on a path with `startOffset`. A separate review looks at how
SVG-like the existing API is.

| SVG | In the map | Shared API, and how the GPU would draw it |
|---|---|---|
| Repeating paint: `spreadMethod="repeat"`, `<pattern>` | siding stripes built line by line and clipped (`street-art-tea.ts:1127–1153`), roof tiles and mortar (~821–830, 1169–1185), taxi checks (`street-shops-tea.ts:744–755`) | **First: `linearGradient(…, { spreadMethod: "repeat" })` with hard stops for stripes** (`reflect` comes along for free). The GPU gradient shaders clamp `t` today (`gpu/shader-draw.ts:163`, `shader-mesh.ts`); wrap it instead, and antialias the hard stops and the wrap point by the pixel's footprint, fading to the period's average color when tiny (a plain `fract` shimmers). **Then `v.pattern(picture, { width, height, transform })`**: SVG `<pattern>`; GPU draws one period and samples it with wrap and mipmaps, which needs its own cache rule. |
| `textPath` | street names placed and turned by hand (`street-art-tea.ts:691–808`); the map's labels are straight, so placing them stays the sketch's job | text along a path: measure by arclength, place and turn each glyph; the recorded glyph layout (`TextNode.lines`) grows an angle per glyph. |
| Markers | arrows on routes (not the bus stops: those have their own positions and curb offsets) | pictures placed at path vertices, turned to the tangent. |
| `vector-effect: non-scaling-stroke` | widths divided by zoom so callouts stay one size (`sketch-tea.ts:1131`, `street-parade-tea.ts:602–615`) | stroke in canvas coordinates after the transform. Only covers stroke width; a fixed-size label needs a more general screen-space option. |
| `currentColor` / CSS variables on `<use>` | one car picture version per body color (`street-live-tea.ts:14–24`) | named paint parameters on a picture, filled in at `place`; GPU meshes share geometry and vary paint. (`tint`/`multiply` recolor the whole picture.) |
| Even-odd fill and clip | holes built by hand (`street-art-tea.ts:1387–1401`) | a parity fill rule beside nonzero. |
| Luminance masks | | luminance × alpha in the mask composite; R6 is alpha only. |
| `paint-order` | fill always before stroke (R1) | an explicit order. |
| Filters: `feTurbulence`, `feDisplacementMap`, `feMorphology`, filter graphs | | seeded noise, resampling, min/max passes; exact noise parity is hard. |

### Where the duality should stop

- **Document behavior.** Selectable text, `<title>`/`<desc>`, links, focus and
  accessibility come with SVG. Keep them as scene metadata (names already
  exist), let the SVG export show them, and give the GPU figure matching DOM
  beside the canvas, as the HTML layer already does.
- **Behavior outside the model.** CSS and SMIL animation, hover styles and
  ambient CSS change the picture without `update`, so frames stop following
  from the model and the headless run stops showing what the page shows.
  dapple keeps them out. An exported file could gain them later, optional.
- **Highlights by class.** Styling a set of buildings by class instead of
  drawing the standing layer again through a mask (`sketch-tea.ts:882–914,
  1189–1192`) is the same question: it wants retained identity. It is not a
  simple swap either: the mask brings back the whole standing layer inside
  the chosen silhouettes, trees in front included, and a class style would
  change what covers what. A candidate only if it can be said as data in the
  scene.

### What SVG loses against the GPU

User WGSL shaders, pressure-sensitive procedural brushes, `wet` and `smudge`
(which read the picture as it is being painted), lit groups with relief,
emission and cast shadows, wash and paper grain. These are dapple's painterly
look. SVG filters approximate a little of it; the honest export of a sketch
that uses them rasterizes those parts (and sometimes what is under them) into
`<image>`s. The GPU also suits large changing populations, dense marks and
generated pixel fields, where updating thousands of SVG elements or filtering
large areas every frame is slow. And the GPU draws hairlines differently on
purpose: a mesh stroke under a device pixel is drawn a pixel wide and faded
(`gpu/shader-mesh.ts:59–71`), which matters at fit-all zoom; SVG will thin
them its own way.

**The distinction to keep: a scene and a document.** The drawing operations
are shared; SVG is a good document form of a scene; GPU-only artwork reaches
SVG as local rasters.

## Risks

- Browser repaint speed for tens of thousands of paths while panning (stage 3).
- Many filtered `<use>`s at night (one `feColorMatrix` per placement) may be
  slow. A multiply-blended overlay is not equivalent (it differs over
  transparent parts and over art between layers), so the fallback is fewer,
  larger filtered groups.
- Seams between abutting shapes under SVG antialiasing.
- Fonts: the page must have the fonts the recorder measured with; a missing
  font shifts glyphs, since positions are fixed per glyph.
- R7 placement rounding and canonical rasters for turned pictures have no SVG
  counterpart: documented deviations.
