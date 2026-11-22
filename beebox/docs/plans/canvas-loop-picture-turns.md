---
title: "canvas-loop: reuse a picture's raster while it turns and scales"
status: draft
workstream: canvas-brushes
issues: []
---
# canvas-loop: reuse a picture's raster while it turns and scales

A picture placed at a new rotation or scale is drawn again from its recording, every frame it changes (`src/gpu/rasters.ts:1-8`: a raster is keyed by "the version, the linear transform, the pixel ratio and the tile"). A dragged card, a spinning logo, a sprite that tilts as it walks, or a figure that breathes by scaling each pay a full redraw per frame. The card-stack demo (2026-11-21) is the recorded exception to "no foot-guns" in `canvas-loop-performance.md` (Track 4): it stays over the ratio-2 budget while its top card turns.

The boxholder, 2026-11-21: "we shouldn't have performance foot-guns"; "It's okay to change features to be more performance, even if it also changes the pixels rendered (but keeps the general _purpose_ of the tool; actual backward compatibility is not a requirement!)".

**Issues addressed:** none filed; this is the deferral named in `beebox/docs/plans/canvas-loop-performance.md` ("Deferred to its own plan").

## Design

No design section: renderer internals; a person sees the same figures, faster, slightly softer while turning.

## Smallest fix and budget

**Smallest fix (first chunk): one isolated, size-bounded layer per turned picture.** When a top-level placement's linear part is not already canonical, draw the **whole picture as one layer** at a **canonical raster transform chosen from the placement alone** (no rotation, a uniform scale rounded up to a fixed ladder of steps), keep it under that key, and composite it through the remaining transform (the rotation and a scale of at most 1) with filtered sampling. One layer, not tiles: no tile ownership, no seams, no aprons. This covers pictures that read their surroundings (wash, smudge, hatching), which already draw as one layer (`src/gpu/picture-reads.ts:1-6`, `rasters.ts` `wholeLayer`); their effects now run in the picture's own unrotated raster space, then the result turns. The card stack's postcards carry wash (`scratch/perf-impl/pinned/card-stack/postcards-tea.ts:334`), so this is what fixes it.

**Size bound:** the canonical layer is used only when its padded size is within a deterministic limit (each side at most 4096 device px and area at most 8 M device px, judged from the picture's conservative ink bounds including effect reach and nested placements, before any enumeration or allocation). A picture over the limit keeps today's per-transform path, and the cost warning names it with its size.

**Success criterion:** the pinned card-stack drag and fling at ratio 2 meets the existing effect-read and tile-redraw budgets (the after-run recorded 272 M effect reads against 120 M and 1.76 M later-frame tile pixels against 1.5 M; `scratch/perf-impl/slow-after2.log`), and Chrome holds 60 frames/s.

**Deferred:** tiled affine reuse for pictures larger than the limit (tile ownership, aprons, seams) — only if a real sketch needs it.

**Budget:** about 350 lines of source, 300 of tests, 40 of docs; about 690 changed lines.

## Stated preferences this plan trades against

- **Boxholder (above):** pixel changes for speed are allowed. A turned picture is resampled once (softer by under a device pixel of filter width) instead of drawn exactly at that angle.
- **Byte equivalence** (`test/gpu/cache-cases.ts:20`, warm, fresh and caches-disabled renders agree byte for byte): kept. The canonical transform is a pure function of the placement's linear part and the pixel ratio.
- **Exactness where it is free:** a placement whose linear part is already canonical (no rotation, scale on the ladder; in particular the identity) draws exactly as today, with no resampling. Pictures that only move keep their exact pixels.

## What already exists

- Raster space and tiles (`src/gpu/rasters.ts:1-14`): translation snapped to whole device pixels and removed; a fixed 2048 px grid aligned to the picture's origin; tiles kept within 32 MB idle and 256 MB total.
- Placement lowering (`src/gpu/lower.ts:313` `#placeTiles`; the raster key at `:319`, `` `${linearKey(rm)}|${this.#brush.ratio}` ``). **Change:** key by the canonical transform; add a composite step that maps raster tiles through the residual transform.
- Pictures that read their surroundings draw as one layer (`src/gpu/picture-reads.ts:1-6`, `rasters.ts` `wholeLayer`). **Kept as is:** such pictures (smudge, wet, wash, hatching, lighting) keep today's exact per-transform path, since their pixels at one angle are not a rotation of their pixels at another.
- The placement hint (`src/scene/recorder/placement-scales.ts`) and the picture-tile work counters (performance plan). **Change:** a miss is now only a placement whose canonical transform has no kept raster.

## Prior art (external)

- Mipmapped sprite rendering in 2D engines and browsers' compositing of transformed layers (a layer rasterized at a scale and then drawn rotated through the GPU's filtering, re-rasterized when the scale changes enough). Adopted: the ladder plays the part of mip levels; rotation is free.

