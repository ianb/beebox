# The renderer's contract

A reference for work on dapple itself; boxes do not get it. Figure
authors read [docs/start.md](./docs/start.md) and the topic files it indexes. The rules
here started in `beebox/docs/plans/dapple-scene/scene-api-draft.md`
(draft 2.11) and keep its rule numbers (R1–R9), so code comments can cite
them. Where the draft and this file differ, this file is current.
What was measured before a mechanism was kept or removed is in
[EXPERIMENTS.md](./EXPERIMENTS.md).

## Pipeline

1. `draw` returns a drawing: nodes made by the constructors on `DrawTools`
   (`scene/recorder/view.ts`). Container constructors copy their children into a
   list they own (`scene/recorder/children.ts`). Each node carries the frame
   that made it (`MADE_IN`); a node from an earlier frame is refused.
2. The resolve walk (`scene/recorder/resolve.ts`) turns the returned drawing
   into a `Scene` (`scene/nodes.ts`). It holds every check that needs a
   node's ancestors: the transform (effect scales, off-canvas bounds,
   `keepInside` layout), the paper scope, the lit depth and the mask flag.
   Symbol bodies are resolved when they are recorded, under the symbol's
   own size, identity transform and paper.
3. Lowering (`gpu/lower.ts`) turns the scene into GPU work: coverage, brush
   expansion (a compute pass), layers, effects and lighting.
4. The frame is drawn on WebGPU: the browser's, or Dawn headless.

## From an authored group to scene nodes

The author writes `d.group(options, children)`. The recorder chooses between
two internal operations on each call. Both renderers receive the same nodes.

- An ordinary group produces one `at` node (R3), even for an identity
  transform. Children draw onto the current target. Names and hit padding
  alone never isolate.
- A group isolates for `opacity < 1`, a non-normal blend, any supplied
  `effects` (even `{}`), `lighting` or `clip`, or `isolate: true`.
  It produces a `group` node (R5), inside an unnamed `at` when transformed.
  R3 establishes the coordinates for the whole R5 operation, including
  lighting, effects and the final clip. Only the inner node carries the
  name and hit padding. Layout and hits see the same nesting as lowering.
- `isolate: false` leaves the choice automatic. Overlapping shapes still
  fade as one. At exactly 1, opacity alone stops isolating, so a multiply
  child can see earlier artwork again. Use `isolate: true` throughout a
  fade to keep the boundary. A separate `d.clip` follows R4.

## The lowering contract

Both runtimes produce this result, and no cache may change it. A **layer** is
a premultiplied RGBA image. The **target** is the layer drawing currently
lands on. The scene starts with one target, the canvas.

| Node | Rule | New layer? | Reads what is below? |
|---|---|---|---|
| shape (`rect`, `curve`, `path`, …) | R1 | no | with a blend other than `normal`, with `erase`, or with a `smudge`/`wet` brush |
| shape with `style.effects` or faded fill and stroke | R2 | yes, for its source | at its final composite |
| `at` (internal transform) | R3 | no | as its children do |
| `clip(shape, children, options?)` | R4 | no | as its children do |
| `group` (internal isolated composite) | R5 | yes | at its final composite |
| `mask(maskArt, children)` | R6 | yes, one per part | at its final composite |
| `use(symbol, x, y, options)` | R7 | yes | at its final composite |
| `group({ lighting }, children)` | R8 | yes | at its final composite |
| `paper(settings, children)` | R9 | no | no |

**R1, shape.** The fill, then the stroke, each composite onto the target with
the style's blend. A brushed stroke's blend is the style's `blend` when the
style sets one, `"normal"` included; otherwise the brush preset's (`marker`
multiplies). `erase` removes target alpha by the shape's coverage times its
paint's alpha. `strokeWidth: 0` draws no stroke. A color the runtime cannot parse
is an error at the call. `smudge` and `wet` read the target as it is when the
stroke starts (and, for `smudge`, as it changes along the stroke). Near an
edge of the target, the pickup patch moves inside the target. `smudge` and
`wet` with a blend or erase are errors.

