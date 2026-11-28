---
title: "canvas-loop: cheap zoom steps and picture tiles that lower only what they show"
status: draft
workstream: canvas-brushes
issues:
  - ../../../issues/features/2026-11-27-canvas-loop-large-picture-pan-cost.md
  - ../../../issues/features/2026-11-27-canvas-loop-zoom-pan-and-outside-input.md
---
# canvas-loop: cheap zoom steps and picture tiles that lower only what they show

A zoomable canvas-loop map stalls for 250–550 ms at every zoom step and pays tens of milliseconds for each picture tile that scrolls into view. This plan makes a new picture tile visit only the parts of the drawing that reach it (a per-version spatial index), finds and cuts the GPU work behind the second long frame after a zoom, and lets a figure show its previous zoom level stretched while the new level is drawn over the next frames. It also weighs a different architecture, flat geometry kept on the GPU, against the stretched display.

**Issues addressed:** `issues/features/2026-11-27-canvas-loop-large-picture-pan-cost.md` (cause 1: a kept picture re-processes its whole drawing when a new part scrolls into view); `issues/features/2026-11-27-canvas-loop-zoom-pan-and-outside-input.md` (its open question "whether a re-raster on zoom can be avoided or made incremental"). Searched `issues/` for `zoom`, `re-raster`, `kept picture`, `picture tile`, `tile` with `canvas-loop`; the other hits (`2026-11-24-figure-html-layer-around-canvas.md`, closed run-tool and exploration items) do not touch raster cost.

## Design

No design section: the work changes how the renderer schedules and culls raster work. The one sketch-facing addition is Track 4's option on `v.at`; what a reader sees is the same picture, sharp again a few frames after a zoom step, with the previous level stretched during those frames.

## Smallest fix and budget