## Ontology

- **Canonical raster transform** (new): from the placement's device-space linear part `L` (ratio already included, `src/gpu/lower.ts:90`; the ratio stays in the key because brush and effect code also receive it), `C = s·I`, where `s` is the larger singular value of `L` mapped to the smallest ladder step `2^(k/4)` that is ≥ `s·(1 − 1e-6)`. The comparison is against the represented step values, so a placement exactly on a step (including the identity) maps to that step, and floating-point noise on a fixed-scale turn cannot cross a boundary.
- **Residual transform** (new): `L·C⁻¹`; singular values at most 1 (to the tolerance), so the layer is sampled at 1:1 or smaller. Rung choice and fallback: see Round-2 specifications (eligibility interval).
- **Canonical layer** (new): the whole picture drawn at `C` into one texture, its region the conservative ink bounds (effects and nested placements included) mapped by `C`, padded by the filter's support. Its key is the version, `C`, and the ratio only, so its bytes do not depend on history.
- **Exact placement** (unchanged): when `L` is canonical (no rotation, scale on the ladder), the residual is the identity and today's path runs, with today's pixels.

## Round-2 specifications (codex review, 2026-11-22)

- **Read domain.** A canonical layer's source region is fixed: the picture's whole outward-rounded device-space ink bound at `C` (below), with transparent pixels beyond the ink. Wash and hatching run over that region with `seen` set to it and `hold` unset, so a smear's pickup, a wash's drying edge and hatching's histogram depend on the whole picture, not on what part of it is visible. This changes their look relative to today's visible-grid layer; allowed by the brief. Test: a washed, partly offscreen picture equals the same full canonical source rendered and then cropped.
- **Cache namespace.** Canonical layers have their own key namespace (`canon|version|C|ratio`) in both the per-frame job map and the retained cache, separate from `wholeLayer`'s grid-keyed layers (`src/gpu/rasters.ts:29`). Test: a turn through zero angle at a ladder scale while panning across a grid boundary, checking pixels and redraw counts.
- **Size bound in canonical device space.** Outward-rounded device-space bounds computed with the renderer's own reach (effect reach rounding, smear growth `2 × ceil(width/2) + 6` device px, `src/gpu/marks.ts:80`), separately for output ink and required inputs such as mask artwork; `#job`'s cropping to visibility is bypassed so the transparent pad is kept.
- **Ladder eligibility.** With the residual's singular values computed for a candidate rung `s`, a rung is eligible when `σmax ≤ s ≤ 2·σmin` (tolerance 1e-6 relative). The smallest eligible ladder rung is used; when none is eligible (strong anisotropy such as `diag(1, 0.49)` or `diag(1, 0.01)`), the placement falls back to today's per-transform path. Bilinear sampling within 2:1 can still alias slightly; no "never skips texels" claim.
- **Aggregate budget.** Before allocating any canonical layer in a frame, the sum of new layers and their working storage (wash intermediates, smear buffers) is checked against a per-frame budget (64 MB; since the performance follow-up, the lesser of 128 MB and 16 canvas backing stores); a miss past it falls back for that frame, with a named warning. A fallback that would itself exceed `wholeLayer`'s dimension limit reports the existing error. Tested with several misses under cache pressure.
- **Mask artwork.** A turned picture used as mask artwork is rendered into the mask job in destination coordinates, in artwork order (draws and erases), with the mask job's bounds grown by the filter's support so the body keeps soft-edge samples. Test: fractional alpha at a rotated edge with an erase and a second overlapping artwork draw.
- **Top-level** means outside any picture recording; placements inside unlit groups and `at` scopes count (the postcard sits inside both). The pinned card-stack run reports canonical misses, exterior effect reads (its outer shadow stays in destination space), compositing work, and backdrop copies for non-normal blends, on warm frames and at scale-step crossings, judged under the existing cold-frame policy (`src/gpu/budget.ts:113`).

