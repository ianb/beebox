---
title: "canvas-loop performance: measure, warn, remove foot-guns"
status: draft
workstream: canvas-brushes
issues: []
---
# canvas-loop performance: measure, warn, remove foot-guns

Three of seven demo sketches built on 2026-11-21 ran slowly in the browser (spring tiles, gallery, watercolor diorama), and nothing told their authors. Each used an ordinary feature in an ordinary way: a glow or shadow on each of 12–24 shapes, or brush strokes repainted every frame. (The card stack also redraws each card while it turns; that is deferred, below.) This plan makes slow sketches visible (measurement and warnings) and makes the common cases fast (no foot-guns).

The boxholder, 2026-11-21: "we shouldn't have performance foot-guns"; "we should probably warn in the cli if there's something that's being used to excess, so that performance is definitely not going to be great"; "work on that tooling stuff".

**Issues addressed:** none. Searched `issues/` for canvas-loop with perf, performance, slow, timing, blur, budget; no open hits.

## Design

No design section: developer tooling and renderer internals for a sandbox and box figures; what a person meets is the same figure, faster.

## Smallest fix and budget

**Smallest fix:** a default CLI and console warning computed from deterministic work counters the renderer already produces while lowering and encoding a frame (effect pixels × kernel taps, effect passes, brush preparation misses and submitted brush work, picture tiles redrawn), naming the drawings responsible; plus downsampled large glow, shadow and blur so the most common foot-gun stops being one.

**Success criterion (not the counters):** the four demos that were slow (spring tiles before its sketch fix, gallery detail, watercolor diorama, card stack) are measurably faster: before/after `--timing --ratio 2` frame-level GPU and CPU numbers on a pinned sketch revision and events file, and the live page's frames-per-second counter in Chrome under the same interaction. The warning must fire on all four before fixes and on none of the demos that ran well.

**Budget:** about 600 lines of source, 350 of tests, 80 of docs; about 1,030 changed lines.

**Deferred to its own plan** (done: [canvas-loop-picture-turns](canvas-loop-picture-turns.md)): picture raster reuse under changing rotation and scale (the card-stack cost). Review found it would make pixels depend on cache history, contradicting the warm/cold/caches-disabled byte-equivalence contract (`test/gpu/cache-cases.ts:20`), and it lacks a tile-coverage and allocation contract. Until then the existing placement hint and the new warning name the cost.

## Stated preferences this plan trades against

- **Boxholder (above):** no foot-guns; warn on excess in the CLI. Warnings are always on, not behind `--timing`.
- **Boxholder, 2026-11-21, later:** "It's okay to change features to be more performance, even if it also changes the pixels rendered (but keeps the general _purpose_ of the tool; actual backward compatibility is not a requirement!)" and "When a tool can be used both in a performant way, and a non-performant way, try to put in warnings or even hard limits or restrictions to avoid those poor performance cases. The agent authoring doesn't necessarily know everything, and shouldn't easily go down a poor performance path." So: pixel changes and API changes that serve performance are allowed; quality checks stay as a floor on how things look, not as a pin on exact pixels; hard limits (refusing a call, capping a parameter) are preferred over warnings where the slow use has no real purpose.
- **Determinism** (`canvas-loop/AGENTS.md:20`): the warning comes from work counters, which are deterministic for a given render configuration (ratio, canvas size) and frame sequence, not from wall-clock time. Counters stay in their native units (device pixels, passes, tiles); they are not scaled between ratios, because a blur's path, pass counts and tile crossings change discretely with ratio. Budgets are calibrated separately at ratio 1 (the default CLI and `examples:check`, sparse captures) and ratio 2 (the reference for real screens); other ratios use the ratio-2 budget, and the warning names the ratio it judged against. Wall-clock numbers stay in the `--timing` summary, documented as varying run to run (`src/headless/recorder/timing.ts:1-3`).
- **Bias toward strict (boxholder memory):** `examples:check` already fails on any framed `warn:` line (`src/headless/examples-check.ts:41`, `FRAMED_LOG = /^\*\*\[frame \d+\]\*\* (?:warn|error): /u`). The new warning joins that: an example over budget fails the check.
- **Existing hint style:** the picture-placement hint (`src/scene/recorder/placement-scales.ts:63`) says what happened, how often, and what to do instead. New warnings follow it.