Fill and fill hits close each open subpath with a straight segment.
A stroke follows only the given segments unless the outline is closed.
`fillRule` tests the signed sum of crossings over all subpaths for a nonzero
value (default) or an odd value (`"evenodd"`).

For a single paint, `style.opacity` scales the draw after paint and brush
alpha. For a smear it scales the change from the original target once.

**R2, shape with effects or faded fill and stroke.** A fill and a
positive-width stroke share this layer when `style.opacity < 1`. The shape draws with `normal` blend into a new
transparent layer; inside it, a brushed stroke still uses its own blend over
the fill. The effects apply to that layer, then `style.opacity`. The layer composites onto the
target with the style's `blend` (`normal` if unset), or erases with it. A
`smudge` or `wet` stroke with `effects` is an error.

**R3, at.** Changes coordinates for its children, which draw onto the current
target. The options compose as Canvas2D calls in the order `matrix`,
`translate`, `rotate`, `skew`, `scale`. The last three act about the local
`pivot`. A point sees scale first and matrix last.

**R4, clip.** The children draw onto the current target, restricted to the
clip shape or the union of shapes, with antialiased edges. Erase, blends and
smudges inside act on the target within the clip. `clipRule` tests each
member separately before union, including for a group's clip. The default
is `"nonzero"`. Mesh fills and stencil clips use the same triangulation
of nested rings, bridging holes before drawing the triangles.

**R5, group.** The children draw into a new transparent layer. Then, in order:
1. lighting, if the group is lit (R8);
2. effects, in their fixed order: color adjustments, blur, wash, hatching,
   paper, shader (alpha kept; dropped from material layers); glow and shadow are drawn beneath the result, made from the layer
   as it was before these effects;
3. the group's `clip` option;
4. `opacity`;
5. composite onto the outer target with `blend`.

This follows CSS (`filter`, `clip-path`, `opacity`, `mix-blend-mode`). A
group's layer covers its content's bounds grown by every effect's reach
(three Gaussian standard deviations, glow blur, shadow offset plus blur, wash bleed). Nothing is
cut except by the canvas edge.

**R6, mask.** The children draw into a new layer and the mask art into
another. The children's layer is kept in proportion to the mask layer's
alpha, and the result composites onto the target with `normal` blend. Both
parts are isolated: a smudge in either reads only its own layer. Effects in
the mask art shape the mask.

**R7, use.** A symbol holds a recorded subtree, a loaded image or a
block of pixels in its own coordinates. A use draws the symbol under the current transform plus a
translation to (x, y), into a new transparent layer, which composites with
the use's `opacity`, `blend` and `erase`. Brush widths, effect lengths
and text follow the transform of each use as if the subtree were drawn there;
under a non-uniform scale, brush widths scale by √|det|. A renderer may
reuse a raster only where the result matches replay (What a
renderer may keep), except a turned symbol's canonical layer, below. Under
a noncanonical transform, the symbol is drawn at its
canonical scale and resampled (What a renderer may keep). A symbol whose
drawing a renderer can keep as geometry (flat fills and plain strokes,
gradients, clips, text, `pixels` images, and such symbols placed in it opaque
and `normal`) may instead be drawn from that geometry under the use's
exact transform (`gpu/meshes.ts`). A stroke narrower than a device pixel
is drawn one device pixel wide with its paint faded by its width. The
translation part of a use's final device transform is rounded to
whole device pixels with or without caching. A boxed `image` uses its exact
fitted transform so fractional alignment survives. `slice` also clips the
scaled image to the requested viewport.

**Edge coverage.** The mesh pass tests triangles and stencil clips at
four hardware sample positions per device pixel and averages the samples
when resolving the batch. A single opaque solid edge on clear ground
can cover 0, ¼, ½, ¾ or all of a pixel. Opposite edges of a small circle
can hit different sample counts. Tiles integrate the area of the flattened
outline in each pixel, with curves flattened at the actual device scale.
Meshes flatten at the step described below. Fills left to ordinary
lowering inside a mesh use still use area coverage. Complex
`"evenodd"` fills use the clip shader's winding test, exact along x and
sampled in 64 horizontal bands per pixel, so parity is resolved before
coverage is averaged.