## Tracks / scope

### Track 1: canonical layers for turned top-level pictures (first chunk)
- In `#placeTiles` (`src/gpu/lower.ts:313`): for a non-canonical top-level placement within the size bound, draw or reuse the canonical layer and composite it as a transformed quad: bilinear, premultiplied, one draw. Placement opacity, tint, erase, clip and blend apply once in the destination job, as for tiles today. A picture used as mask artwork supplies the sampled alpha to the mask job.
- Nested placements inside the picture snap in the canonical layer's raster space (`round(C·p)`), then turn with it. This differs from today's `round(L·p)` by up to a device pixel at an angle. Declared, and tested on a named thin nested feature against a visual tolerance.
- Effects inside the picture run at `C`: their shadow offsets round, device-σ caps apply, and the half- or quarter-resolution choice is made in raster space. Effects outside the picture see the turned layer with destination-space reach grown by the filter's support. A skewed effect placement that was refused (`src/scene/mat.ts:70`) is now drawn (its effects run unskewed, then the layer is skewed): declared as a behavior change.
- Lit color and material passes keep bypassing picture layers, as today.
- Tests:
  - target-frame byte equivalence after identity-first, rotation-first, eviction, and wake histories, and with caches disabled (per-frame draw counts and drawn pixels asserted, not only hits);
  - a turning card over 60 frames draws its layer once per ladder step;
  - ladder tolerance exactly on and just around steps at ratios 1 and 2;
  - a near-singular placement (`diag(1, 0.01)`) stays within the size bound or falls back, with no oversize allocation;
  - mask alpha and a non-normal blend through a turned layer;
  - the pinned card-stack run meets the budgets.

### Track 2: warnings, hint and docs
- Renderer-based warnings stay the source of truth: count canonical layer draws (misses) and the transformed composite's pixels; a picture over the size bound is named with its measured size. The recorder hint (`placement-scales.ts`) and the tile-area warning text (`src/gpu/budget.ts:75`) change to say that turning within one scale step is free.
- BRUSHES.md and TEA.md: what a turned picture costs now, the size bound, and the softer look.

### Track 3: re-measure
- All seven demos at `--timing --ratio 2` and Chrome frames per second; the card stack leaves the exception list in `canvas-loop-performance.md`.

## Outcome (2026-11-22)

