---
title: "dapple stills Phase 2: tiled levels"
status: superseded
workstream: canvas-brushes
issues:
  - ../../../issues/closed/features/2026-11-29-dapple-rasterize-a-picture-at-runtime.md
superseded-by: ../implemented-plans/dapple-december-migration.md
---
# dapple stills Phase 2: tiled levels

**Where it stands (2026-11-30):** Built and tested headless and in headless Chrome: tiled levels in the stills build, the tile layer in FigureView (coarse tile first, finer tiles by distance from the view center), and the Bee Box host. Night multiply under a placement also shipped. Still open, all manual: a phone check, a windowed desktop Chrome check, and the drift-grid registration check (acceptance item 5) with tiles.

Phase 1 of [dapple stills](dapple-tiles.md) builds each still as one WebP image and shows it under the canvas. This subplan replaces the one image with a pyramid of 512-texel tiles, and the browser layer shows only the tiles in view at the level the zoom needs.

**Issues addressed:** [a sketch cannot rasterize a static picture and reuse it](../../../issues/closed/features/2026-11-29-dapple-rasterize-a-picture-at-runtime.md) (its open Phase 2 items: decoded memory of one large image). Searched `issues/` for `tile`, `pyramid`, `level`, `stills`: no other items.

## Design

No design section: the person sees the same map; it is sharper when zoomed in and keeps working on devices that limit image size. What a person meets does not change.

## Smallest fix and budget

- **Smallest fix:** none of Phase 1's problems needs tiles to stay correct. The measured reasons for tiles:
  - One image's decoded cost is fixed by its size, not by the view: the scale-4 map image is 31 Mpx, about 120 MB in the page and 155 MB in the GPU process (Phase 1 acceptance, private report, "Numbers"). A sharper image (scale 8, the map's maximum zoom at DPR 2) would be 125 Mpx: not possible as one image.
  - The build holds the whole image in one CPU canvas (`dapple/src/headless/stills/build.ts:47`: `const canvas = new Canvas(image.width, image.height)`), 125 MB at scale 4 and 500 MB at scale 8, on a server where the build peak is already 1.07–1.25 GB.
  - Phones: old Apple guidance caps decoded images (subsampled above some megapixels); not verified for WebP on current iOS. A 31 Mpx image is past every published cap.
- **Chosen design:** three tracks: (1) build tiles level by level, a chunk at a time; (2) the layer shows the visible tiles of one level over the coarsest level; (3) Bee Box host changes for the new set layout. Then acceptance on the flattened map.
- **Estimate:** source and tests about 850 changed lines (build 150, levels/manifest 80, layer 250, host 90, tests 280); authored docs about 60; generated none. Not a BIG CHANGE.
- **Uses of changed shapes:** `BuiltStill` (dapple `manifest.ts:16`): read by the build, `beebox/src/core/figure-stills-cache.ts`, `beebox/src/cli/commands/figure/stills.ts` (`--check`), and the route (`beebox/src/webapp/routes/figure.ts`). `FigureStillPaths` (`beebox/src/shared/figure-stills.ts:19`): written by the route, read by `FigureView`/`figure-dapple.ts`, passed as `stillImages` to dapple's mount. `UnderLayer` (`dapple/src/browser/stills/layer.ts`): made only by `mount.ts:171`.

## Stated preferences this plan trades against

- Boxholder, 2026-11-30: "keep going with tiles. I want you to experiment with the map here, as you need to see how it actually works in practice." Acceptance is on the real map, flattened, in a local clone of its box.
- Boxholder: the stale-image case stays a browser console warning; no fingerprint narrowing. This plan keeps the fingerprint as is and bumps `STILL_BUILD`.
- Phase 1 plan's rule that loading is not state (`dapple-tiles.md`, Track 4): a sketch cannot tell what has loaded. Kept: tiles change only the host layer.
- Minimal concepts: no new sketch API. Levels follow from the declaration and one constant; the route's metadata keeps its shape.

## What already exists