**Measured today** (`cli perf`, headless Chrome 150, 1512×945 at dpr 2, figure ratio 1.89, this workstream's runs):

- Benchmark `canvas-loop/test/gpu/perf-map/` with one 36,000-call standing picture (`steps.json`): a zoom step costs a 245–430 ms frame, of which `render.lower` is 140–320 ms; each new 2,048 px tile of that picture costs 54 ms of lowering (11 tiles, 595 ms). A pan that brings 2 tiles into view costs a 139 ms frame (lowering 108 ms).
- The same art as 256 px tile pictures (`steps-tiled.json`): panning has no long frame; a zoom step still costs 230–250 ms.
- The Powderhorn map (private scratch sketch; ground and top layers in 512 map-px tile pictures, standing art in 128 px ones): each settled zoom step and each `+` press costs one main-thread frame of 260–360 ms (`render.lower` 128–181 ms, `render.encode` 80–121 ms, `render.atlas` 52–62 ms), then a second frame of 160–550 ms with 10–25 ms of script. In the Chrome trace that second frame is the compositor's GPU thread waiting in `IOSurfaceImageBacking::WaitForCommandsToBeScheduled::Dawn` (four waits of 158, 254, 380 and 514 ms; the longest enclosing compositor task is about 550 ms). A headless `cli run --timing --ratio 2` of the same pinch reports, for one frame, 42.7 M device pixels in the rects of new tile jobs (ground 25 M, standing 11 M, top 6 M; nested picture tiles included) and 305 ms between the first and last timed pass, of which coverage, clip and draw passes are 119 ms. These numbers show GPU-side work; they do not yet say which operation costs it (Track 3 starts by finding out).

**Smallest fix:** Track 1, refusing a tile before lowering when it cannot fit the frame's budget. It saves only refused tiles' lowering and fixes no measured stall by itself.

**Chosen design**, four tracks: (1) the budget check before lowering; (2) a per-version spatial index so a tile visits only nodes that may reach it; (3) measure the second frame's GPU work, then apply the change that measurement selects (no tile copy, or a smaller grid for large pictures); (4) progressive zoom under `v.at({ progressive: true })`: the previous level stretched, the new level drawn under a per-frame budget, exact pixels once done. An alternative architecture, flat geometry kept on the GPU, is weighed in its own section; it does not replace Track 4 without a matched measurement.

**Estimate:** Track 1 about 220 lines of source and tests (incomplete jobs and their convergence tests); Track 2 about 550 (source 300, tests 250); Track 3 about 350 (source 150, tests 100, measurement tooling 100); Track 4 about 950 (source 550, tests 400). Authored docs about 150 (`RENDERER.md` R7, cache equivalence and parity, `facts/draw-pictures.yaml`, `facts/perf.yaml`, the produced docs). Generated output: none. About 2,220 changed lines in all: a **BIG CHANGE** by the skill's threshold, driven by Track 4's execution path for refinement work (explicit job roots, a re-present loop, the scope decision) and Track 2's index with its byte-equality cases. Tracks 1–3 alone are about 1,120 lines. The boxholder's approval of this size is needed before Track 4; Tracks 1–3 fit under the threshold.

**Uses of what changes:** `PicturePlacer.#tileJob` (`canvas-loop/src/gpu/place-pictures.ts:137`) has three callers in that file; `Lowering.#nodes` (`src/gpu/lower.ts:138`) is called from every container case in `#node` and from the picture-body `lower` closure (`lower.ts:89`); `RasterCache.texture` (`src/gpu/rasters.ts:126`) has one caller (`renderer.ts:172`); `TILE` (`rasters.ts:25`) is read by `gridPhase`, `spans` and `wholeLayer` in that file. The scene's `at` node gains one optional field. Nothing outside `src/gpu/`, `src/scene/` and `src/browser/` changes signature.

## Stated preferences this plan trades against

- The boxholder, 2026-11-21 (quoted in `canvas-loop-picture-turns.md`): "we shouldn't have performance foot-guns"; "It's okay to change features to be more performance, even if it also changes the pixels rendered (but keeps the general _purpose_ of the tool; actual backward compatibility is not a requirement!)". Track 4 changes pixels for a few frames after a zoom step, in a browser, inside a scope that asks for it.
- The boxholder, 2026-11-27 (relayed with the profiling brief): "if framerate drops but scroll stays smooth, that is acceptable — input-to-paint latency and pan smoothness matter more than sim fps".
- The boxholder, 2026-11-28 (relayed): "#1 zoom re-raster (show nearest kept scale stretched, raster new tiles over later frames under a budget / settle-level only; address R7 and determinism) and #2 per-version spatial index so tile lowering only visits intersecting nodes (pickup brushes exception)". Track 2 is that index; Track 4 is that display.
- **Cache equivalence** (`canvas-loop/RENDERER.md:221`): "Within one runtime on one machine, a frame rendered with caches, without caches, and after waking gives the same bytes, headless and in the browser". Tracks 1–3 keep it. Track 4 breaks it only for interim presentations of an opted-in scope in a browser; settled, cold and woken output stays equal to exact rendering byte for byte.
- **Determinism of cost warnings** (`canvas-loop-performance.md`, Constraints: counters "deterministic for a given render configuration ... and frame sequence"). Track 2 lowers fewer nodes, so some counters and diagnostics change; they stay deterministic.
- **Minimal concepts** (boxholder memory "Minimize invented concepts; prefer primitives"): Track 4 adds one option on an existing scope, not a camera object.

## What already exists

- **Kept raster tiles.** `src/gpu/rasters.ts:5-10`: "Raster space is cut into a fixed grid of 2048 px tiles aligned to the corner of what the picture draws ... a tile's pixels depend only on the version, the linear transform, the pixel ratio and the tile". Keyed per placement as `` `${linearKey(rm)}|${this.#ratio}` `` plus the tile corner (`place-pictures.ts:104`, `:114`). Grid geometry: `gridPhase` and `spans` both read `TILE` (`rasters.ts:54`, `:65`). Pictures that read their surroundings use fixed whole layers or an origin-phased union of grid cells (`rasters.ts:36`, `turns.ts:104`).
- **The per-frame new-tile budget.** `src/gpu/turns.ts:161` `drawAfresh(...[v, rect])`, called at `place-pictures.ts:152` after `const lowered = this.#lower(v, a);` (`:150`). Grid cache hits return before it (`place-pictures.ts:140-145`). Budget constants `turns.ts:42-44`.
- **Where a tile job's rect comes from.** `lower.ts:124-133`: the job's `visible = pad(a.here.visible, reach)` with the job's own effects' reach, and `job.rect = isEmpty(content) ? EMPTY : inter(pad(content, reach), visible)`. A picture tile's wrapper job has `effects: undefined` (`lower.ts:89`), so its rect lies inside the grid tile.
- **Composite through a residual transform.** `src/gpu/turns.ts` `compositeOf(...)` builds a scalar-inverse warp for a canonical layer (`m[0] / scale`, valid for uniform positive scales); the layer item samples it bilinearly with transparent black outside the texture (`gpu/shader-draw.ts`, `bilinear(..., false)`, per the plan review). Today the residual is never an enlargement (`src/scene/turns.ts:6-7`, "never enlarged").
- **Conservative reach per node.** `src/scene/bounds.ts:181` `nodeReach`; "A box may be larger than the ink, never smaller" (`bounds.ts:3-4`). The plan review found cases where it is not conservative for lowering's actual ink: text starts at the pen position while glyphs use the font's left bearing (`gpu/glyphs.ts:83`, `gpu/text.ts:47`); brush wobble is added in device space while the GPU applies it in brush space times the pixel ratio (`scene/brush/expand.ts:205`, `gpu/shader-brush.ts:166`); a `background` fills the picture's original ground whatever the enclosing `at` (`bounds.ts:203`, `lower.ts:148`); nested placements snap after composing translations (`bounds.ts:195`). Track 2 therefore trusts reach only for node kinds it proves.
- **Order-dependent state in lowering.** Pickup: `lower.ts:270`, "Before any visibility test, so every tile of a picture agrees"; `wantsPickup` (`src/scene/pickup.ts:125`) selects bristle paint bodies with positive pickup (smudge strokes take the whole-layer path through `picture-reads.ts`). Lights: `lower.ts:158`, lit groups gather every light. Diagnostics: node paths (`lower.ts:139`, `#path.inside` with the sibling index), work attribution by sibling index (`gpu/work-sources.ts`), brush-limit checks before visibility (`gpu/marks.ts:69`), clip pages from `job.clips` (`gpu/atlas.ts:59`).
- **Geometry kept one frame.** `src/gpu/geometry-cache.ts:100`. Measured in this workstream: keeping it indefinitely cut one scroll-in frame's lowering from 108 to 56 ms and added about 6 ms to every frame. Not changed here.
- **Tile copy into a kept texture.** `renderer.ts:171-173`: "A drawn picture tile moves into a texture of its own, kept between frames." Jobs encode children first into pooled textures (`gpu/jobs.ts:215`, `gpu/draws.ts`); `postOrder(root)` encodes only jobs reachable from the root's items (`gpu/jobs.ts:207`).
- **The browser present loop.** `src/browser/scene/surface.ts` `#show` collapses queued frames to the newest; the runtime calls `draw` only when the model, params or input changed (`browser/runtime/engine.ts`, `#step`, "an unchanged pair means an unchanged picture").
- **Byte-equality tests.** `canvas-loop/test/gpu/cache-cases.ts` renders each case warm, cold and uncached through the same lowering (helper at `cache-cases.ts:21`).

## Prior art (external)

- Tiled map viewers (Leaflet, OpenLayers) show the previous zoom level's tiles scaled while new tiles load, then swap them in: evaluated-only, the shape of Track 4. https://leafletjs.com/reference.html#gridlayer (`updateWhenZooming`).
- PixiJS keeps triangulated geometry in GPU buffers and draws it under the camera matrix each frame; repeated figures are instanced sprites from mipmapped sheets: evaluated-only, the model for Option G. https://pixijs.com/8.x/guides/components/scene-objects/graphics
- WebGPU zero-initialises texture contents before first use unless a render pass clears them or a copy fully overwrites them: evaluated-only, relevant to Track 3's direct draw. https://www.w3.org/TR/webgpu/#abstract-opdef-initialize-texture

## Ontology

- **Picture tile** (exists, `rasters.ts` `KeptTile`): one grid cell of a version's raster at one linear transform and ratio. Key `` `${linearKey(rm)}|${ratio}|${x0},${y0}` ``.
- **Grid side** (exists as `TILE = 2048`): Track 3 may make it `tileSide(v, rm)` for ordinary tiled pictures only, read by every grid calculation; whole layers keep 2,048.
- **New-tile budget** (exists, `drawAfresh`): bytes of new tile rasters per frame. Track 1 adds a check before lowering against the grid tile's rect.
- **Spatial index** (new, Track 2): per recorded child list, a grid of buckets over the children's proven boxes in the container's own coordinates, holding sibling indices in paint order, plus an always-visit list for children whose bounds are not proven. One per child list, whatever the scale or translation; freed with the recording.
- **Proven bound** (new, Track 2): a node kind whose device box this plan has shown to contain all the ink lowering draws for it.
- **Stand-in** (new, Track 4): for a top-level placement in a progressive scope, the previous step's kept tiles covering its visible region, joined into one temporary texture and stretched once through the residual warp.
- **Target step** (new, Track 4): the scale step a placement asks for this frame.
- **Refinement job** (new, Track 4): a target-step tile admitted under the progressive budget in a frame that shows the stand-in; encoded through an explicit root, not through the root's items.
- **Progressive scope** (new, Track 4): an `at` node with `progressive: true`; all its top-level placements switch from stand-ins to exact tiles in the same frame.

## Tracks / scope

### Track 1: refuse a tile before lowering, and never keep a tile with a refused part

- **What.** Skip lowering a tile the frame's new-tile budget cannot hold, and stop a picture tile that contains a refused nested tile from entering the cache.
- **Why.** `place-pictures.ts:150-152` lowers the tile, then asks `drawAfresh(v, lowered.rect)`; a refused tile's lowering is thrown away and done again next frame, and still counts in the per-key cost (`:159`). Worse, and already true today: a refused nested tile returns an empty job (`place-pictures.ts:152`, `{ ...lowered, rect: EMPTY, items: [], clips: [] }`), its parent tile lowers without it, and the parent is stored under its exact key (`:162`, `job.keep = { version: v, key }`). Later frames hit the parent and never revisit the child: the nested ink is missing for as long as the parent stays kept. The plan review found this; it also breaks cache equivalence, since a warm frame (hits charge nothing) admits what a cold one refuses.
- **Direction.**
  - **Incomplete jobs.** A job gains `incomplete: boolean`, set on a refused tile and on any job whose lowering placed an incomplete child. An incomplete tile job is drawn for this frame but not kept (`job.keep` unset), so the next frame lowers it again and admits what the budget then allows. A frame with an incomplete job asks for another presentation (the same re-present path as Track 4's refinement), so a still scene converges to the unpressured result.
  - **Early refusal.** Before lowering a grid tile, ask whether the grid tile's whole rect would fit (`fits(rect)`, no charge). The wrapper job's rect lies inside the grid tile (below), so the grid tile is an exact upper bound. If it does not fit, refuse without lowering (an incomplete job). If it fits, lower and keep today's exact `drawAfresh(v, lowered.rect)` afterwards, since nested tiles may have been charged meanwhile. A refused tile no longer counts in the per-key cost.
  - **Policy text** (`RENDERER.md`, the new-tile budget): a tile whose whole cell does not fit the remaining budget is refused even if its content would have fit; a tile with a refused part is not kept; refused work draws on later presentations until the frame is complete. Fixed and canonical layers keep their admission.
- **Vocabulary lock-ins.** `TurnedLayers.fits(rect: R): boolean`; `Job.incomplete`.
- **Depends on.** The wrapper's rect lies inside the grid tile: `lower.ts:89` passes `effects: undefined` and `region.visible` = the tile (`place-pictures.ts:116`, `region: { visible: tile, seen: tile }`); `lower.ts:128` `visible = pad(a.here.visible, reach)` with reach 0 for no effects; `lower.ts:133` intersects with it. Read. Refused nested tiles leave the parent stored: `place-pictures.ts:152` and `:162`, read.
- **First implementation chunk.** `Job.incomplete` with its propagation and the no-keep rule, `fits` and the early refusal, and GPU tests under a forced small budget: a parent picture holding nested pictures, presented cold, warm and with caches disabled, converges after repeated presentations to the bytes of an unpressured render; the refused tile's body is not lowered in the refusing frame (counted through `PicturePlacer`'s `lower` closure); a one-pixel tile after three full cells is admitted on a later frame and the settled bytes match.

### Track 2: a per-version spatial index for tile lowering

- **What.** While lowering a picture tile, visit only the children of each container whose proven device box meets the tile's visible region, plus every child whose box is not proven. Visit them in paint order with their original sibling indices.
- **Why.** Each new tile walks the version's whole drawing and fetches or builds every shape's geometry before `#draw` cuts it away (`lower.ts:229-231`, then `:327`). Measured: 54 ms per 2,048 px tile for a 36,000-call picture. A linear test over memoised boxes would still make about 36,000 checks per tile (396,000 for the measured 11 tiles); the index makes a tile cost about what lies in it.
- **Direction.**
  - **Index.** For a container's child list (the version's body, an `at`'s, a `group`'s without effects, a `clip`'s) with more than a threshold of children (start at 64), build once a uniform grid over the children's proven boxes **in the container's own coordinates**, each cell holding sibling indices; a box spanning more than 16 cells goes on the always-visit list. Kept per child-list object (a `WeakMap` on the recorded array), so one index serves every scale, translation and occurrence: the recorder may put the same drawing under two differently translated `at` nodes (`scene/recorder/children.ts:66`, per the plan review), and a local index answers both. A tile's query maps the tile's visible rect into the container's coordinates through the inverse of `here.matrix` (the bounding box of the four mapped corners, conservative for any invertible transform), grows it by the antialiasing margin converted to local units, and returns the union of the cells it meets and the always-visit list, sorted ascending. Children of smaller containers are tested linearly against their proven local boxes the same way. A singular transform skips the index (the whole walk).
  - **Proven kinds**, first: shapes without a brush and without effects (fill and plain stroke: the local geometry box from `geomBox`, `bounds.ts:57`, grown by `plainReach`, `bounds.ts:95`, which is in the shape's own coordinates as plain stroke widths are), and containers whose children are all proven (`at` through its matrix, `group` without effects, `clip` by its children). Everything else is always visited: text (left bearing), brushed shapes (wobble), effects (shadow offsets, glow), `background`, placements (snapping after composition), masks, lights. Kinds join the proven list one at a time, each with its own byte-equality case.
  - **No index**, the whole walk as today, in a picture that holds a pickup-wanting stroke (`wantsPickup`, memoised per version as `smearsIn` is in `turns.ts`), in a picture that reads its surroundings (`readsSurroundings`, `picture-reads.ts`), and inside a lit group or material lowering (`here.lights !== undefined || here.mat !== undefined`).
  - **Diagnostics.** Skipped children keep their sibling indices for `#path` and work attribution. Brush-limit checks and other per-node errors for a skipped node do not run in that tile: the same node is visited by any tile it reaches, and a node that reaches no tile was not drawn before either. Work counters that count lowered work (`brushed strokes prepared afresh`) can fall; tests pinned to counts are updated with the reason.
  - The issue's 1,800-ring canopy is one shape: a node-level index does not help it. That limit stays, and the large-picture fact in `facts/perf.yaml` keeps saying to split such shapes.
- **Vocabulary lock-ins.** `TileIndex` in a new `src/gpu/tile-index.ts`: `query(rect: R): readonly number[]`; `provenBox(node): Box | undefined` in `src/scene/bounds.ts`, in the node's parent coordinates (undefined: not proven, always visit); `holdsPickup(v): boolean` beside `wantsPickup`.
- **Depends on.**
  - A plain shape's local box (`geomBox`, `bounds.ts:57`) grown by `plainReach` (`bounds.ts:95`, stroke width, miters and caps) contains its fill and stroke ink: `shapeBoxUnder` (`bounds.ts:108`) builds the device box the same way, read. UNVERIFIED for hairlines thinner than a device pixel; the antialiasing margin and a byte-equality case cover it.
  - Skipping a proven node changes no byte of the tile: pickup and lights are excluded above; brush expansion is keyed by its inputs and coverage is placed relative to its piece, so atlas slots do not change pixels (plan review, `scene/brush/expand.ts:250`, `gpu/atlas.ts:59`). Proved by the byte-equality cases, not by reading alone.
- **First implementation chunk.** `provenBox` for plain shapes and their containers, `TileIndex`, the query in `#nodes` for picture-tile scopes with the exclusions above, and byte-equality cases in `cache-cases.ts`, each compared against the unindexed walk: the benchmark's standing picture at two steps; text with a large left bearing across a tile edge; a brushed stroke with wobble at ratio 2 across a tile edge; a `background` inside a translated `at`; a fractional nested placement; one child list placed under two `at` nodes whose translations land in different tiles; a rotated and an anisotropic `at` over an indexed list; a shape with a shadow and a glow across a tile edge; a bristle stroke with pickup whose source lies in another tile; a lit group whose light lies under an off-tile clip. Then `cli perf` on the benchmark: index build time, nodes visited per tile and lowering per tile, before and after.

### Track 3: find and cut the second frame's GPU work

- **What.** Attribute the GPU work behind the second long frame after a zoom, then apply the change the measurement selects.
- **Why.** The second frame is the compositor waiting on Dawn (waits of 158–514 ms) while the page's main thread is idle. Candidates: drawing new tiles (coverage, marks, draw passes), copying each new tile into a newly created kept texture (`renderer.ts:171-173`), texture creation and zero-initialisation, and compositing. The headless 305 ms span is first-to-last timed pass; subtracting the 119 ms of timed passes does not attribute the rest, and the 42.7 M pixels count every new tile job's rect (nested included), so the ratio to the 5.2 M visible pixels is not a measure of avoidable overdraw.
- **Direction.**
  1. **Measure.** In `cli perf`, stamp the real submit time (in `GpuRenderer.#encode`, after `queue.submit`) as well as the present's completion, and with `--trace` pair each submit with the compositor's next presentation event and Dawn wait on the GPU thread (the trace's `ImageTransportSurfaceOverlayMac::Present` and `WaitForCommandsToBeScheduled::Dawn`), and record per present the bytes copied into kept tiles, textures created, and bytes written by `writeBuffer`/`writeTexture`. Correlate the zoom frame's submit with the next frame's wait. Then A/B on the same zoom of the benchmark and the map: (a) skip the tile copy (draw straight into the kept texture), (b) a 512 or 1,024 px grid side for ordinary tiled pictures larger than one cell. Keep what lowers input→present and the second frame's wait.
  2. **Direct draw** (if selected). Give the tile's wrapper job an exact-size destination after traversal: `encodeJob` renders that wrapper into a texture the cache allocates for it, registered for cleanup on failure at once and stored only after the frame's error checks pass; child jobs and backdrop reads keep pooled intermediates. Tests: a failed encode frees it; caches disabled destroy it; two placements of the fresh tile share it.
  3. **Smaller grid** (if selected). `tileSide(v, rm)` for ordinary tiled pictures only, read by `gridPhase`, `spans` and the tile key; fixed whole layers and the origin-phased union for surroundings-reading pictures keep 2,048 so their read domains do not change. Tests: a picture crossing the size threshold between steps, negative corners, fixed-layer refusal, and bytes under the old and new grids for a plain picture (equal) and a washed one (unchanged path).
- **Vocabulary lock-ins.** `FrameStats.copies` grows into `{ tileCopyBytes, texturesMade, uploadBytes }`; `tileSide` if selected.
- **Depends on.** The probe's `submitted` is stamped after `present()` resolves, which waits on error scopes (`browser/perf-probe.ts`, `renderer.ts:149,178`): read; hence the new stamp. A timestamp query cannot time a standalone copy or a host `createTexture` (`gpu/timing.ts:41,70` pass-descriptor writes only): read; hence counts and A/B rather than a new pass kind.
- **First implementation chunk.** The measurement in direction 1 and its A/B runs; the numbers go into this plan before direction 2 or 3 starts.

### Track 4: progressive zoom under `v.at({ progressive: true })`

- **What.** Inside an `at` scope marked `progressive`, in a browser, a top-level placement whose tiles at its target step are not all kept shows a stand-in: the previous step's kept tiles covering its visible region, joined into one texture and stretched once. Target-step tiles are drawn as refinement jobs under a per-frame budget, the scene is presented again without advancing the sketch until they are done, and then every placement in the scope switches to exact tiles in the same frame.
- **Why.** A zoom step on a large map costs one or two frames of 250–550 ms during which input waits (input→present up to 986 ms after a 2.4× pinch). The Powderhorn map fakes a pinch preview because the renderer never enlarges a kept raster (`src/scene/turns.ts:6-7`, "never enlarged"): it freezes the view behind a dimmed "Zoom ×2.8" overlay and applies the zoom 0.18 s after the gesture (relayed by the map's author, 2026-11-28; UNVERIFIED in its private source). With progressive scopes the sketch applies each pinch step to its camera at once.
- **Direction.**
  - **API.** `v.at({ translate, scale, progressive: true }, children)`, recorded and validated with the other `at` options (`scene/recorder/options.ts`) and carried on the scene's `at` node into lowering. A sketch puts its world camera in the scope and its fixed overlays outside it. The renderer option `progressive` (browser surface only) enables approximate presentation; `cli run`, `examples:check` and `bbx figure run` construct the exact renderer and ignore the node field. `cli perf` (a browser page in headless Chrome) does take the path, which is what lets it measure the feature.
  - **Eligibility.** Only top-level placements (outside any picture recording, not in a lit group or material lowering) at a uniform positive ladder scale, so the stand-in is never stored inside a parent's kept tile and `compositeOf`'s scalar inverse is valid.
  - **One decision per scope and frame.** The scope remembers its **source step**: the step at which all its members last drew exactly. Its **members** this frame are the eligible placements whose version has kept tiles at the source step (`RasterCache.peek`: no age refresh, no hit count); other placements in the scope (a new tile picture scrolled in, a moving sprite's new pose) draw exactly at the target step under the ordinary budget, as today. If the members' source tiles do not cover their visible regions (a zoom out past what was drawn, a pan during zoom), the whole scope draws exactly this frame, as today. Otherwise every member is shown from the source step in one stand-in.
  - **Stand-in.** The members' source-step tiles that meet the visible region are copied without filtering, at their placements' snapped offsets and in paint order, into one temporary texture in the source step's raster space (members of one scope share its linear transform), and that texture is composited once through the residual warp. Adjacent clipped tile pictures (the map's squares) therefore filter as one image, with no half-alpha seam at their fractional boundary. The temporary texture is at most the visible region at the source step (no larger than the canvas's backing store there); its copied bytes count against the progressive budget, and the chunk measures its peak temporary storage (with the pinned target tiles) through a zoom step on the map before the budget is calibrated. Placement opacity and blend other than normal at full opacity make a placement a non-member (drawn exactly), so one composite of the joined texture equals what the members showed at the source step.
  - **Sources stay alive.** Tiles actually composited into the stand-in are marked placed (their age refreshed), so the idle budget does not drop them while they are on screen; tiles only probed are not.
  - **Refinement.** Admitted target-step tiles (nearest the visible centre first) are lowered and encoded through an explicit list of refinement roots in `GpuRenderer.#encode`, stored in the cache, and pinned against eviction until the scope switches. The progressive budget is in tile pixels (machine-independent), calibrated so a frame stays under about 16 ms on this machine; a single tile larger than the budget is admitted alone in a frame. When a frame leaves refinement pending, the surface presents its retained scene again on the next animation frame without calling `draw`; a newer target step supersedes the pending one (tiles drawn stay kept), and sleep or device loss cancels it.
  - **Switch.** The frame in which every member has all its visible target-step tiles kept, the scope draws exactly and the target becomes its source step. Members never show two steps in one frame; non-members drawn exactly beside a stretched stand-in are the accepted mix (small, changing pictures over a stretched background). Separate scopes switch independently.
  - **Memory.** Before calibrating, measure held raster bytes through a zoom step on the map (frame 33 of the headless run held 274 rasters, 239 MB, near `BUDGET`, `rasters.ts:82`). If keeping the stand-in step and the pinned target step does not fit, the scope falls back to exact drawing for that step.
  - **Rules text.** `RENDERER.md` R7 and *Cache equivalence* gain: "In a browser, inside an `at` scope with `progressive`, the scope's placements whose tiles at their scale step are not all kept may be drawn, until they are, from the scope's kept tiles of its last exact step, joined and resampled through the residual transform. Settled, cold and woken frames equal exact rendering byte for byte; `cli run` never draws this way." *Parity* measure 1 (repeatability) and measure 3 (stability over time, `RENDERER.md:267`, `:276`) gain the same exception: during refinement, presenting one unchanged scene twice can give a soft frame and then a sharp one. `src/scene/turns.ts`'s header gains it too.
- **Vocabulary lock-ins.** `progressive` on `AtOptions`; renderer option `progressive: boolean`; `RasterCache.peek`, `RasterCache.pin`; `PROGRESSIVE_PIXELS` in `turns.ts`; the present result's `pending: boolean`.
- **Depends on.**
  - `postOrder(root)` encodes only jobs reachable from the root's items (`gpu/jobs.ts:207`, per the plan review; read before the chunk): hence explicit refinement roots.
  - The runtime does not call `draw` while the model is unchanged (`browser/runtime/engine.ts`, `#step`): hence the surface's own re-present loop.
  - Warped layers sample with transparent black outside the texture (`gpu/shader-draw.ts`, `bilinear(..., false)`, per the plan review): hence the joined temporary texture rather than per-tile warps.
- **First implementation chunk.** After the boxholder approves the plan's size: the `progressive` option on `at` through recorder and scene, `RasterCache.peek`, and tests. A GPU test with the renderer option set: two adjacent clipped tile pictures over a contrasting background, zoomed one step, where the stand-in equals the source-step render of both stretched as one image (no seam). A browser-surface test (fake runtime, one `+` input, then no model change), where the surface presents again on its own until convergence, no frame admits more than the budget except a lone oversized tile, and the converged frame equals an exact render byte for byte. A moving-viewport case: a pan during refinement that uncovers a tile picture with no source-step tiles, which draws exactly while members stay stretched, and a pan past the source coverage, which draws the whole scope exactly.

### Option weighed against Track 4: keep flat geometry on the GPU

**The comparison.** The map's author reimplemented the Powderhorn map in PixiJS over the same art and simulation modules (private scratch, `scratch/map-pixi/`, driver `perf/driver.ts`; numbers relayed 2026-11-28, UNVERIFIED by this plan's author), with the same Chrome, viewport and script:

| | PixiJS | canvas-loop |
|---|---|---|
| Pan: gap between shown frames p50/p95/max | 8.4 / 10 / 18 ms | 16.7 / 23.8 / 37 ms |
| Input→present p50/p95/max | 15 / 19 / 26 ms | 27 / 43 / 63 ms |
| Main thread per frame | 0.6 ms | 3.4 / 5.2 / 26 ms |
| Zoom button, first changed frame | 2–7 ms | 210–390 ms, plus a 300–400 ms raster frame |
| JS heap | 195 MB | 686 MB |

PixiJS triangulates each shape once, keeps the triangles in GPU buffers, and draws them every frame under the camera matrix; a zoom changes one uniform. Repeated figures are instanced sprites from baked, mipmapped sheets. Its visible weakness: outlines thinner than a device pixel, fully zoomed out, look paler and softer than canvas-loop's re-rastered tiles. The picture-book map's art is almost all flat fills and plain strokes: searched the map's modules for `brush:`, none in the `street-*` files; effects appear only in its shops module.

**Option G.** Inside a picture placed under a scaling transform, draw flat shapes (fill and plain stroke, no brush, no effects, no backdrop-reading blend, not in a lit group or mask) from geometry kept per version in picture coordinates on the GPU, transformed each frame; everything else stays on the tile path. canvas-loop already flattens and keeps rings per linear transform (`gpu/shape-geometry.ts` `fill`/`stroke`, keyed by `linearKey(m)`; `geometry-cache.ts`, "translation is added afterwards"); G keys them in picture space and draws coverage per frame instead of rastering tiles.

**What each choice does to the rules.**

- *Track 4.* Interim frames depend on cache history, so cache equivalence and R7's "may reuse a raster only where the result matches" gain an exception for them. `cli run` never takes the path. Settled frames are byte-identical to today's.
- *Option G.* Determinism holds only under conditions the design must meet. R7 replays a placement in isolation and composites it once: two overlapping opaque flat shapes in a half-opacity picture must give half opacity in the overlap, not three quarters, and a flat, brushed, flat sequence keeps its order and backdrop, so G draws a placement's eligible content into one isolated layer per placement, not straight onto the target. Flattening today targets about 0.05 device pixels at the transform's scale (`scene/geometry/flatten.ts`, `gpu/shape-geometry.ts`), so a mesh made at the first zoom seen would make pixels depend on history; meshes must be keyed by the scale step (rebuilt at a step change, cheaply, without rastering) or one fixed mesh must carry a stated error bound. With that, every frame is a function of the scene: cache equivalence and headless determinism hold. The pixels still change against today's: coverage from geometry at draw time, not from a raster at the step, so R7's "drawn at its canonical scale and resampled" no longer describes flat shapes. The parity thresholds in `RENDERER.md` compare browser with headless and would both pass on the same changed outline, so G needs its own comparison against today's renderer across zoom. Hairlines at small scale need a minimum-coverage rule.
- *Cost.* Track 4 is about 900 lines inside existing modules. G is a second drawing path for flat shapes with its own batching, antialiasing rule and parity work: over 2,000 lines by any estimate, its own plan. Per frame, G costs GPU fill for every visible flat shape instead of one quad per tile; it also removes per-frame main-thread time that Track 4 leaves untouched.

**What the comparison does and does not show.** It changes batching, sprite baking, mipmapping and the renderer at once, and canvas-loop also waits for its 1/60 s simulation step before drawing (`browser/runtime/frame-clock.ts`), so the gaps in the table cannot be attributed to retained geometry alone; the PixiJS driver's endpoints were not checked against `cli perf`'s. It supports investigating G, not replacing the requested Track 4.

**Lean.** Track 4 stays in this plan as requested. G becomes a separate investigation: a spike that draws the benchmark's standing picture's flat shapes as GPU geometry inside canvas-loop, measured with `cli perf` against the same scene through Tracks 1–4 and compared with today's pixels across zoom 0.5 to 4. If it wins, its own plan follows and may retire Track 4.

**Heap.** A relayed observation: canvas-loop's JS heap at 686 MB against PixiJS's 195 MB for the same map. It is a finding of its own. (The 239 MB of kept rasters in the headless `--timing` run is GPU texture memory, not JS heap, and identifies no retainer.) Candidate holders: every live picture version's recorded nodes (`scene/recorder/pictures.ts`), coverage geometry kept per linear transform (`geometry-cache.ts`), and per-frame scene objects awaiting collection. The breakdown is UNVERIFIED; it needs a heap snapshot by retainer and goes in its own issue.

## Could this be simpler?

- **Docs only** (the issue's alternative). Done in this workstream (`facts/perf.yaml` `perf-large-picture-tiles`). It does not help zoom: the tiled benchmark still costs 230–250 ms per step.
- **Keep geometry longer** instead of an index: measured, it halves one scroll-in frame and adds about 6 ms to every frame.
- **A linear reach test instead of an index.** About 36,000 checks per tile; the requested index makes visits proportional to what is in the tile. The linear test stays for containers under the threshold.
- **Debounce in the sketch** (the map's workaround): input still freezes for the full re-raster when the zoom applies, and every author must write it, against "no performance foot-guns".
- **Per-placement switching** instead of per-scope: simpler, but adjacent tile pictures would show two scales at once across roads and labels; the scope switch costs one set of pins.

## Subplans

None. Option G, if chosen, gets its own plan.

## Failure modes

> **Critical gap (accepted with a guard):** Track 2 skips only nodes with proven boxes; a wrong proof loses ink at a tile edge silently. Guarded by byte-equality cases against the unindexed walk for every proven kind, added with the kind.

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Track 1: a refused cell starves a tile under repeated pressure | Planned | Refused tiles draw on later frames | Clear in `--timing` (named) |
| Track 2: a proven box misses ink | Planned (byte-equality per kind) | Unproven kinds always visited | Silent; a seam |
| Track 2: pickup or lights differ per tile | Planned (pickup bristle, lit group cases) | No index in those pictures and scopes | Silent if the gate is wrong |
| Track 2: a shared child list answers for the wrong occurrence | Planned (shared list under two translations) | Index in local coordinates, queried per occurrence | Silent if wrong |
| Track 2: a per-node error or counter changes | Existing counter tests | Documented; pinned counts updated | Clear |
| Track 3: a direct-draw tile texture leaks on a failed frame | Planned | Registered for cleanup at allocation | Silent if missing |
| Track 3: a smaller grid changes a washed picture's read domain | Planned | Whole layers keep 2,048 | Silent if missing |
| Track 4: refinement never runs in a still sketch | Planned (one `+`, no model change) | Surface re-present loop | Visible as a soft picture |
| Track 4: a stand-in is stored inside a parent's kept tile | Planned | Top-level placements only | Silent if missing |
| Track 4: seams or double opacity at stand-in tile edges | Planned (versus one stretched image) | Joined temporary texture, one composite | Silent if missing |
| Track 4: eviction drops target tiles mid-refinement | Planned (forced eviction) | Pins; fall back to exact | Clear (long frame) |
| Track 4: members' source tiles do not cover the view (zoom out, pan during zoom) | Planned (moving-viewport case) | Whole scope draws exactly this frame | Clear (long frame, as today) |
| Track 4: a placement with opacity or a blend is shown in the joined stand-in | Planned | Such placements are non-members, drawn exactly | Silent if the rule is missed |
| Track 1: a parent tile is kept with a refused nested tile missing | Planned (cold, warm, uncached convergence) | `Job.incomplete`, not kept | Silent today; guarded after |

## Agent-flow / user-flow edge cases

**Walk: a reader presses `+` once on the map (Tracks 2–4, world under `v.at({ ..., progressive: true })`).**
1. The button's press reaches `update` as an `html` message; the sketch sets its camera's zoom one step up.
2. `draw` places the tile pictures under the new scale inside the progressive scope; `GpuRenderer.#encode` lowers the scene.
3. The scope's members (the tile pictures with kept tiles at the scope's source step) find their target-step tiles not kept; `RasterCache.peek` confirms the source tiles cover their visible regions; the scope joins those tiles into one texture and composites it stretched. The people and vehicles drawn in the same scope are non-members and draw exactly (small pictures). Target-step tiles are admitted as refinement jobs under the progressive budget; Track 2 makes each walk only what reaches it.
4. The frame submits in a few milliseconds; the reader sees the map enlarged and soft. The present result says refinement is pending.
5. The model does not change, so the runtime does not call `draw`; the surface presents its retained scene again each animation frame, drawing more refinement jobs each time.
6. When all visible target-step tiles of all members are kept, the next presentation draws the scope exactly and the target becomes its source step; the reader sees the whole map sharpen at once. Pins are released.
7. Way out: a second `+` before step 6 makes a newer target; tiles drawn for the first stay kept for later; refinement continues for the newer step. Leaving the page (sleep) cancels refinement; waking draws the retained scene exactly.

**Walk: a sketch author runs `cli run` with the option.** The headless surface builds the exact renderer; every frame draws its tiles in full; PNGs and transcripts equal a run without the option.

- Wrong tag / wrong field: `progressive` on an `at` with no pictures. ADDRESSED: only top-level placements' tile paths read it.
- Stale ref: stand-in tiles evicted between frames. ADDRESSED: `peek` runs each frame and falls back to exact.
- Two agents touching the same card: not applicable; no box state.
- Hand-edit drift: not applicable.
- Fabricated free-form value: not applicable.
- Validation error UX: a non-boolean `progressive`. ADDRESSED: the recorder's option validation names the call (`scene/recorder/options.ts`), as for other `at` options.
- Partial migration / transition state: none.
- Stored state that never clears: pins clear at the scope's switch, on a newer target, on sleep and on device loss; the index is freed with the recording; `RasterCache`'s transform index clears with its tiles.

## NOT in scope

- Option G: a follow-up spike and, if it wins, its own plan.
- Keeping geometry longer (`geometry-cache.ts:100`): measured net loss.
- A runtime-owned camera object: the `at` option is enough.
- Progressive drawing in `cli run`: exact and deterministic stays the rule there.
- The per-call cost of `v.picture` (deps `structuredClone`, `dataKey`, `sameData`: about 375 ms in an 11 s map run): a separate small fix.
- The heap (686 MB) and GC pauses: their own issue.
- Splitting a single huge shape (the 1,800-ring canopy) inside the renderer.

## Open design questions

- **Option G as a follow-up investigation.** Lean: after Track 4, a spike inside canvas-loop with a matched `cli perf` A/B, as described in its section. Needs the boxholder's go-ahead; does not block this plan.
- **Grid side, if Track 3's A/B selects it:** 512 or 1,024. Lean: whichever lowers the map's input→present more, measured.

## Knowledge audits

Track 4's `progressive` option is an agent-facing concept: a sketch author must put it on a zoomable camera scope. It gets a fact in `canvas-loop/facts/draw-pictures.yaml` and a line in `facts/perf.yaml`'s large-picture fact; those docs reach boxes through the generated box docs (`beebox/test/core/docs-gen/package-docs.canvas-loop.test.ts`). A `knows_directly` entry in `beebox/src/dev/knowledge-audits.yaml` ("a zoomable map sketch puts `progressive: true` on its camera `at`") runs before landing Track 4. Tracks 1–3 add no concept.

## What will hold this after it ships

- Tracks 1–3: GPU tests in `canvas-loop/test/gpu/` (byte-equality cases in `cache-cases.ts`, run by the existing `*.gpu.test.ts`) and unit tests for `TileIndex.query`, `provenBox`, `fits` and `tileSide`. No new tier.
- Track 4: GPU tests with the renderer option set (convergence with no model change, stand-in against one stretched image, budget per frame, eviction fallback), and a recorder test for the `at` option. A stretched frame's look is checked once by eye on a PNG crop.
- Measurement: `cli perf` with `test/gpu/perf-map/steps.json` and `steps-tiled.json` before and after each track; numbers in each commit message.

## Implementation order

1. Track 1: one commit.
2. Track 2: `provenBox` and `TileIndex` with unit tests; the query in lowering with the byte-equality cases; `cli perf` numbers. Two or three commits.
3. Track 3: the measurement and A/B (numbers recorded in this plan); then the selected change. Two commits.
4. The boxholder's approval of the plan's size (a BIG CHANGE with Track 4). Then Track 4: the `at` option; `peek`, `pin`, the scope decision and the joined stand-in; refinement roots and the re-present loop (Track 1's incomplete frames use the same loop); the budget; `RENDERER.md` and docs. Four or five commits.

Before fixing paths, from `beebox/`: `pnpm layout-check --explain canvas-loop/src/gpu` with a stub `tile-index.ts` imported by `lower.ts` (a new helper only `lower.ts` reaches may form a unit with it; the explain output decides its directory), and `pnpm doc-check` on commits that touch `RENDERER.md` and docs.

## Rollout shape

Tests first per track, as listed under *What will hold this*. No data shape changes and no migration. Tracks 1–3 change no sketch-visible behaviour except cost counters and refused-tile timing, and are on by default. Track 4 is off unless a scope opts in, and `cli run` never uses it.
