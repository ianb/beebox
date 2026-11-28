---
title: "canvas-loop: zoom without re-raster (pictures as GPU meshes) and picture tiles that keep no missing ink"
status: active
workstream: canvas-brushes
issues:
  - ../../../issues/features/2026-11-27-canvas-loop-large-picture-pan-cost.md
  - ../../../issues/closed/features/2026-11-27-canvas-loop-zoom-pan-and-outside-input.md
---
# canvas-loop: zoom without re-raster (pictures as GPU meshes) and picture tiles that keep no missing ink

A zoomable canvas-loop map stalls for 250–550 ms at every zoom step, because each kept picture is rastered again at the new scale. This plan draws a picture whose content is flat (fills, plain strokes, clips, text, images, nested flat pictures) from triangle meshes made once and kept on the GPU, under the placement's exact transform, so a zoom or pan changes only a transform. Content that needs a raster (brushes, effects, masks, lighting, backdrop-reading blends) keeps today's kept tiles. The plan first fixes a tile-cache bug that can keep a picture tile with ink missing. Two tile-path tracks (a spatial index, the second-frame GPU work) wait for profiling after the switch.

**Issues addressed:** `issues/features/2026-11-27-canvas-loop-large-picture-pan-cost.md` (cause 1: a kept picture re-processes its whole drawing when a new part scrolls into view; meshes need no per-tile walk); `issues/closed/features/2026-11-27-canvas-loop-zoom-pan-and-outside-input.md` (its open question "whether a re-raster on zoom can be avoided or made incremental": avoided for flat pictures). Searched `issues/` for `zoom`, `re-raster`, `kept picture`, `picture tile`, `tile`, `mesh`, `tessellat` with `canvas-loop`; the other hits (`2026-11-24-figure-html-layer-around-canvas.md`, closed run-tool and exploration items) do not touch raster cost.

## Design

No design section: the work changes how the renderer draws and keeps pictures. A sketch author changes nothing. A reader sees the same pictures with slightly different edge antialiasing, and zoom steps without a stall.

## Smallest fix and budget

**Measured before this plan** (`cli perf`, headless Chrome 150, 1512×945 at dpr 2; the benchmark is `canvas-loop/test/gpu/perf-map/`):

- Benchmark, one 36,000-call standing picture (`steps.json`): zoom 0.5→2 input→present p95 397 ms; 4 long animation frames (997 ms) in the run. Tiled variant (`steps-tiled.json`): 2 long frames (481 ms) while zooming.
- Headless `cli run --timing --ratio 2`, one frame per zoom step through all seven steps: CPU lowering 257–571 ms, encode up to 143 ms, GPU 21–83 ms per step.
- The Powderhorn map (a private scratch sketch; ground and top layers in 512 map-px tile pictures, standing art in 128 px ones): the `+` button input→present 235–277 ms; 9 long frames (2,466 ms) over the run.

**The spike** (commits `66b786a94`, `6c35cd152` on this branch; `src/gpu/mesh-compile.ts`, `mesh-pass.ts`, `mesh-place.ts`) drew opaque top-level flat pictures from kept meshes with 4× MSAA. On the benchmark: zoom input→present p95 397 → 37 ms, max 41 ms; no long frame in the run; zoom-step frames 5–14 ms CPU and 2–7 ms GPU; steady GPU at zoom 0.5 3.7 → 5.3 ms, at zoom 4 equal; JS heap as left 322 → 77 MB (after a forced collection 23 → 21 MB); GPU held 181 MB of tiles and pool → 248 MB of meshes, MSAA targets and pool. Pixels: no channel over 64/255; over 16/255 on 4.0% (zoom 0.5) to 0.4% (zoom 4) of pixels, all on edges; outlines thinner than about 0.6 device px broke into dashes. On the map only standing tiles qualified: ground tiles hold non-rectangular clips and `pixels` placements, top tiles hold gradients, so the `+` button stayed at 221–264 ms.

**Smallest fix:** Track 1 alone (the missing-ink bug). It does not touch the stall.