## What already exists

- **`--timing`**: per captured frame, renderer counts and GPU pass times by kind (`src/headless/scene/surface.ts:182`, `#timingLines`); a wall-clock draw/update summary (`src/headless/recorder/timing.ts:10`). **Gap:** the GPU renders only captured frames (`surface.ts:140`, `this.#renderer.render(...)` inside the capture path), so a run's worst frame can go unmeasured; no summary over GPU times; no attribution below pass kind.
- **`--ratio R`** (`src/headless/cli/main.ts:32`): renders at a device pixel ratio. **Reuse** for timing at 2×; document it in the timing section.
- **Pass kinds and GPU timestamps** (`src/gpu/timing.ts:10`, `PassKind = "coverage" | "marks" | "clip" | "draw" | "effect" | ...`). **Reuse** for frame-level GPU time by kind; drawings are ranked by work counters, not by timed passes.
- **Drawing names:** nodes carry the author's `name` and their call kind (`src/scene/nodes.ts`). Source lines are known only to the testing-time faint-mark audit (`src/scene/recorder/audit.ts:39`), which the browser does not enable. **Use** name, else call kind and bounds position, to label drawings in warnings.
- **Effects** (`src/gpu/effects.ts:89`, `blurKernel(sigma)`: three box passes convolved, each box about 1.88σ wide, so the kernel radius approaches 2.82σ; `src/gpu/fx.ts:48`, `blur2`, two separable passes over the job's rect). `blur2` also serves wash and hatching with a `hold` rect (`fx.ts:81-85`), clamping reads to it. **Change:** glow, shadow and blur jobs without `hold` blur large σ at reduced resolution; `hold` callers stay at full resolution.
- **Picture rasters** are keyed by the placement's exact linear part (`placement-scales.ts:1-6`); the recorder's hint is evidence of transform churn, not of tile work (the renderer caches tiles and evicts by bytes, `gpu/rasters.ts:123`). **Use** the renderer's actual tile-redraw count in the warning. Reuse under rotation is deferred (above).
- **Live page** frames-per-second counter (`src/browser/live-page.ts:73`). Kept.

## Prior art (external)

- Downsampled Gaussian blur (blur at half or quarter resolution, bilinear upsample), used by game engines and by Skia for large σ: adopted for glow, shadow and blur jobs without `hold`. A technique; no acknowledgement needed.
- Frame-budget reporting in engine profilers (a frame's work against a budget, with the largest contributors named): the shape of the warning. The counters are our own.

## Ontology

- **Work counters** (new, renderer): per rendered frame, from lowering and encoding: effect pixels and taps per encoded stage (including material replays), effect passes, brush preparation misses, submitted brushed strokes, picture tiles redrawn and their device-pixel area (so one large raster redrawn every frame counts by its size), clip pages. Each effect job carries optional provenance set where it is created (`src/gpu/lower.ts:176` `#group`, `:215` `#shapeNode`): the node for this frame, and a stable key (the node's `name`, else its call kind and its index path in the scene) for deduplication across frames; position is only a display label. Deterministic for a render configuration.
- **Budget** (new): limits on those counters at ratio 2, in one constants file with the calibration table (the seven demos and all examples, before and after).
- **Cost warning** (new): on the first rendered frame whose counters exceed a budget, a line naming the frame, the counter, the top three drawings by that counter (name, else call kind and position), and the change that fixes it; deduplicated per counter and top drawing. Headless: the surface returns the diagnostic to the runner, which records it with `FrameRecorder.recordLog({ level: "warn", message, quiet: true })` (`src/headless/recorder/frame-recorder.ts:65`; quiet does not set the capture flag) and carries it in the run result for the CLI to print on stderr (`src/headless/cli/main.ts:62`); a `console.warn` inside the run would be intercepted into the transcript instead. Browser: `console.warn` once per stable key.
- **Timing summary** (changed): with `--timing`, every frame renders through a path that skips readback and unpremultiplication on uncaptured frames but keeps peak measurement when a tile first enters the cache (a later capture reads that tile's stored peaks, `src/gpu/renderer.ts:252`, so skipping it would drop a faint-mark warning); the transcript ends with frame-level CPU (lower, brush, encode) and GPU p50/p95/max, the worst frame, warmup and timestamp coverage (missing timestamps and the 2,048-pass cap reported), and the top drawings by work counters.

## Tracks / scope

### Track 1: work counters and the warning (first chunk)
- Collect the counters in lowering and encoding, each effect job keeping its node.
- Baseline: measure the seven demos (pinned revisions and events files) at `--ratio 2` and in Chrome with the live page's counter. A first sparse-capture baseline is in `scratch/perf-baseline/` (2026-11-21; GPU ms p50 at ratio 2: diorama 108, gallery detail 42, card stack 28, spring tiles before its sketch fix 25, depth gallery 10, stars 7, easing showcase 1.1). Before/after comparisons use the same instrumentation, adapter, ratio and render cadence: once Track 2 lands, the baseline is re-taken with all-frame timing on the pinned pre-fix revisions.
- Set budgets from that table, separately at ratio 1 with the real sparse CLI and `examples:check` cadence and at ratio 2: the four slow demos (diorama, gallery detail, card stack, spring tiles before its fix) warn; the others and every example do not.
- Headless renders only captured frames (`src/headless/scene/surface.ts:140`); the warning states which frames it inspected. Without `--timing` it inspects captured frames; with `--timing`, every frame. `examples:check` captures sparsely at ratio 1 and judges against the ratio-1 budget; the warning fails the check like any framed warning (`examples-check.ts:41`) only after the ratio-1 calibration shows the slow demos warn and no example does.
- Tests: 24 shapes with large glows warn and name them; the same with gradient glows does not; a scene whose brushed strokes miss preparation every frame warns; one large picture turned every frame warns by redrawn area (the card-stack case).

### Track 2: timing over every frame
- With `--timing`, render every frame; skip readback and capture-only work on uncaptured frames.
- End-of-run summary as in the Ontology. Per-drawing GPU time is not attempted (clip and brush passes batch several drawings; timestamps are optional and capped); drawings are ranked by work counters.
- Document `--ratio 2` as the screen most people see.

### Track 3: downsampled large blurs
- `encodeFx` selects the path explicitly for glow, shadow and `blur` effect stages; bevel and lighting (`src/gpu/draws.ts:186`) and `hold` callers stay at full resolution. When σ in device pixels exceeds a threshold (about 4), downsample by 2 (by 4 above about 16), blur with σ scaled, upsample bilinearly.
- Grid contract, per axis with factor f: extend the job rect so both ends are multiples of f in the job's device coordinate space (floor the lower bound, ceil the upper; this covers negative and odd origins and f = 4), pad with transparency, downsample with a box of f×f samples centered on each coarse texel, blur, upsample bilinearly with coarse texel centers at (k + 0.5)·f, and crop back to the original rect. Inside a kept picture the grid is anchored in raster space before the placement translation, so a kept tile can still move by any whole device pixel. Premultiplied alpha throughout; shadow offsets apply at full resolution; each axis picks its factor.
- Evidence: the frozen Skia reference fixtures (`test/gpu/fixtures.ts`) stay as they are and must still pass; they run at ratio 1 with σ at most 10 and a permissive metric (`test/gpu/compare.ts:43`), so they are a floor, not the gate. The gate is new comparisons against the full-resolution path, asserting that factors 2 and 4 actually ran, measuring maximum and mean error in the halo band across subpixel motion, odd and negative origins, and mixed axis factors. Wash and repeatability checks stay. References are never regenerated from the new renderer; raising the threshold means re-measuring the demos and keeping both factors exercised by tests.

### Track 4: fix the demos and record before/after
- Fix the four slow demos where the fix is the sketch's (the diorama keeps painted strokes in a picture and adds new ones) and re-measure against the baseline table: `--timing --ratio 2` and Chrome frames per second.
- Card stack: demonstrate a faster authoring pattern under the same interaction (cards drawn as groups while they move, faster blur for their shadows). If it still exceeds the ratio-2 budget, record it here as a remaining exception to "no foot-guns", pending the raster-reuse plan, and tell the boxholder.

**Outcome (2026-11-22).** Ratio 2, every frame timed, pinned pre-fix sketches on the old renderer against fixed sketches on the new one; Chrome at device pixel ratio 2 under a scripted pointer.

| Demo | GPU p50 / p95 / max, ms | Chrome frames/s | Sketch fix |
|---|---|---|---|
| Spring tiles | 17.8 / 54.5 / 63.8 → 1.8 / 1.9 / 2.0 | 45 → 60 | the earlier one (one glow layer) |
| Gallery detail | 51.9 / 64.2 / 71.6 → 6.4 / 9.6 / 14.8 | 7 → 60 | resting cards' and thumbs' shadows each one blurred layer |
| Card stack | 26.9 / 52.1 / 72.1 → 7.7 / 9.6 / 17.2 | 14 → 59 | cards below the top square to the page; their shadows one layer; a turned card drawn as a group |
| Watercolour diorama | 82.1 / 101 / 118 → 4.7 / 9.9 / 66.7 | 8 → 60 | finished reveal strokes kept in a picture; the torn edge a kept mask, not a clip |

The diorama's steady cost was its torn-paper clip (a self-crossing outline of about a thousand edges, tested at every pixel), so a sixth counter, clip edge tests, joined the warning. The card stack, the remaining exception here, left the list with [canvas-loop-picture-turns](canvas-loop-picture-turns.md) (2026-11-22): a turned picture now draws once per scale step, and the pinned drag and fling at ratio 2 stays under both budgets (later-frame effect reads 209 M → 83 M, tile pixels 2.4 M → 0.70 M; GPU p50 8.1 → 3.7 ms), with Chrome at 60 frames/s. The fixed diorama still warns on the frames that first paint its large pictures (one-off, not every frame).

## Could this be simpler?

The simplest version is the warning alone. It tells authors to avoid per-shape blur, but leaves the most common case slow, and the boxholder asked for no foot-guns; Track 3 is small and removes that one. A scene-side score would avoid touching the renderer, but it cannot see culling, padded effect jobs, brush cache hits, or tile reuse, so it would warn wrongly in both directions. Per-drawing GPU timing and raster reuse are cut from this plan.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Budget too strict: fine sketches warn | Planned (calibration table) | Constants with notes | Clear |
| Budget too loose: slow sketch passes | Planned (three slow demos must warn) | Same | Silent if wrong; the table guards it |
| A one-off expensive frame between captures | Partly: `--timing` inspects every frame | Warning states the frames inspected | Clear |
| Logging the warning triggers an extra capture | Planned | Non-capturing log path | — |
| Downsampled blur differs from references | Existing Skia fixtures | Threshold or path not used | Clear (fixture fails) |
| A moving halo shimmers | Planned | Grid aligned to device pixels | Clear (comparison) |
| Counters disagree with real GPU time | Planned (baseline vs. after) | Recalibrate | Visible in `--timing` |
| `--timing` on every frame slows long runs | No | Only with `--timing` | Documented |

## NOT in scope

- A browser timing overlay with per-stage GPU times (WebGPU timestamp queries need a flag or permission in Chrome); the live page keeps its fps counter. A follow-up if headless `--ratio 2` timing proves a poor predictor.
- CPU profiling of sketch `draw` code beyond the existing draw/update summary.
- Picture raster reuse under rotation and scale (deferred to its own plan; see Smallest fix).
- Per-drawing GPU time.
- Other gaps the demos found (springs for points, open polylines, wheel events, rounded-rect clips): separate work.
- Image assets (`canvas-loop-images.md`), being built in parallel.