**R8, lit group.**
- **Materials are a second layer.** Alongside color, the children draw a
  material layer: per pixel, surface direction (from `bevel` and `relief`),
  `shine`, `emissive`, caster height and `receivesShadow`, with coverage.
  Shapes without a material draw flat matte. Material composites by coverage
  with normal blend, whatever the shape's blend; `erase`, `clip`, `mask` and
  `opacity` cut it as they cut color. Material values used for shading are
  per unit of coverage; the casting amount stays coverage-weighted.
- **Effects change color only.** Pixels a glow adds are emissive; pixels a
  shadow adds are flat matte. A smudge moves color only.
- **Lights.** Every `light` in the children, at any depth and inside placed
  symbols, lights the group, transformed by its use. A light in mask
  art does nothing and warns.
- **Shading.** color × ((1 − e)(ambient + the lights' sum, each blocked by
  casters between it and the pixel) + e), where e is the pixel's emissive
  amount. Light and ambient colors are sRGB values applied to linear surface
  color. `exposure` (stops) and `toneCurve` (an S-curve in linear light,
  monotonic at every strength) apply to the lit part; emission keeps its value.
- **Casters.** `castsShadow: true` stands 32 logical pixels high; a number is
  the height (0..1024; 0 casts nothing). A shadow ends where the ray from the
  floor to the light clears the caster's top. A pixel on a caster sits at its
  height, so only taller casters shadow it. A caster never blocks a light
  inside it. Soft shadows march through the caster layer blurred by 3 logical
  pixels; hard shadows read it unblurred. A caster's outline pixel mixes the
  visibility at both heights by each part's share. `receivesShadow: false`
  takes no shadow and is still lit.
- **Nesting.** A lit group inside a lit group is lit only by its own lights;
  to the outer group its finished color alpha counts as emissive.
- **Outside a lit group,** `material` is ignored silently, and a `light`
  warns in testing mode. `use(…, { material })` supplies a material to the
  symbol's shapes that have none.
- **Conventions.** Angles are degrees from +x, clockwise (y down), as `arc`.
  A point or spot light's `height` is its distance above the drawing plane; a
  directional light's `height` is an elevation slope (height ÷ 100). Spot
  cones accept up to 180°.
- Lighting happens before the group's effects (R5).

**R9, paper.** `paper(settings, children)` sets the paper for every brushed
stroke and every effect in its children (`brush.paper` and `effectsPaper` are
resolved apart, so a shape with `effects.paper` and no brush gets it too). A
nested scope wins. A group's `effects.wash` and `effects.paper` use the paper
of the scope around the group. The scope leaves no node in the scene: the walk
replaces it with its children. A symbol uses its own `paper` option (part of
its version), never the paper where it is placed.

## Coordinate spaces

| Thing | Space |
|---|---|
| Geometry, text, gradient positions | current coordinates (after `at`) |
| Plain stroke widths | current coordinates; under a non-uniform scale the pen stretches, as Canvas2D |
| Brush widths | current coordinates; the tip stays round, its width scaled by √\|det\| |
| Effect lengths and directions (blur, glow, shadow offset, wash bleed, hatch spacing and angle) | the coordinates where the group or shape is; an axis-aligned scale gives separate x and y sizes |
| Wash pigment, hatching lines, paper-effect texture | the coordinates where the group is |
| Brush paper grain | the coordinates at the brushed call, before any use |
| Brush randomness seed | a hash of the mark's geometry as passed to the call, or `gesture.seed`; never its order among other marks, the pixel ratio or the use |
| Light positions | current coordinates at the `light` call, then the use |

Put a panning camera's `at` outside a washed group and the pigment moves with
the world; put it inside and the pigment stays on the screen.

## Symbols

- **A version** is the key, `width`, `height`, `paper` and the values of
  `deps`. `d.symbol` returns the version for the current values and records
  it if it does not exist. Several versions of one key can live at once.
- **`deps`** are plain data, compared deeply by value. A function, class
  instance or cycle is an error naming the value. Omitted `deps` mean "never
  changes". Key scope is the figure.
- **Captured by value.** Every call captures its arguments at the call; a
  `pixels` version owns its finished bytes.