Tracks 1–3 implemented (`scene/turns.ts`, `gpu/turns.ts`, `gpu/place-pictures.ts`). The pinned card-stack drag and fling at ratio 2, later frames: effect reads 209 M → 83 M at most (warm frames 39 M median, all of it the cards' outer shadows; scale-step crossings 64–83 M), tile pixels 2.4 M → 0.70 M, no warnings, no backdrop copies, no refusals; GPU p50 8.1 → 3.7 ms, CPU p50 8.1 → 1.5 ms. Chrome holds 60 frames/s while dragging.

Differences from the text above:
- The ladder is `ratio · 2^(k/4)`, so a placement at scale 1 is exact at any pixel ratio; at ratios 1 and 2 this is the same set of steps.
- The frame budget counts every canonical layer placed in the frame as if drawn (kept or not): its texture, pooled working storage (the largest per texture size, as the pool reuses one size across layers) and 36 bytes a pixel per smudge or wet stroke. So which placements are refused never depends on cache state and warm, cold and uncached frames stay byte-equal. Placements clipped or culled out of sight take none of it.
- Inside a canonical layer `seen` is unset (so `hold` is unset) and the layer's region is its drawn extent within the fixed window, plus one transparent texel; the window is `bounds.ts` `versionReach` at `C` (nested pictures walked under their composed transforms, once per version and linear part; mask artwork included) padded by 16 device px.
- The turned composite's pixels are counted in `FrameStats.turns` and the `--timing` work line, not as a budgeted counter. Open: many overlapping warm placements of one large turned picture (each composite reads four texels a pixel, and a non-normal blend copies its backdrop) are not warned; untransformed tile composites have the same gap at one read a pixel.
- The pinned card-stack check is a measurement (`scratch/turns-impl/frames.ts`), not a committed test: the sketch lives outside the repo.
- The overlapping-placements gap is closed by the cost warning's "pixels composited from layers" counter (performance plan), judged on the frame a picture is first drawn too.

**Fixed whole layers for pictures that read their surroundings (2026-11-22, performance plan follow-up).** A picture with a wash, smudge, wet stroke or hatching, placed at its exact transform outside any picture's recording, used to draw one layer over the visible 2,048 px grid tiles, keyed by those tiles: a 1–2 px move across the picture's origin (mochi's screen shake, the diorama's parallax and focus) changed the key and drew it again in full, and the 32 MB idle budget then dropped the big layers. Now, when its whole extent (`versionReach` at its raster transform, padded 16 px) fits the turned layers' size limits (4,096 px a side, 8 M px), it draws that extent once, keyed by version, transform and ratio (`turns.ts` `fixedWindow`, `place-pictures.ts`). As a canonical layer under the Round-2 spec: `hold` unset, transparent past its drawn extent plus one texel; the same cache-independent frame admission as turned layers, working storage counted, a refused one drawing the visible tiles as before; culled before lookup when its shifted window is out of sight or clip; not counted in `FrameStats.turns`. Sharing the admission, 64 MB refused real sketches' washed layers (mochi's board needs 76 MB with working storage, the diorama's layers 152 MB, thimble-quay's 208 MB at ratio 2), which then drew visible tiles again on each small move; for phones the budget became the lesser of 128 MB and 16 RGBA canvas backing stores at the frame's device size (mochi's board fits at ratio 2; part of the diorama's and thimble-quay's layers fall back to visible tiles, as before round 4). New tiles and whole layers on the grid path have their own ceiling, the lesser of 256 MB and 64 backing stores of new raster copies a frame, never under 64 MB (four whole 2,048 px tiles, since grid tiles are whole cells even over a small canvas); one past it is not drawn that frame and is named. Which layers stay kept is still the raster cache's own budget. The window comes from `versionReach` with each nested placement's translation snapped to whole device pixels, as lowering snaps it. A move or a changed view reuses it; warm, cold and uncached renders stay byte-equal (`cache-cases.ts` `washMovedAcrossOrigin`). Pixels change near the viewport edge: a wash there dries against the picture's own extent, not against the edge of what can be seen. A picture past the limits keeps the visible-tile layer.

## Could this be simpler?

The first chunk is already the small version: one layer per picture, no tiles. Rounding only the rotation (keying by angle steps) would keep exact pixels at each step but make motion visibly steppy, and still redraw per step. Drawing turned pictures as groups is the current advice; it gives up caching altogether. Caching at the largest scale seen so far (the earlier proposal) depended on history and broke byte equivalence. The canonical transform is the smallest change that makes turning free and keeps determinism.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| A turned picture looks soft | Planned (visual check on demos) | Ladder rounds up, never samples up | Visible; accepted by boxholder |
| A near-singular or huge placement allocates a giant layer | Planned | Size bound before allocation; fallback and named warning | Clear |
| Ladder boundary flicker on a fixed-scale turn | Planned | Tolerance against represented steps | — |
| Nested placement snaps differently at an angle | Planned (thin-feature test) | Declared | Visible within a device pixel |
| Memory: canonical layer up to 2^(1/4) larger per side | Planned (kept counts) | Existing raster budgets | Clear in `--timing` |
| Hit testing or `name` reporting changes | No | Hit testing uses scene geometry, not rasters | — |

## NOT in scope

- Tiled affine reuse for pictures over the size bound.
- Perspective or non-affine placement.
- A different tile size or texture format.