- **The chunked render.** `renderStill` already draws a still in 1024-device-px chunks on one recorder and renderer (`build.ts:42-65`, `chunks.ts`). Reuse: draw each level at its own scale through the same loop, and cut each chunk into tiles instead of copying it into one canvas.
- **Opacity check per pixel** (`build.ts:58`). Reuse per tile; a still is built only if every tile of every level is opaque.
- **The under layer** (`layer.ts`): one `<img>` per still, a transform from `underTransform` (`under-frame.ts:34`), resize follow (`24d392f5c`), multiply overlay. Rebuild the image part as a level container; keep the rest.
- **The pre-Phase-1 experiment's tile layer** (128 lines, private): per-level containers, cull outside the view plus one tile, choose the level nearest the zoom, keep the previous level until the new one's visible tiles load. Its measurement: about 57 MB page and 170 MB GPU for the summer pyramid; "Level switches: DOM keeps the previous level until the new level's visible tiles load; no blank flashes"; "Seams: DOM faint light hairlines at fractional zoom ... Need a 1-px tile overlap" (experiment report, private). Modelled on it.
- **Cache, route, sweep, `--check`** (Phase 1 Track 3). Kept; they see a directory per still instead of a file.

## Prior art (external)

- Deep Zoom / IIIF / slippy-map tiles: a halving pyramid of fixed-size tiles, the level chosen from the display scale, one-pixel overlap against seams. Adopted in outline (modelled on); no code copied, so no ACKNOWLEDGEMENTS entry.
- iOS image limits: Apple's old guidance (as quoted by [PowerMapper](https://www.powermapper.com/products/sortsite/rules/bugsafariimagesize/)) caps decoded GIF/PNG at 3–5 Mpx and subsamples JPEG above 2 Mpx; not current and not about WebP. Evaluated only: a reason to try a phone, not a design input beyond "tiles of 512² are well under every cap".
- [WebKit bug 302801](https://bugs.webkit.org/show_bug.cgi?id=302801): Safari on iOS 26 can crash decoding about 20 images in parallel. Adopted as a rule: the layer requests at most 6 tiles at a time (UNVERIFIED that this avoids the crash; the phone check tests it).

## Ontology

- **Still**, **built still**, **set**, **fingerprint**, **under layer**: as Phase 1 (`dapple-tiles.md`, Ontology).
- **Level** (new): a still drawn at `scale / 2^k` texels per unit, `k = 0` finest. Identified by `k`. The coarsest level is the first whose image fits one tile. Not a zoom level of the sketch's camera.
- **Tile** (new): a 512×512 texel square of a level (edge tiles smaller), stored with one extra texel row and column where a neighbor exists (the overlap). Identified by `(k, col, row)`. File `<still>/<k>/<col>-<row>.webp` in the set.
- **Levels of a still** (new, a pure function `stillLevels(decl)` in `scene/stills/decl.ts`): the list of `{ k, scale, width, height, cols, rows }`. The build and the browser both compute it; the manifest records it so `--check` and a reader can verify it.
- `FigureStillPaths` keeps its type; each value becomes the still's directory (`_tmp/figure-stills/<fp>/<still>/`), not a file.

## Tracks / scope

### Track 1: build tiles level by level

- **What:** `renderStill` draws each level `k` at `scale / 2^k` in 1024-device-px chunks and cuts each chunk into 512 tiles with the overlap. Each tile is encoded and written as soon as its chunk is read; no full-size canvas exists.
- **Why:** removes the full-image CPU canvas from the build peak, and makes a larger `scale` possible.
- **Direction:**
  - `TILE = 512` in `scene/stills/decl.ts`; `stillLevels(decl)`.
  - Chunks become 1025×1025 device px where a neighbor exists (the overlap texel); a tile is the chunk's sub-rectangle `[x, x + 512 + overlap)`.
  - Opacity counted per chunk as now; a transparent pixel anywhere makes the still live only, and its written tiles are left in the staging directory, which the caller discards.
  - `BuiltStill` built form: `{ built: true, width, height, scale, tile: 512, levels: number, dir: "<still>" }` (`width`/`height` of level 0). `STILL_BUILD = 2` and `format: 2`, so an old set has another fingerprint and is never read as tiles.
  - The 8192-per-side cap on `width × scale` rises to 16384 (review finding 9), after a streamed build at map size is measured.
- **Vocabulary lock-ins:** `TILE`, `stillLevels`, tile file layout, manifest format 2.

### Track 2: the layer shows tiles

- **What:** per still, the layer keeps the coarsest level's tiles (all of them; few) and one "current" level's visible tiles, each level in its own container under one transform.
- **Why:** decoded and uploaded memory follows the view, not the image size.
- **Direction:**
  - Level choice: device px per unit `d = |m₀| × ratio` from the submitted matrix; the current level is the largest `k` with `scale / 2^k ≥ d` (0 when `d > scale`). Hysteresis: switch down a level only when `scale / 2^(k+1) ≥ 1.15 d` to stop flicker at a boundary.
  - Visible tiles: the canvas box mapped back to still units through the inverse transform, plus one tile of margin; tiles outside it are removed from the DOM (`img.remove()`).
  - Container transform: `underTransform` per level with `still.scale = scale / 2^k`. Tiles sit at integer texel offsets `col × 512` with their natural size (overlap included).
  - Level switch: the previous current level stays until every visible tile of the new one has loaded (`img.decode()` resolved), then it is removed. The coarsest level shows beneath both, so a tile not yet loaded shows the coarse picture, never the background.
  - Load queue: at most 6 tile requests in flight; nearest the view's center first.
  - The multiply overlay covers the still's rectangle above all levels; resize follow and `hide()` unchanged.
- **Vocabulary lock-ins:** CSS classes `dapple-under-level`, data attribute `data-level` for tests.

### Track 3: Bee Box host

- **What:** the route advertises each built still's directory; `--check` checks every tile file of every level; the CLI prints levels and tile counts and the total bytes.
- **Direction:** `figure-stills-cache.ts` reads format 2 only (format 1 sets are another fingerprint and age out). `--check` reports `<name>: built, <w>×<h> texels in <n> levels, <t> tiles (<dir>/)` and, for a missing tile, `<name>: missing <dir>/<k>/<c>-<r>.webp; remove <set>/ and build again`. The figure schema text and the generated command doc follow.

### Acceptance (after the tracks)

On the flattened map in a local clone of its box, at the map's own full screen, DPR 2, with the acceptance tools:

1. Memory: page + GPU after GC against the Phase 1 single image at the same `scale` (4), and at `scale` 8. Expect tiles at scale 8 no higher than one image at scale 4.
2. Sharpness at the maximum zoom: screenshots, tiles at 8 against live drawing.
3. Seams: screenshots at 5 fractional zooms; no visible hairline at 100%.
4. Level switches during the pinch script: no frame shows the background color where the map should be (screencast).
5. Registration: the drift grid, at rest and in the pinch script, as Phase 1 step 2.
6. Build: time and peak at scale 4 and 8.

## Could this be simpler?

- **No pyramid, tiles of the finest level only.** Zoomed out, every tile is in view: the memory is the whole image again. Rejected.
- **The browser picks a smaller `<img>` per zoom (srcset of whole images).** Each whole level is still decoded whole; the finest is 125 Mpx at scale 8. Rejected.
- **Keep one image for a still that fits one, tiles for the rest.** Two layouts in the cache, the route and the layer. Rejected: a small still is a pyramid of one or two levels anyway.
- **What the fuller plan buys:** memory that follows the view, sharpness to the map's maximum zoom, a build without a full-size canvas.

## Subplans

None. This is a subplan of `dapple-tiles.md`.

## Failure modes

- **A tile fails to load (404 after a sweep, network).** The coarse level shows there; the console warns once per still. A later frame asks for it again after 3 s, then 30 s, then never (added 2026-11-30 after one tile on the production map stayed blurry until a reload). Covered by the layer test with a failing tile.
- **Panning or zooming back.** Shown tiles outside the view stay, up to 48 per still, the least recently in view removed first, so returning shows them at once (added 2026-11-30).
- **A sweep removes a set while a page shows it.** As Phase 1: tiles not yet loaded fail and show the coarse level; already shown tiles stay. A reload draws live.
- **Seams at fractional zoom.** The overlap covers a gap of under one texel; a test checks tile sizes and offsets; acceptance step 3 checks pixels.
- **Level thrash at a boundary during a pinch.** Hysteresis; acceptance step 4.
- **Many tiles in view at a level boundary on a large screen** (2880×1800 device px at the finer level: 6×4 tiles plus margin ≈ 48). Bounded; the queue limits parallel loads.
- **Build disk:** about 1.33× the single image in bytes, plus per-file overhead; the map at scale 8 is an estimated 15–20 MB per season (the experiment's 2^½ pyramid to 11.3 px per map px was 38 MB). Housekeeping sweeps sets as before.

## Agent-flow / user-flow edge cases

- An agent reads `--check` output: format changes from one file to a count of tiles. The doc and the command doc show the new lines.
- A page opened on a format-1 set: impossible after upgrade, since the fingerprint changes with `STILL_BUILD`; the page draws live and warns "not built" until a build.
- A person on a phone pinches past the finest level: the image is soft, as Phase 1 beyond `scale`.

## NOT in scope

- Canvas-drawn tiles (stills between moving layers), headless runs from images, a narrower fingerprint, who starts a build, published-site export, AVIF, `tint`/`opacity` on the under placement.
- Preloading neighbor levels or seasons.

## Open design questions

1. **Before the coarse level decodes**, does the still draw live or show the background color? Lean: the background color, as Phase 1; human decision if step 0 shows a visible gap.
2. Tile size (512), parallel limit (6) and the level rule: settled by step 0.

## Knowledge audits

No new agent-facing concept: the agent's steps (`bbx figure stills`, `--check`) are the same. The `figure-dapple-stills` audit's `--check` expectations do not name file layout; rerun it after Track 3.

## What will hold this after it ships

- Unit tests: `stillLevels` for a still that fits one tile, one wider than tall, and the cap; tile cutting (sizes, overlap, edge tiles) against a known chunk; level choice and visible tile set for given matrices; a failing tile.
- A GPU build test: a two-level still with a stroke crossing a tile edge; tiles stitched back equal a live render within the WebP error.
- The figure doc and `bbx figure stills` output carry the new lines.

## Implementation order

0. **Experiment first** (cross-model plan review, finding 1). On the flattened map, cut the built scale-4 image into tiles with a script and show them through an uncommitted prototype layer. Run the same pan, pinch and resize against the single image and the tiles, scene, viewport and DPR held fixed. Record page and GPU memory separately, the peak while moving, frames over 33 and 50 ms, the number of attached tiles on both sides of a level boundary, and what shows on a cold open and on the first visit to another season. The results decide the level rule, the tile size, whether previous-level retention is needed, and whether the production format is worth shipping. Record them under "Experiment results" below before step 1.
1. Track 1 with its tests, then Track 3's `--check` and route.
2. Track 2 with its fake-DOM tests.
3. Acceptance on the map.
4. Cross-model review of the diff; land on the boxholder's yes.

## Experiment results (step 0, 2026-11-30)

The real map, flattened selectively (cars, buses and the dino pass behind 485 of 3,471 buildings and 345 of 1,433 trees, which stay on the canvas; the rest is one still per season at scale 4, 3840×7836 texels). Map's own full screen, 1440×900 CSS px at DPR 2, the 15 s pan and pinch script, two runs each, headless Chrome for Testing on Metal. The tiles: the built image cut into a 512-texel halving pyramid (5 levels, 171 tiles) and shown by an uncommitted prototype layer (coarsest level always, current level's tiles in view plus one tile).

| | Original | One image | Tiles, nearest level | Tiles, cover level |
|---|---|---|---|---|
| Page + GPU after GC (MB) | 1634 / 1629 | 1480 / 1491 | 1348 / 1332 | 1367 / 1348 |
| Image memory: page `cc/image_memory` + GPU `skia/gpu_resources` (MB) | — | 115 + 153 | 35 + 34 | 38 + 35 |
| GPU finish p50 (ms) | 75 / 72 | 32 / 30 | 36 / 30 | 30 / 31 |
| Frames over 33 ms | 49 / 51 | 22 / 36 | 33 / 34 | 22 / 31 |
| Tiles created / attached at the end | — | — | 207–215 / 57 | 283 / 57 |

- Tiles cut the image's memory from about 270 MB to about 70 MB; frame times do not change.
- "Nearest level in log2" and "finest level with at least 1 texel per device px" cost the same memory; nearest loads about a quarter fewer tiles. Chosen: nearest.
- No seam visible at rest at fractional zoom (final screenshot); no visible gap during the script. Previous-level retention is not needed: the coarse level shows during a switch.
- The canvas's own GPU memory (`ioaccelerator`, 700–880 MB) is now the largest part and varies run to run; that is the front buildings and trees and the moving layers.

## Review adjudication (codex gpt-6.2-astra, plan round 1)

- **1, experiment first:** accepted; step 0.
- **2, a cold start or failed coarse tile shows no ground:** true of Phase 1's single image too (loading was assumed). Step 0 records what shows before the coarse level decodes. Drawing live until it decodes changes loading behavior: open question 1.
- **3, fractional edges at coarse levels:** accepted. A level's raster is `ceil(width × scale / 2^k)`; the opacity check covers only texels wholly inside the declared rectangle, and the layer clips every level and the multiply overlay to the declared rectangle.
- **4, previous-level retention can hold forever:** accepted. Start with the coarse level plus the current level's tiles, each shown when decoded; drop queued work and ignore late loads after a pan, a still switch, `hide()` or teardown. Add retention only if step 0 shows a visible gap. The parallel limit is a tuning value; the WebKit report concerns twenty 4000×4000 images, and an explicit `decode()` turns off display subsampling there.
- **5, the `stillImages` contract changes meaning while its type does not:** accepted. The mount option becomes a typed value per still (`{ tiles: { base, tile, levels } }` or the Phase 1 URL), decided after step 0; FigureView test with a real nested tile URL.
- **6, up to about 2× tiles per axis near a level boundary:** accepted. Step 0 compares "finest level with at least 1 texel per device px" against "nearest level in log2" and counts attached tiles. Tile indices come from inverting the same per-level `underTransform`, including during a resize.
- **7, chunk stride:** accepted. Chunks keep a 1024 stride; only the read extent grows by one texel on right and bottom edges with a neighbor. Nested tiles get their own CSS rules. Test a high-contrast feature across x and y = 1024 at fractional zoom, with the tiles decoded in reverse order, in a browser.
- **8, a live-only still's tiles get published:** accepted. The build removes that still's directory before returning `built: false`; the mixed build test asserts the published contents.
- **9, the 32768 cap is unsupported:** accepted. The cap becomes 16384 per side (the map at scale 8 is 7744×15736), measured with a streamed build at map size first.

## Rollout shape

One landing for the three tracks. Format-1 sets age out through the fingerprint change and the weekly sweep; nothing to migrate. On production, the next `bbx figure stills` builds tiles.

## Building on a GPU-less server (2026-11-30, after rollout)

The production server has no GPU: Dawn runs on Mesa's software Vulkan, so
every texture is host memory. The map's build there (four seasons, scale 8)
was killed by the kernel at 2.6 GB; in a Lima VM of the same kind one season
was killed at 2.55 GB. Each 1024-texel chunk placed the still as a picture,
so its body, and each picture nested in it, rastered as kept 2048-texel
tiles: 7 to 17 million raster texels and up to 730 MB of textures for a
chunk of one million texels, drawn again by the next chunk.

The build now draws the still's body inline (`inlineStill`), so its meshable
pictures draw from meshes, and its renderer rasters the rest in 512-texel
tiles (`rasterTile`) at their exact transforms (`turns: false`). In the VM a
season builds in 6 min with a peak RSS of 1.69 GB (without inlining, 8 min 46
s and 2.2 GB). On the Mac it is unchanged (about 50 s). Against the earlier
build, 2.6% of texels move by more than 8/255, at antialiased edges.

Inlining is refused, and the still drawn as a picture, unless it draws the
same pixels: only the build's own scene shape, a plain placement, no
`background` in the still's own body, nothing reading its surroundings
(cross-model review, codex gpt-6.2-sol, two rounds). Accepted residuals:
an exposed meshable picture resolves exactly coincident sub-pixel edges by
4-sample coverage where the raster path composites each shape (one edge
pixel; the live browser path makes the same choice by content); a still
kept wrapped draws at its exact transform where a live frame at a scale off
the 2^(1/4) ladder resamples a canonical layer; a hatching still over 2048
texels wide may take its tone range from part of the still in a chunk
(unchanged by this work). `STILL_BUILD` is not bumped: sets built before
are correct images of the same code.

`bbx figure stills` now defaults to a 30-minute timeout.

### Production trial (2026-11-30)

A copy of the box on production, built as the box user in a transient unit
with a box's memory left over (`MemoryHigh` 1.75 GB: 2 GB less the server),
was stopped by the memory guard after 6 min 52 s, near the end of the first
season: render peak 1.35 GB, the unit at 1.60 of 1.71 GB. One season takes
about 7 min there, so four take about 28.

In the VM, measured per level, the build holds about 1.05 GB through the
finest level and 1.4 to 1.5 GB through the coarse ones, where one chunk holds
the whole map. A coarse chunk in a fresh process peaks at about 1.15 GB; the
rest is held from earlier frames and stops growing on a second pass (no
leak). About 420 MB of it is about 3,600 lavapipe allocations (`memfd:
allocation fd` mappings) that stay mapped after every texture, and the
renderer itself, is destroyed; they do not shrink with `onSubmittedWorkDone`
or a garbage collection. Measured without effect: 512-texel chunks (peak 1.46
GB, 10 min 38 s per season), `LP_NUM_THREADS=1`, `MALLOC_MMAP_THRESHOLD_`.
`MALLOC_ARENA_MAX=2` saves about 100 MB.

The tighter limit on production is the shared `beebox-boxes.slice` (high
3.0 GB): with every box awake its use less reclaimable cache was 2.07 GB, so
the guard would stop any build near 0.8 GB. A server build of the map fits
only while most boxes sleep. Open: build off the server and upload (as done
for this rollout), more memory on the server, or a build in one process per
level to drop what lavapipe keeps.