- **Body rules.** `control`, `cursor`, `log` and `snapshot` are errors inside
  a body. `d.width` and `d.height` are the symbol's box; `keepInside` keeps
  inside it; drawing outside it is kept.
- **Frames.** A `DrawingSymbol` handle belongs to the frame that asked for it; a
  handle from an earlier frame is refused at `use`.
- **`pixels`** makes exactly `width × height` pixels of straight RGBA, sampled
  bilinearly when placed.

## What a renderer may keep

The renderer decides what to keep; the figure has no say. It may keep:
- up to three 1024 × 1024 R8 glyph pages (3 MiB), shared by ordinary and
  mesh text in one renderer. A frame pins every page it needs before
  placing new glyphs. When a page fills, the least recently used unpinned
  page can be reused. Its cells lose their slots, including those referenced
  by kept mesh quads. Oversized glyphs and overflow when all pages are
  pinned use pooled textures for the frame. Release, device loss and failed
  frames discard the pages. `held` counts their textures and bytes.
- expanded brush geometry for a stroke whose data and transform scale are
  unchanged (the key omits the pixel ratio and uses exact values);
- a rasterized symbol whose version, scale, rotation, pixel
  ratio, paper and fonts are unchanged; a move by whole device pixels reuses
  it. Kept rasters are 2048-device-pixel tiles aligned to the corner of
  what the symbol draws (a symbol that reads its surroundings: its
  origin), so a small symbol drawn across its origin is one tile and its
  uses batch; a symbol with backdrop-reading content (`smudge`, `wet`) or
  effects that read their surroundings (hatching's tone range, wash bleed,
  blur near a tile edge) is kept as one raster over the tiles it can be seen
  in;
- a turned symbol's canonical layer (`scene/turns.ts`, `gpu/turns.ts`). A
  raster use outside any symbol's recording whose device linear part `L` is
  not `s·I` for a ladder scale `s = ratio · 2^(k/4)` draws the whole symbol
  once at `C = s·I`, `s` the smallest step at or above `L`'s larger singular
  value, over a fixed region (a conservative box of everything it draws or reads
  at `C`, nested symbols under their composed transforms and mask artwork
  included, rounded out and padded), and composites it through `L·C⁻¹` with bilinear sampling. When no
  step is within 2:1 of the smaller singular value, the layer would pass 4096
  device px a side or 8 M px, or the frame's turned and fixed layers (each placed one,
  kept or not: its texture, pooled working storage by size, and smear
  buffers) would exceed the lesser of 128 MiB and 16 RGBA canvas backing
  stores, the use draws at `L` as above. Effects inside run at `C`: shadow offsets round, σ
  caps apply and blur resolution is chosen there, and a wash, hatching or
  smear reads the whole fixed region; nested uses snap in `C`'s raster;
  a skew within 2:1 that `L` would refuse draws;
- inside a lit group, the color and material layers of a still subtree, but
  never the lit result while a light in the group changes;
- triangulated geometry for runs of a symbol's drawing at a flattening step
  (the octave at or above the transform's scale, at least 8 device px per
  unit). A program cuts runs at 128 siblings or a separate scope and may
  subdivide wide runs. Uses of the same recorded scope reuse its
  run arrays and their compiled chunks at that step. A new child list
  containing the same nodes gets separate runs.