**Acceptance (the coordinator's target, 2026-11-28):** on the private Powderhorn map, the ground and top tile pictures take the mesh path (shown per picture key in `cli perf`), and the worst frame from input through settle is under about 50 ms for both the `+` button and a pinch, including the following frame and a first visit to a new flattening step. The benchmark (`steps.json`, `steps-tiled.json`) keeps its spike results. The first mesh milestone is measured on the map, not only on the benchmark.

**Chosen design**, three tracks now and two conditional: (1) nested tiles are never refused, so no tile is kept with a part missing; (4) pictures as GPU meshes, which replaces the stretched interim display the previous version of this plan proposed; (5) the contract and the comparisons that hold it. Track 2 (a per-version spatial index for tile lowering) and Track 3 (the second frame's GPU work) run only if profiling after Track 4 shows tile-path pictures still cost what they measured.

**Estimate:** Track 1 about 200 lines (source 60, tests 140). Track 4 about 2,600 (source 1,700: compile 700, pass and shaders 550, placement and lowering 250, caches and memory 200; tests 900). Track 5 about 350 (`RENDERER.md` and docs 150, comparison and determinism tests 200). About 3,200 changed lines: a **BIG CHANGE**, driven by a second drawing path for flat content and its parity work. **The boxholder approved this size and scope on 2026-11-28** (relayed by the coordinator: "Boxholder approved the full GPU-resident geometry path, including the BIG CHANGE size"). Generated output: the produced docs from `facts/`, about 20 lines.

**Uses of what changes:** `Lowering.#place` (`canvas-loop/src/gpu/lower.ts`) gains the mesh branch; `GpuRenderer.#encode` (`renderer.ts`) encodes mesh jobs; `Job` (`jobs.ts`) gains `mesh`; `PicturePlacer.#tileJob` (`place-pictures.ts:137`) gains Track 1's rule. Nothing outside `src/gpu/`, `src/browser/scene/surface.ts` and the perf tool changes signature. The `GpuRenderer` constructor gains one option, `meshes`.

## Stated preferences this plan trades against

- The boxholder, 2026-11-21 (quoted in `canvas-loop-picture-turns.md`): "we shouldn't have performance foot-guns"; "It's okay to change features to be more performance, even if it also changes the pixels rendered (but keeps the general _purpose_ of the tool; actual backward compatibility is not a requirement!)".
- The boxholder, 2026-11-28 (relayed with the spike brief): "small tweaky pixel changes are OK (pixels may differ slightly from today's raster path; the renderer contract may change). Determinism still matters: same input → same frame; prefer a design where every frame is exact over stretched interim frames." Track 4 draws every frame exactly; no frame depends on cache history.
- The boxholder, 2026-11-28, after the spike (relayed): the full mesh path is approved at its size; "Pixel differences of the kind you showed are fine." The coordinator's call on hairlines, on the boxholder's "this all seems good": "use a minimum drawn width with coverage-faded alpha so sub-0.6 px outlines look like today's smooth faint lines instead of beads (… flag if it turns out costly)".
- The boxholder, 2026-11-27: "if framerate drops but scroll stays smooth, that is acceptable — input-to-paint latency and pan smoothness matter more than sim fps". Track 4 adds about 1.5 ms of steady GPU at full zoom-out to remove the zoom stall.
- **Cache equivalence** (`canvas-loop/RENDERER.md:221`): "Within one runtime on one machine, a frame rendered with caches, without caches, and after waking gives the same bytes, headless and in the browser". Track 4 keeps it: meshes are a pure function of the recording and the flattening step, and `caches: false` compiles and uploads them every frame.
- **Minimal concepts** (boxholder memory "Minimize invented concepts; prefer primitives"): no sketch-facing option; one renderer option, `meshes`, for tests of the tile path.

## What already exists

- **Kept raster tiles.** `src/gpu/rasters.ts`: "Raster space is cut into a fixed grid of 2048 px tiles aligned to the corner of what the picture draws ... a tile's pixels depend only on the version, the linear transform, the pixel ratio and the tile". A new scale step lowers and rasters every visible tile again.
- **The refusal that keeps missing ink.** `place-pictures.ts:152`: `const job = canonical || isEmpty(lowered.rect) || this.#turned.drawAfresh(v, lowered.rect) ? lowered : { ...lowered, rect: EMPTY, items: [], clips: [] };` and `:163` `else job.keep = { version: v, key };`. A refused nested tile returns an empty job; its parent tile lowers without it and is kept under its exact key, so later frames reuse the parent with the nested ink missing.
- **Coverage today.** `src/gpu/atlas.ts`: "every piece of a frame gets a slot on a float page; one instanced draw per page adds each edge's exact signed area into its slot's pixels". Exact-area antialiasing, per shape, every frame its tile is drawn.
- **Stroke outlines.** `src/scene/geometry/stroke.ts:1-3`: "A plain stroke as a union of positively wound pieces ... one quad per segment, a wedge per join on the outer side, a cap per open end." Every piece is convex, and every point is a polyline vertex plus the half-width times a direction (segment quads `a ± n·hw`, wedges, round caps on a circle of radius `hw`).
- **Flattening.** `src/scene/geometry/flatten.ts:1-3`: "`scale` is the device pixels per unit ... and the chord error stays under TOL device pixels" (`TOL = 0.05`).
- **Simple-ring test.** `src/gpu/rings.ts:211` `isSimpleRing(ring)`: no edge touches or crosses another.
- **Gradients and images in the draw shader.** `src/gpu/shader-draw.ts` `paint(d, pix)`: linear `t = dot(l - p1, v) / dot(v, v)`, radial concentric with `scaleY`, stops interpolated unpremultiplied then premultiplied; `bilinear(...)` for `pixels` images with edge clamping.
- **Shared drawings.** `src/scene/recorder/children.ts`: "what a sketch passes is flattened into a list the node owns"; `src/scene/recorder/resolve.ts`: "A node comes back as it was unless one of these changed it". So one drawing reused in many picture bodies (the map's `layerOnce`) keeps its node objects; each body's child list is a new array.
- **Testing-mode checks that do not read pixels.** Hit tests walk the scene (`src/browser/runtime/hit-scene.ts`); text overlap uses recorded layout (`src/scene/recorder/text-checks.ts`); faint marks read brushed marks only.
- **The browser present loop.** `src/browser/scene/surface.ts` `#show` collapses queued frames to the newest; the runtime calls `draw` only when the model, params or input changed.

## Prior art (external)

- PixiJS keeps triangulated geometry in GPU buffers and draws it every frame under the camera matrix; repeated figures are instanced sprites from mipmapped sheets. Evaluated against the same map (numbers relayed 2026-11-28): zoom first changed frame 2–7 ms. Its thin outlines at full zoom-out look paler and softer. https://pixijs.com/8.x/guides/components/scene-objects/graphics
- Skia and Canvas2D draw strokes thinner than a device pixel as hairlines with coverage scaled by the width (the "hairline" path), so a 0.2 px line reads as a faint continuous line. Evaluated-only; the model for Track 4's minimum width.
- WebGPU: a multisampled render target and its resolve target must have the same size (https://www.w3.org/TR/webgpu/#render-pass-attachments); `depth24plus-stencil8` is a core format, `depth32float-stencil8` an optional feature (https://www.w3.org/TR/webgpu/#depth-formats); the 4-sample pattern is fixed by the specification (https://www.w3.org/TR/webgpu/#sample-count). Verified against the spec text.

## Ontology

- **Mesh path** (new): drawing a placement's flat content from kept meshes under its exact device transform. **Tile path**: today's kept raster tiles and turned layers.
- **Meshable** (new): a picture version whose body holds only kinds Track 4 retains (below). Decided once per version.
- **Chunk** (new): the compiled form of up to 256 consecutive nodes of one child list, in that list's coordinates, at one flattening step: a vertex and index buffer and a command list. Kept by the identity of its node sequence and the step.
- **Command** (new): one entry of a chunk's list in paint order: a triangle range with its bounding box; enter or leave a clip; an image quad; a nested placement; left-over nodes (text, and fills a mesh cannot hold) lowered every frame.
- **Flattening step** (new): `max(8, 2^⌈log2 s⌉)` device px per unit, `s` the largest singular value of the chunk's composed device transform. Chunks are made per step, never per zoom history.
- **Mesh batch** (new): consecutive mesh commands drawn in one 4× multisampled pass with depth and stencil, resolved into a layer.
- **Shape id** (new): each fill and stroke's position in a batch; its depth falls with the id, so a shape never blends over itself and later shapes land over earlier ones.
- **Minimum drawn width** (new): a stroke narrower than 1 device px is drawn 1 px wide with its alpha scaled by its true width.

## Tracks / scope

### Track 1: never refuse a nested tile; present again after a refused one

- **What.** The new-tile budget applies only to tiles of top-level placements. A nested tile (lowered inside another tile's body) is always admitted and charged. A browser frame that refused a top-level tile is presented again until none is refused.
- **Why.** Today a refused nested tile returns an empty job (`place-pictures.ts:152`), its parent is kept with the nested ink missing (`:163`), and later frames reuse the parent. Marking the parent incomplete instead (this plan's first draft) does not converge: the cross-model plan review traced a child that spends the budget and a parent then refused, so re-presenting repeats the same frame, and an all-refused parent enters the cache as a legitimate empty tile. Admitting nested tiles removes the case: a parent is either refused whole (nothing kept, its placement skips it this frame) or drawn with every part.
- **Direction.** For a top-level placement, `PicturePlacer.#tileJob` asks a new `TurnedLayers.fits(rect)` with the whole grid cell before lowering (no charge); a cell that does not fit is refused before anything inside it is lowered, so a refusal never wastes the budget on nested tiles that then go unencoded. A cell that fits is lowered, its nested tiles are charged without refusal (`TurnedLayers.charge`), and the tile is charged after. A refused job is not stored in the frame's shared `#drawing` map, so a nested placement of the same version and key lowers its own tile instead of reusing an empty one. `FrameStats.refusedTiles` counts this frame's refusals. The browser surface's `#present` (every present: frame, wake, resize) schedules one more present of the same retained scene when the frame refused a tile and no newer scene waits; sleep, loss and a newer scene end it. Each present admits at least its first new tile whatever its size (a reads-surroundings layer can pass the 64 MB floor alone; the cross-model diff review traced one that was refused on every present), and drawn tiles are kept, so a still scene converges; after 30 refusing presents in a row (of any scene, so an animation that keeps refusing a tile counts too), the next present draws everything still missing, whatever the budget, so no gap persists (the boxholder's decision, 2026-11-28: keep the budget for smooth frames, never leave a gap). Captures (`render`, `measure`: `cli run`, stills, tests) never refuse: a tile past the budget is drawn and named ("would wait for a later frame in a browser"). Test: a scene past the budget converges in the browser path to the capture's exact bytes, and a complete present draws it at once. Headless runs draw every frame anyway. `RENDERER.md`'s cache equivalence names the browser's deferred tiles as its one exception.
- **Vocabulary lock-ins.** `TurnedLayers.fits`, `TurnedLayers.charge`, `FrameStats.refusedTiles`.
- **Depends on.** `place-pictures.ts:152` and `:163`, quoted above. `TurnedLayers.drawAfresh` (`turns.ts:161`) refuses only past the frame's grid budget and names the picture, read. The surface's `#present` (`surface.ts:258`) runs for frames, wakes and resizes, read.
- **First implementation chunk.** All of it: a GPU test under a forced small new-tile budget (a parent picture holding nested pictures): the parent is never kept with a nested part missing; a refused top-level placement and a nested placement of the same version in one frame; repeated renders converge to the bytes of an unpressured render; a browser-surface test (fake renderer reporting a refusal once) presents again without a new `draw`.

### Track 4: pictures as GPU meshes

- **What.** A meshable picture placed outside any picture's recording and outside lit groups is drawn from kept meshes under its exact device transform, as one R7 composite. Non-meshable pictures keep the tile path.
- **Why.** The measured stall is rastering every visible tile again at each scale step. Meshes make the step a transform change, and every frame stays exact.
- **Direction.**
  - **Retained kinds.** Shapes with solid or gradient fill and a plain stroke (dashes included), normal blend, no erase, no effects; `background`; `at` (any affine); `clip` of one shape or a union, if every clip shape flattens to simple rings; `group` at opacity 1, normal blend, no effects, no lighting, no `clip` option (inlined: such a group composites as its children would); `place` of a `pixels` version (an image quad, its opacity applied to the quad); `place` of a meshable picture at opacity 1, normal blend, no tint, multiply or erase (an ordered instance: its commands drawn in place under the composed transform with the translation snapped, R7); text with solid fill and halo (glyph quads drawn in the batch, each glyph its own shape id; a gradient text is left over); a fill whose outline is not one simple ring after hole bridging (left-over). **Tile path** for the whole picture: brushes, effects, blends other than normal and erase on any node, masks, lit groups and lights, groups with opacity, blend or a clip option, nested pictures that are not meshable or are placed with opacity, blend, tint, multiply or erase. `debug` draws nothing.
  - **One R7 composite per placement.** A top-level placement whose placement is plain (opacity 1, normal, no tint, multiply or erase, no enclosing clip) draws its commands straight onto the target in order: source-over is associative, so this equals compositing its isolated layer. Any other placement draws into a layer job of its own (mesh batches and left-over items in order), and that layer composites once with the placement's opacity, blend, erase, tint, multiply and enclosing clip, as a tile does today. Consecutive plain placements on one target share mesh batches. Coverage resolves at batch ends: two shapes split across batches composite by their resolved coverage, as every shape does on the tile path today; within a batch, samples are shared. A nested picture is drawn as an ordered instance only when its commands at its step hold no left-over nodes (nested pictures' included), so no left-over ends a batch inside it; otherwise that placement is itself left over: lowered on the ordinary path (as a tile) in its place. By induction only the top picture's frame lowers left-overs. The ordered instance gets a fresh range of shape ids. The shape-id limit (below) may end a batch anywhere between whole shapes, inside an instance too; at 2^22 shapes a batch, the benchmark's 36,000 never reach it.
  - **Compile.** A version's child list is cut into chunks at content-defined boundaries: each node object gets a serial number when first seen (a `WeakMap`), and a chunk ends before a node whose serial is a multiple of 128, or after 512 nodes. Lists that share a run of nodes (one drawing reused in many tile bodies) then cut it at the same nodes whatever comes before it, and share those chunks. Chunk boundaries change no pixel: chunks are drawn in order in the same batches, so first-seen order affects only how much is shared. A chunk holds geometry in its list's own coordinates only: ancestor transforms and clips are commands outside it. `background` is a command of its own (its paint), drawn at the placing version's box under the placement's transform each frame, never baked. A container node (`at`, inlined `group`, `clip`) with more than 256 descendants compiles its children as their own chunk list under a transform or clip command; smaller containers are baked into the chunk. Fills: one simple ring is triangulated (a fan when convex, else ear clipping); several simple rings all wound one way are each triangulated and drawn as one shape (their union, by the nonzero rule; the shape id keeps overlaps from blending twice); simple rings of mixed winding that do not touch are cut into faces by nesting and winding, holes bridged in from their leftmost point to a visible ring vertex (`mesh-fill.ts`); every triangulation is checked against the faces' area, and anything else is left over. The map needed the first two: 1,304 two-ring and 434 three-ring dot paths per frame were left over, each ending a batch, until they were meshed. Strokes: the stroke pieces (`strokeRings`, `dotRings`) are recorded as anchor plus offset (`P + hw·u`): the pieces are made twice, at the weight and at twice the weight with half the flattening scale (so round joins and caps get the same number of points), and per point `hw·u = R₂ − R₁`, `P = 2R₁ − R₂`; a stroke whose two passes differ in point count draws unwidened. Each piece is fanned. Clips: each clip member must flatten to one simple ring (`isSimpleRing`); it is triangulated for the stencil. A clip with a hole or a crossing ring, or more than 250 nested clips, sends the picture to the tile path. Each chunk keeps its triangle ranges in groups of up to 64 shapes with a bounding box each, for culling. Before a chunk is compiled, its bounds come from `bounds.ts` (`geomBox` grown by stroke reach per node); a node without a conservative box makes the chunk always visited.
  - **Flattening.** Each chunk is compiled at the flattening step of its composed device transform (Ontology); a node under an `at` inside the chunk is flattened at that step times the `at`'s own scale (both keyed, so the first placement in an octave never decides later frames). A chunk at a new step is compiled when first drawn; only visible chunks are compiled. Whether a picture is meshable is decided per version from node kinds, and per (version, step) by flattening every clip member of the whole version at that step and testing it simple, before any chunk is drawn; so visibility, culling and chunk boundaries never change which path a placement takes.
  - **Paints.** Each chunk has a paint table (storage buffer): solid colour, linear or radial gradient (the stops and the inverse of the node's `at` composition, so gradients stay in the shape's own coordinates as `paint` does today), and for strokes the half-width. Vertices: position (f32), stroke offset (f16), paint index and shape id (u32): 20 bytes; indices 16-bit while a chunk has at most 65,535 vertices.
  - **Drawing.** A mesh batch is drawn in its place among the items of the layer that holds it (`draws.ts` ends that layer's pass, draws the batch, and starts it again), band by band, at most 512 rows a band: each band one pass with 4× MSAA colour plus `depth24plus-stencil8`, cleared, resolved, and composited over the layer with normal blend (a batch is opaque, normal and unclipped). A batch keeps no layer of its own, and the multisampled targets are one band tall and as wide as the widest batch (512 px steps). Ops run in every band; a shape range or glyph run whose box misses the band is skipped. Shape ids give depth `1 − (id + 1)/2^22`, compared `less`; ids are allocated per batch, a fresh range per chunk and per ordered instance, each range the chunk's whole shape count whether or not culling skips some of its groups, and a batch that would pass 2^22 ids ends between whole shapes and a new one starts. Clips: entering a clip at level `k` draws its triangles with stencil compare `equal k−1`, increment; leaving draws them with compare `equal k`, decrement (members of a union then count once per sample); colour draws compare `equal k`; stencil updates write no colour and no depth, cull no faces, and use one operation for both faces. A new batch replays the open clips' enters in order with their transforms. A culled enter jumps past its matching leave, and an entered clip narrows what can be seen to its device box until the leave, so a tile picture's shared body draws only what reaches its square. Consecutive draws of one chunk's contiguous ranges merge into one. Left-over nodes whose box is out of sight are skipped; the others end the batch; they are lowered on the ordinary path with their `at` and `clip` scopes rebuilt around them, then a new batch starts. Images sample the `pixels` texture bilinearly as `paint` does. Culling draws, in order, the shape groups whose device box (padded by 1 device px for widened hairlines) meets the visible region; a clip whose box misses skips past its leave.
  - **Minimum drawn width.** Per stroke vertex, the vertex shader measures the device half-width across the offset's direction: `hwd = hw·|det M| / |M·t|`, `t` the unit perpendicular to `u` (for a segment quad, the segment's tangent; exact for any affine `M`). Under 0.5 px it scales the offset by `0.5/hwd` and multiplies the premultiplied paint by `2·hwd`. Fills are not widened; anchor points (`u = 0`, a round fan's centre) do not move.
  - **Kept and freed.** Compiled chunks (CPU) and their GPU buffers are kept in a `MeshCache` the renderer owns, least recently drawn dropped first past 128 MB of GPU buffers plus 128 MB of CPU arrays, an entry's CPU and GPU parts dropped together (after `release({ keepCpu })` the CPU parts stay under their budget); chunks drawn in the current frame are pinned until its submit, so a frame whose working set passes the budget keeps it for that frame and trims after. Band targets (colour, depth-stencil and a resolve, 36 bytes per px; 57 MB at 3,072 px wide) are kept until unused for 120 frames; a narrower set goes once a wider one exists. The first build kept canvas-sized targets and a layer per batch: on the map 368 MB of targets and 181 MB of layers, about 650 MB held in all. Bands, batches drawn in place, text in the batches (which ends most batch splits on the map: 94 batches a frame became about 70, and glyph runs no longer need clip masks) and packed vertices brought the map to about 236 MB (meshes 83, targets 57, layers and atlases 66, images 30) with no long frame (the boxholder's target, 2026-11-28: near the tile path's ~200 MB). Exact-size targets, dropped whenever a frame did not use them, allocated new ones nearly every zoom frame on the map, and those frames took 50–100 ms. A minimum flattening step of 4 instead of 8 kept more steps and compiled visible chunks at an octave crossing in one 620 ms frame on the map, so 8 stays. `release()` (sleep, device loss) frees every GPU buffer and target; `release({ keepCpu })` keeps compiled chunks. `caches: false` compiles and uploads every frame and frees afterwards.
  - **Renderer option.** `new GpuRenderer(gpu, { meshes })`, default true. Tests of the tile path pass `false`, and `cli run --tiles` passes it, to compare the paths on a sketch. No global switch remains.
- **Vocabulary lock-ins.** `src/gpu/mesh-compile.ts` (`compileList`, `Chunk`, `Command`), `mesh-pass.ts` (`MeshPass`), `mesh-place.ts` (`MeshPlacer`), `MeshCache`; `GpuRenderer` option `meshes`; `FrameStats.meshes = { batches, shapes, chunksCompiled, uploadBytes }`; held bytes `meshBuffers`, `meshTargets`.
- **Depends on.**
  - R7's composite equals in-order drawing for a plain placement: source-over associativity, and per-sample stencil clipping (a sample is in or out, so clipping each shape equals clipping their composite). An enclosing clip applied through coverage (not per sample) is excluded: such placements get their own layer (cross-model review of the spike found the double cut).
  - Stroke pieces are `P + hw·u`: `stroke.ts` segment quads `[a[0] + nx, a[1] + ny, ...]` with `nx = -dy * hw`, read; joins and caps read in `joinAt`/`capAt` before the chunk.
  - Shared node identity across tile bodies: `children.ts` and `resolve.ts`, quoted above; the map's shared ground body confirmed by a scene survey of the spike (ground-tile bodies hold the same 79 polygon clips, about 1,300 flat shapes and 2 `pixels` placements).
- **First implementation chunk.** `MeshCache` with chunks and commands for flat fills, strokes (with the minimum width), gradients and `at`; the batch pass with depth; plain top-level placements; the renderer option; a GPU test comparing the mesh path with the tile path on a flat picture at three scales. Then clips, layers for non-plain placements, left-overs, images, nested placements, culling and memory, each with its case.

### Track 5: the contract and the comparisons

- **What.** `RENDERER.md` states the mesh path, and tests hold it.
- **Direction.**
  - **R7** gains: "A picture whose drawing a renderer can keep as geometry (flat fills and strokes, clips, text, images, nested such pictures) may be drawn from that geometry under the placement's exact transform, instead of rastered at its canonical scale and resampled; its edges are antialiased by 4-sample coverage, and a stroke narrower than a device pixel is drawn one device pixel wide with its paint faded by its width."
  - **What a renderer may keep** gains: "triangulated geometry for runs of a picture's drawing at a flattening step (the octave at or above the transform's scale, at least 8 device px per unit)".
  - **Cache equivalence** gains its one exception, the new-tile budget (Track 1); **Repeatability** is unchanged. **Stability over time** gains: "where two shapes' edges meet, the pixels may change when a node elsewhere in the same picture starts or stops a mesh batch".
  - **Parity** gains a fourth measure: the mesh path against the tile path, at zoom 0.5 to 4, over an opaque page: no channel over 96/255 (a 4-sample edge is within 3/8 of exact coverage; a black-on-white gradient stroke's edge measured 73); at most 5% of pixels over 16/255; mean luminance within 1%; and local hairline checks (below). Under a shear the tile path resamples a turned layer, so only the local checks apply there.
- **Tests.** In `test/gpu/mesh-cases.ts`, run by `renderer.gpu.test.ts` (one Dawn device per process, as every GPU case file): a mesh-versus-tile comparison over cases: the benchmark's art at three scales; gradients; dashes; a clip of a polygon and of a union; nested and disjoint clips (nothing drawn between); a crossing ring (left over, equal to the tile path); text under a clip; a `pixels` placement with opacity; a nested placement at a fractional translation (snap); a half-opacity placement of overlapping opaque shapes under an enclosing round clip (one composite); a batch split forced by an unrelated text node, checked at a clip edge against the tile path's result; an overlapping union clip, a clip with a hole (the picture takes the tile path; a pixel inside the hole is clear), a reflected clip, a forced batch restart inside nested clips, and a culled nested clip followed by a visible sibling; a shared body under two picture sizes, two ancestor transforms and a one-node prefix (pixels, and compile and upload counts); a `background` in a shared body under two picture sizes; hairlines of 0.2, 0.4 and 0.6 device px at several sub-pixel phases, two angles, and under a non-uniform scale and a shear, each checked locally: the line's summed alpha within 25% of the tile path's along every 8 px run, and no gap longer than 2 px. Determinism (`meshCache` in the same file): warm, `caches: false`, after `release()` (sleep), after `release({ keepCpu })`, and on another renderer with another first-use order give the same bytes, and each asserts its held bytes, compiles and uploads (so a cache that ignores the operation fails); a zoom history through steps 0.25 to 6 (across the 8→16 step) ends at a cold render's bytes. Not covered by a committed test: eviction under a forced small budget (the budgets are constants), shape ids seeded near the 2^22 limit (no hook), and browser against headless: measured once (`scratch` script, headless Chrome's WebGPU screenshot at ratio 2 against Dawn): every shape pixel identical; the differing pixels (1.4% over 16/255) are text, whose glyph rasters differ between the runtimes as they did before.
- **Vocabulary lock-ins.** The parity measure's thresholds above.
- **Depends on.** The parity suite's existing structure (the `flat 99.8% edge 0.014 max 24` lines it prints): read in its test output; its file is located when the chunk starts.

### Track 2 and Track 3 (conditional)

- **Track 2: a per-version spatial index for tile lowering.** Each new tile walks the whole drawing (54 ms per 2,048 px tile for a 36,000-call picture). After Track 4 the benchmark's and the map's large pictures take the mesh path. Run only if `cli perf` on the map after Track 4 shows tile-path lowering over 30 ms in a frame. Its design stays as written in this plan's history (commit `2440edaf8`): an index per child list over proven boxes, always-visit lists for unproven kinds, no index in pickup and lit scopes, byte-equality cases per proven kind.
- **Track 3: the second frame's GPU work.** The compositor's waits after a zoom frame (158–514 ms) followed large tile rasters. Run its measurement (submit stamp, compositor pairing) if the map after Track 4 still shows a following frame over 50 ms; its A/B then covers mesh resolves and uploads as well as tile copies.

## Could this be simpler?

- **Stretched interim frames (the earlier Track 4).** About 950 lines, but frames depend on cache history and soft frames show for several presentations; the boxholder prefers exact frames.
- **Meshes only for flat pictures with no clips, images or nested pictures (the spike).** The map's ground and top layers stay rastered; the `+` button stayed at 221–264 ms.
- **Compile per version without shared chunks.** The map's 96 ground tiles would compile and upload the same body 96 times (about 1,300 shapes each).
- **Analytic antialiasing instead of MSAA.** Matches today's exact coverage, but needs coverage across triangle seams and stroke joins per pixel; MSAA with the depth id is simpler and its differences are approved.
- **Clips as coverage masks** (today's clip pages) instead of the stencil. A coverage clip cut twice where a plain placement's shapes overlap at its edge; the per-sample stencil keeps one composite.

## Subplans

None.

## Failure modes

> **Critical gap (accepted with a guard):** a wrong eligibility rule draws a picture through the mesh path with ink the tile path would draw differently (a blend, an isolation). Guarded by the mesh-versus-tile comparison per retained kind and the tile path for every kind not listed.

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Track 1: a parent tile kept with a refused nested tile missing | Planned (forced small budget) | Nested tiles always admitted | Silent today; guarded after |
| Track 1: a still browser scene keeps a refused tile undrawn | Planned (surface re-present) | Present again while a tile was refused | Visible as a missing tile |
| A crossing or degenerate ring triangulated wrongly | Planned (crossing ring) | `isSimpleRing` before triangulation; else left over | Silent if wrong |
| Disjoint nested clips draw between them | Planned | Stencil levels: nothing passes | Silent if wrong |
| An enclosing clip cut twice | Planned (half-opacity under round clip) | Non-plain placements get a layer | Silent if wrong |
| A hairline breaks into beads | Planned (local hairline checks) | Minimum drawn width | Visible |
| More than 2^22 shapes in a batch | Planned (forced small limit) | Batch split | Silent (wrong overlap) if missing |
| Shared chunk keyed wrongly (two lists, different coordinates) | Planned (one drawing under two tile bodies and two `at` scales) | Key: node sequence and step; chunk in the list's own coordinates | Silent if wrong |
| GPU memory grows without bound | Planned (forced small budget) | 128 MB LRU; targets dropped when unused | Clear in `held` |
| Device loss or sleep leaves stale buffers | Planned (release and new device) | `release()` frees; chunks re-upload | Clear (error) if missing |
| A new flattening step compiles many chunks in one frame | Measured (sweep, first entry into each octave) | Only visible chunks compile | Clear (long frame) |
| Tile-path tests silently switch to meshes | Planned (`meshes: false` in tile tests) | Renderer option | Silent if missed |

## Agent-flow / user-flow edge cases

**Walk: a reader presses `+` once on the map.**
1. The button's press reaches `update`; the sketch sets its camera's zoom one step up.
2. `draw` places the ground, standing and top tile pictures under the new scale; `GpuRenderer.#encode` lowers the scene.
3. `Lowering.#place` asks `MeshPlacer` for each tile placement: the version is meshable (decided when first placed); the placement is plain, so its commands go straight onto the canvas job.
4. For each chunk, the flattening step for the new transform is the same octave as before unless the zoom crossed one; at a new octave the visible chunks compile once (CPU only).
5. The frame encodes a few mesh batches (text in each tile ends a batch), resolves and composites them, and submits. Input→present stays under about 50 ms.
6. Way out: zooming back reuses the chunks of that step if they are still kept; sleep frees GPU buffers and targets, and waking uploads again.

**Walk: a sketch author runs `cli run`.** The headless renderer takes the same mesh path; PNGs and transcripts are a function of the scene, as before. A test of the tile path constructs the renderer with `meshes: false`.

- Wrong tag / wrong field: not applicable; no sketch-facing option.
- Stale ref: a kept chunk whose nodes were dropped. ADDRESSED: chunks are keyed by node identity (weak references); a new recording makes new keys.
- Two agents touching the same card: not applicable; no box state.
- Hand-edit drift: not applicable.
- Fabricated free-form value: not applicable.
- Validation error UX: not applicable; nothing new is validated.
- Partial migration / transition state: none; the path is chosen per placement each frame.
- Stored state that never clears: compiled chunks and buffers are bounded by the 128 MB budget and freed by `release()`; node serials live in a `WeakMap`; Track 1 adds no state.

## NOT in scope

- Instancing many placements of one version in one draw call (each is drawn as an ordered instance; a later optimisation). The tile path drew 100 placements of one small picture as one instanced draw; the mesh path draws 100 ranges (`placeMultiply` now tests the tile path).
- Glyph quads kept between frames: a text's quads are made every frame (`lineQuads`), its glyph rasters kept per size by the glyph atlas. Revisit if per-frame text passes 3 ms.
- Brushes, effects, masks and lighting on the mesh path.
- Tracks 2 and 3 unless their conditions hold.
- The per-call cost of `v.picture` (deps `structuredClone`, `dataKey`, `sameData`).
- Splitting a single huge shape inside the renderer.

## Open design questions

- **Hairline width.** 1 device px is the plan's minimum. Lean: 1 px; if the local hairline checks show beading at 1 px, 1.5 px. Decided by the test, recorded in Track 5.

## Knowledge audits

No new agent-facing concept: sketches do not change. `facts/perf.yaml`'s large-picture fact changes its advice ("a zoom step still draws every visible tile again") to say that flat pictures zoom without re-raster and which content keeps the tile path; the produced `docs/perf.md` follows. No knowledge-audit entry: the advice does not change what an author writes, only what it costs.

## What will hold this after it ships

- GPU tests: `test/gpu/mesh-cases.ts` (Tracks 4 and 5) and Track 1's case in `raster-cases.ts`, run by `renderer.gpu.test.ts`; tile and turn cases construct the renderer with `meshes: false`, and three cost-warning runs use `cli run --tiles`'s option. No new tier.
- Measurement: `cli perf` with `test/gpu/perf-map/steps.json` and `steps-tiled.json`, and the private map, before and after; numbers in commit messages.

## Implementation order

1. Track 1: one commit.
2. Track 4, first milestone: what the map's ground and top tiles need (flat fills, strokes with the minimum width, gradients, `at`, stencil clips, `pixels` images, left-over text, `background`, plain and non-plain placements, shared chunks, culling, flattening steps), the renderer option, and the mesh-versus-tile test. Remove the spike's global switch. Measure the map's `+` and pinch here (Acceptance).
3. Track 4: nested placements, memory budget, caches-disabled and release.
5. Track 5: `RENDERER.md`, facts and produced docs, the determinism and parity tests.
6. Measure the benchmark and the map; decide Tracks 2 and 3.

Before fixing paths: `pnpm --dir beebox layout-check --explain canvas-loop/src/gpu` with the new modules imported only by `lower.ts` and `renderer.ts`; `pnpm doc-check` on commits that touch `RENDERER.md` and docs.

## Rollout shape

Tests first per track. No data shape changes and no migration. The mesh path is on by default in every runtime; tests of the tile path turn it off by option. Track 1 is on by default.