- the layer of a large symbol (1,024 recorded nodes or more, nested
  symbols' included) drawn from that geometry under the same exact device
  transform over the same visible region two frames running. Such a symbol
  always draws into a layer of its own, so a frame that composites the kept
  layer gives the same bytes as one that draws it. A smaller symbol with
  at least 32 nodes can also keep its layer when a clip or use options
  already require isolation and the visible layer covers at most 16,384
  device pixels. The layer cache allows 256 compact layers and up to
  48 compact saves per frame. Both kinds count toward the raster budget
  and leave the cache after a frame without that use.

The recorder keeps up to an estimated 16 MiB of versions idle for more
than two frames, evicting the least recently used first. Versions held by
live SVG definitions stay available. The raster cache has a 32 MiB idle
budget including retained recordings. Mesh and raster caches each budget
six views at four bytes per device pixel, with a 16 MiB floor and ceilings
of 128 MiB for meshes and 256 MiB for rasters. Each keeps the latest
frame's working set even when it exceeds that budget.

A dropped version is recorded again when asked for. Cache keys
are 64-bit hashes of recorded data; a collision is the accepted risk. A
symbol that measured text is recorded again when fonts finish loading
(browser).

**Cache equivalence.** Within one runtime on one machine, a frame rendered
with caches, without caches, and after waking gives the same bytes, headless
and in the browser, including after a new GPU device. Every frame draws
all the visible tiles it needs, even on a cold cache.

## Sleep (browser)

- Offscreen, a figure stops its loop at once. After two seconds offscreen it
  releases its GPU resources (kept rasters, pooled textures, caches), keeping
  the model, params, frame counter, randomness and the last scene.
- Waking re-renders the kept scene without calling `draw`, so logs and
  snapshots neither repeat nor go missing. A resize re-places controls without
  calling `draw`. Web fonts finishing loading call `draw` again; that frame's
  logs can repeat.
- One GPU device per page, shared by every figure and destroyed with the last
  one. A lost device shows a notice and is recreated on the next wake or
  click.

## Testing mode

Headless rendering is testing mode. Its checks name the node by its path
(`group "room" > use symbol "citizen" at (240,360) > symbol "citizen" {…} > circle #4`)
and, for most, the figure line that made it.

| Check | Kind |
|---|---|
| Faint brushed marks (a readback of each mark's strongest pixel, before shape, group and use opacity) | warning |
| Labels overlapping in one frame (`overlay` text excepted); a missing glyph; an unknown font family | warning |
| Drawings off the canvas on every frame; unboxed text across the canvas edge | warning, after the run |
| A node made and not returned (at most 8 a frame) | warning |
| A symbol recorded differently with the same deps (checked on reuse in its first frame and the next two frames, then on the first request at least 30 frames after the last check) | warning |
| A symbol key that records a new version in every frame for over 30 frames, most of those from 30 frames ago not asked for again (poses that come back within half a second do not count) | warning |
| A turned symbol refused its canonical layer (size, or the frame's budget) | warning |
| A symbol on its own paper placed in a paper scope with other paper | hint |
| `light` outside a lit group or in mask art; a lit group with no light | warning (also in the browser) |
| A `pixels` fill left fully transparent | warning |
| Non-plain `deps`; `control`, `cursor`, `log` or `snapshot` in a symbol body; `smudge`/`wet` with effects, blend or erase; a node from an earlier frame; a child that is not a drawing | error |

The browser shows the recorder's warnings in the console without call sites.

## Parity

Four measures, never mixed. From
`beebox/docs/plans/dapple-scene/parity-criteria.md`, which holds the
reasoning:

1. **Repeatability.** Within one runtime on one machine, two renders of a
   scene are byte-identical, and cache equivalence holds.
2. **Appearance across runtimes** (headless against browser, same pixel
   ratio): flat fills, plain strokes, gradients, text and compositing have 99%
   of pixels within 4/255, excluding a 1-pixel band along edges; antialiased
   edges differ by under 0.15 coverage on average; brush marks, paper, wash
   and hatching have the same character by eye, mean luminance within 3% and
   texture contrast within 15% on 4× crops; lighting differs by under 3/255
   on average with no banding.
3. **Stability over time.** Still parts of a scene do not change frame to
   frame; a moving brushed shape's texture moves with it; a small edit
   changes only the pixels that shape and its effects reach, except that
   where two shapes' edges meet in a symbol drawn from geometry, the pixels
   may change when a node elsewhere in that symbol starts or ends a batch.
4. **Geometry against tiles.** For the representative parity scenes in
   `test/gpu/mesh-cases.ts` at zoom 0.5 to 4, no channel differs by more
   than 96/255, at most 5% of pixels differ by over 16/255, mean luminance
   stays within 1%, and a hairline's darkness stays within 25% of the
   tiles' along every 8 px with no gap. The global pixel limits do not
   generalize to dense small shapes. Four-sample coverage can differ from
   area coverage along much of the image (17.33% over 16/255 on the
   640-circle grid). For that grid the two mesh renders, with the same
   shapes baked into a chunk or in a separate scope, must match byte for byte.
