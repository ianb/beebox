---
title: "dapple memory: drop duplicate data, size caches to the view, and guard headless figure runs"
status: implemented
workstream: canvas-brushes
issues:
  - ../../../issues/closed/bugs/2026-11-28-headless-figure-run-has-no-memory-cap.md
  - ../../../issues/closed/code-quality/2026-11-28-dapple-tile-lowering-heap-churn.md
---
# dapple memory

**Leftovers moved (2026-12-26):** the process-memory report of Track 0 and the further headless reductions are [ianb/dapple#26](https://github.com/ianb/dapple/issues/26). The limit outside the box stays in `issues/bugs/2026-11-28-headless-figure-run-has-no-memory-cap.md`.

A large dapple figure (a neighborhood map) holds 431 MB in the renderer's own counters in the browser (`held`, after a pan-and-zoom session), and its page process is about 1 GB above a blank page's. A headless `bbx figure run` of it peaks at 1.1–1.4 GB. On production, a box agent ran it twice through `run-one` directly; each run, beside the box's other processes, pushed the box past its `MemoryHigh` and stalled every process in it, the first for an hour. This plan cuts the duplicate and oversized memory, makes caches follow the view, and stops a headless run before it can stall its box.

**Issues addressed:** `issues/bugs/2026-11-28-headless-figure-run-has-no-memory-cap.md` (the stall), `issues/closed/code-quality/2026-11-28-dapple-tile-lowering-heap-churn.md` (related: per-frame texture churn; that issue's heap churn is in the tile path). Searched the queue for "memory", "budget", "MemoryHigh", "heap", "atlas", "mesh cache": nothing else.

## Design

No design section: this changes no surface a person meets. The one visible change is the error text of a headless run stopped for memory (Track 1), which follows the existing timeout message's form.

## Smallest fix and budget

**Smallest fix for the reported problem:** Track 1 alone (the guard). It stops a run from stalling its box, but the map still cannot render on the server, and the browser still holds 520 MB.

**Chosen:** all eight tracks, per the boxholder (2026-11-28): "yes on all of them, those all sound like good optimizations", after a list naming tracks 2–8 and the guard.

| Track | Source | Tests |
|---|---|---|
| 1 Guard headless runs | 180 | 100 |
| 2 Drop chunk CPU arrays after upload | 60 | 40 |
| 3 Testing-mode call sites and audit budget | 200 | 60 |
| 4 Coverage atlas format | 30 | 30 |
| 5 Mesh band height | 10 | 10 |
| 6 Pool size buckets | 60 | 40 |
| 7 Asset image eviction | 60 | 40 |
| 8 View-sized cache budgets | 120 | 80 |
| 0 Page-process accounting | 80 | 0 |
| 9 Captures written as they arrive | 60 | 30 |

About 860 source and 430 test lines; docs about 60 (dapple `docs/perf.md`, the box figure guidance). No generated output. Not a BIG CHANGE.

## Stated preferences this plan trades against

- The boxholder, 2026-11-28: "We need to get the memory number down, I imagine this implies something similar for runtime memory", and "it's possible that we need to make major changes, e.g. viewports or whatever so stuff outside of frame isn't rendered at all". Track 8 is the viewport answer: off-screen content is already not drawn (see *What already exists*); what grows is what caches keep.
- The boxholder, 2026-11-21 (quoted in `docs/implemented-plans/dapple-zoom-and-tile-cost.md`): "we shouldn't have performance foot-guns". A cache that fills to a fixed 128 MB or 256 MB on any large figure is one.
- Bias toward strict: Track 1 fails closed wherever a cgroup limit exists. It is off only where there is no limit to protect (macOS dev), and the transcript says so.
- Pixel output: earlier renderer changes accepted "small tweaky pixel changes" (boxholder, 2026-11-28). Track 4 may change coverage by rounding; it is held to the existing tolerance tests, not to byte equality.

## What already exists

- **Off-screen work is partly skipped.** Mesh placement culls a bounded entry by its box before compiling it: `dapple/src/gpu/mesh-place.ts:207` *"if (e.box !== undefined && isEmpty(this.#device(a.m, e.box, w))) continue;"*. Before that, `place()` builds or looks up the program and checks eligibility, compiling scope clips (`mesh-place.ts:96`, `:144`); entries holding text, backgrounds or placements can lack a box (`mesh-compile.ts:156`); and the recorder records and resolves the whole scene first (`scene/recorder/view.ts:128`). The retained memory measured here is what caches keep after content was on screen; the cold recording and lowering cost of off-screen content is separate, and Track 8 measures it to decide whether deeper culling is worth a later plan.
- **Mesh cache:** `dapple/src/gpu/mesh-cache.ts:13` *"const BUDGET = 128 * 1024 * 1024;"*, applied separately to GPU and CPU bytes; least recently drawn chunks evicted at `beginFrame` (`:63-76`), never one drawn in the last frame. Measured after a pan-and-zoom session on the map: 393 chunks, 94.7 MB GPU, 95.3 MB CPU, all at one zoom step. Count grows with the area panned (254 → 393).
- **Chunk CPU arrays** (`vertices`, `indices`, `paints`, `stops`; `dapple/src/gpu/mesh-builder.ts:55-66`) are read only at upload, in `MeshCache.gpu` (`mesh-cache.ts:170-173`). The one other read is `clip.chunk.indices.length` (`mesh-place.ts:217`). `release({ keepCpu: true })` (`mesh-cache.ts:185-191`) keeps them to re-upload without recompiling; callers `renderer.destroy` (`dapple/src/gpu/renderer.ts:393`) and sleep when `keepCpuOnSleep` is set (`dapple/src/browser/scene/surface.ts:303`, default false).
- **Raster tiles:** `dapple/src/gpu/rasters.ts:83-85`, 256 MB budget plus a 32 MB idle budget; least recently placed go first.
- **Texture pool:** no ceiling; anything not reused in the next frame is destroyed (`dapple/src/gpu/pool.ts:77-88`). Over about 1,040 frames it created 1,239 textures, 2.7 GB in total, because layer sizes vary with the camera.
- **Coverage atlas:** an `r32float` page, additive signed-area accumulation (`dapple/src/gpu/atlas.ts:1-4`, `:117`). The live page was 2752×5184, 54.4 MB.
- **Mesh band targets:** one set, `BAND` rows tall (`dapple/src/gpu/mesh-pass.ts:38`), 4× MSAA color plus depth plus resolve, 36 bytes per pixel (`:44`): 3072×512, 54 MB.
- **Asset images:** kept until `destroy` (`dapple/src/gpu/images.ts:16-23`). A 1920×3918 photo, 28.9 MB, idle 60+ frames, stayed.
- **Testing-mode call sites:** `callSite()` (`dapple/src/scene/call-site.ts`) captures a 64-frame stack per recorded node, stored by `dapple/src/scene/recorder/view.ts:163`. Frame 0 of the map captures 65,236; later frames about 670. Testing mode also re-records every kept picture body in frames 1–2 (`AUDIT_FIRST = 2`, `dapple/src/scene/recorder/pictures.ts:141`).
- **Headless runs:** `runFigureJob` (`beebox/src/cli/commands/figure/run.ts:227`) spawns `bbx figure run-one` with `timeout` and `killSignal: "SIGKILL"`; `bin/bbx` execs node, so the child pid is node's. Box units: `MemoryHigh=2G`, `MemoryMax=2560M`, `MemorySwapMax=512M` (`beebox/deploy/systemd/box-sandbox.conf:42-44`). The box's cgroup files (`memory.current`, `memory.high`, `memory.events`) are readable from inside the unit (checked on production, read-only, 2026-11-28; `ProtectControlGroups` is not set).
- **Measurement tools:** `cli perf` reports `held` (renderer bytes) and the JS heap (`dapple/src/headless/perf/report.ts:82`).

## Prior art (external)

- cgroup v2 `memory.high`: "the processes of the cgroup are throttled and put under heavy reclaim pressure" when exceeded; it never invokes the OOM killer (kernel docs, https://docs.kernel.org/admin-guide/cgroup-v2.html, "memory.high"). Adopted as the reason Track 1 watches `memory.events` `high` rather than waiting for `memory.max`.
- WebGPU `r16float` is blendable and renderable on every adapter (core texture format table, https://www.w3.org/TR/webgpu/#texture-format-caps). Evaluated for Track 4; precision is checked by test.
- PixiJS on the same map snapshot: 135–150 MB JS heap after GC (WebGL), and about 850 MB–1 GB of browser process memory above a trivial full-window page. Evaluated only: a second renderer would not fix memory.

## Ontology

- **Chunk** (`mesh-builder.ts:55`): a compiled run of nodes. After Track 2 its CPU arrays are optional: present until upload, absent after.
- **Box memory** (new, `beebox/src/cli/commands/figure/box-memory.ts`): the box's cgroup `current`, `high` and `high` event count, or `unguarded`. Not a general resource monitor; read only by figure runs.
- **View area** (new term in dapple): the canvas's device-pixel area. Track 8 sizes budgets in multiples of it. It is not a viewport object; no new API.
- No other new nouns.

## Tracks / scope

### Track 0: account for the browser page process

- **What:** add per-process memory to `cli perf` (macOS `footprint` of the GPU process and the page's renderer, with a blank-page baseline in the same Chrome), and find what the page process holds outside the JS heap.
- **Why:** on the map, the page process measured about 1 GB while its JS heap was about 120 MB (`footprint`, 2026-11-28; PixiJS's page process on the same map was about 590 MB). The renderer's `held` counters cover GPU objects only; 2D canvases (`OffscreenCanvas` rasters, text measuring), WebGPU staging (`writeBuffer`/`writeTexture`) and decoded images are not counted.
- **Direction:** measure first, then fix within this plan if the owner is dapple and the fix is local (for example, a 2D canvas kept per raster tile, or staging buffers not released); otherwise record it and leave the fix to a later plan.
- **Tests:** none for measurement; any fix gets the test its track would.

### Track 1: guard headless figure runs

- **What:** `runFigureJob` reads the box's memory before starting and every 250 ms while the child runs. It refuses to start when `memory.high − memory.current < 512 MB`. It kills the child with SIGKILL when `memory.current` comes within 128 MB of `memory.high`, or when the `high` count in `memory.events` rises. `run-one` refuses a job without the token its parent passed.
- **Why:** the stall: a box above `memory.high` is throttled, not killed.
- **Limits of this guard:** it is best effort. The supervisor and the render share the box's cgroup, a poll can miss a burst, and the `high` event arrives after reclaim has begun. It checks both the box's `memory.high` and the shared slice's (`beebox/deploy/systemd/beebox-boxes.slice:17`, 75%), using whichever leaves less room, and polls every 100 ms. A hard limit enforced outside the render's cgroup (`Delegate=yes` on box units, or `systemd-run --scope -p MemoryMax=`) is a human decision, listed in the issue.
- **Ordering:** admission runs before preparation, so a refusal leaves the last run's output in place, and again just before spawn. Each invocation gets its own job directory (`_tmp/figure-run/<card>/job-<uuid>/`), so two runs of one card do not share `entry.mjs` or `job.json`. The child's stop reason is recorded (`timeout` or `memory`), and each has its own message.
- **Peak:** the error reports `VmHWM` from `/proc/<pid>/status` (the process's high-water mark), not `VmRSS`.
- **Direction:** `readBoxMemory(): { current, high, highEvents } | "unguarded"` from `/proc/self/cgroup` (`0::<path>`), walking up to the nearest ancestor with a numeric `memory.high`. `unguarded` when there is no `/proc/self/cgroup` or no limit. The run's error: "stopped: the box was near its memory limit (render peaked at 1.31 GB; box at 1.95 of 2.0 GB). Close other chats, or try again later." The peak comes from `/proc/<pid>/status` `VmRSS`. Token: `randomUUID()` in the job file and in `BBX_FIGURE_JOB_TOKEN`; a mismatch prints "`run-one` is internal: run `bbx figure run <card>`". `runFigureJob` takes a `cgroupDir` option for tests.
- **Vocabulary lock-ins:** `BBX_FIGURE_JOB_TOKEN`; the error's first words "stopped: the box was near its memory limit".
- **Tests:** `beebox/test/cli/commands/figure/run.test.ts` — a fake cgroup dir refuses at start; a rising `high` count kills mid-run. `run-one.test.ts` — a job without the token is refused.

### Track 2: drop chunk CPU arrays after upload

- **What:** after `MeshCache.gpu` uploads a chunk, release its four arrays and keep `cmds`, `shapes`, `bytes` and an index count.
- **Why:** 94 MB duplicated on the map, in the browser and headless.
- **Direction:** `Chunk` gains `indexCount`; the arrays move into `cpu: { vertices, indices, paints, stops } | undefined`. `mesh-place.ts:217` reads `indexCount`. `release({ keepCpu: true })` drops the chunk entirely (it is a pure function of its nodes and step: `mesh-cache.ts` header), so the next draw recompiles it. The CPU budget counts only chunks not yet uploaded.
- **Upload failure:** `gpu()` caches handles before the frame's asynchronous error scopes report (`mesh-cache.ts:153`, `renderer.ts:304`). Arrays are freed only after the frame validates; a frame that reports an error drops every chunk uploaded in it, so the next frame recompiles. Chunks compiled only for eligibility (`mesh-place.ts:144`) keep their arrays until uploaded, and count against the CPU budget.
- **Tests:** a renderer test draws a picture, releases with `keepCpu`, draws again, and compares pixels; every successfully uploaded chunk holds no arrays; a forced upload failure is followed by a correct redraw.

### Track 3: testing-mode call sites and audit budget

- **What:** intern call sites by their first sketch frame, and run the headless child with a V8 old-space cap. The testing-mode re-records keep their current cadence: deferring them can miss a warning (cross-model review, finding 3), and any reduction in diagnostic coverage is a human decision this plan does not take.
- **Why:** the headless peak (measured: 1,080–1,093 MB; interned sites alone 987–999 MB; interned sites with `--max-old-space-size=256`: 884 MB, run completes). V8 otherwise grows the heap to the same ceiling whatever is live.
- **Heap cap:** `runFigureJob` passes `--max-old-space-size=384` to the child (through `NODE_OPTIONS`; `bin/bbx` execs node). A run that needs more fails with V8's out-of-memory error, reported as "stopped: the figure needs more than 384 MB of JavaScript memory". The value is chosen by measuring the map and the dapple examples (`cli examples check`) and keeping 1.5× headroom over the largest.
- **Direction:** `callSite()` captures with a structured `Error.prepareStackTrace`, keys on the first non-runtime frame's generated position plus its caller chain, and on a miss formats one ordinary `.stack` (source maps still apply). The interned record keeps `{ line, stack }` with absolute paths (the refusal path re-parses them). The pool is scoped to a run. The ordinary formatter (Node's source-map formatter) is kept: the structured capture is a separate `Error.captureStackTrace` into an object with a temporary `prepareStackTrace` that returns structured frames for the key, and on a miss a normal `Error` is made at the same depth for its `.stack`. The intern map is capped at 10,000 entries; past that, capture is eager as today.
- **Tests:** the bundled CLI (`bbx figure run`) on a sketch whose helper is called from two sketch lines: two warning groups, and a deferred refusal whose stack names the sketch line.
- **Must stay identical:** the `(at path:line:col)` suffix (`dapple/src/scene/recorder/notes.ts:65,75,81`), off-canvas grouping by line, and "drew differently" / "asked for twice" (`dapple/src/scene/recorder/picture-calls.ts:51-53`). Pinned by `test/scene/recorder.pictures.test.ts`, `recorder.returned.test.ts`, `recorder.resolve.test.ts`, `test/headless/tea-runtime.gpu.test.ts`, `test/gpu/renderer.testing-mode.test.ts` (92 tests passed on the experiment).

### Track 4: coverage atlas format

- **What:** use `r16float` for the coverage page instead of `r32float`.
- **Why:** 54 MB at 4 bytes per texel for a value clamped to `min(|area|, 1)`.
- **Direction:** device setup already picks `r16float` when `float32-blendable` is absent (`dapple/src/device/browser.ts:47`), so `r16float` is already a shipping path. Force both formats on a capable adapter in one comparison, with heavy overlap, opposing edges and holes (signed intermediate sums are not bounded by the final clamp). Ship `r16float` as the default if the comparison is within the existing tolerance; otherwise keep today's choice and record the measured error. Measure the page's height too: 5184 rows means two device heights of pieces; if most pieces belong to one picture drawn as a mesh, they should not need coverage at all, and that is a separate finding to record, not to fix here.
- **Tests:** the existing renderer golden tolerance tests; one new test with many overlapping edges in one pixel.

### Track 5: mesh band height

- **What:** `BAND` 512 → 256 rows.
- **Why:** 54 MB → 27 MB for the one target set.
- **Direction:** a constant; re-run `cli perf` on the map and the benchmark to check that frame time does not rise more than 5%.

### Track 6: pool size buckets

- **What:** round pool texture sizes up to buckets (powers of 2^(1/2) above 256 px) so a moving camera reuses textures instead of creating new ones.
- **Why:** 1,239 creations (2.7 GB) over 1,040 frames; each creation costs driver time and fragments GPU memory. Live bytes rise by at most the bucket slack (about 41% per dimension in the worst case), so the trim keeps its one-frame rule.
- **Direction:** `pool.ts` `acquire` rounds `w`, `h`; callers already use a sub-rect where they need exact size (check each `acquire` caller, listing them in the commit).
- **Tests:** sizes that cross a current 64 px rounding boundary (`pool.ts:23`) across frames reuse one texture; on the map's pan session, creations fall and the retained pool bytes stay at or below today's plus 10%. Large atlas pages keep exact sizing if bucketing them costs more than Track 4 saves.

### Track 7: asset image eviction

- **What:** destroy an asset image's texture after 120 frames undrawn; upload it again from its decoded pixels when drawn.
- **Why:** a 28.9 MB photo stayed on the GPU while not shown.
- **Direction:** `images.ts` treats asset versions like other versions with an idle count. Check that the decoded pixels are still held (CPU) so re-upload needs no decode; if they are not, keep the image's current behavior and record that.
- **Idle clock:** counted in rendered frames; a still layer reused without sampling the image does not count as a use (`dapple/src/gpu/mesh-still.ts:102`). Headless renders only captured frames (`dapple/src/headless/tea-runtime/runner.ts:208`), so the threshold is also reached after 10 s of wall time without a sample.
- **Tests:** draw an asset image, then frames where only a reused still layer shows it, then frames without it; assert `held.imageBytes` falls to 0, draw it again and compare pixels.

### Track 8: view-sized cache budgets

- **What:** the mesh cache and raster tile budgets become multiples of the view area, with the current fixed values as ceilings. Eviction keeps today's recency order and trim points.
- **Why:** a cache that only clears at 128 MB or 256 MB grows with how much of a large figure has been seen, not with what is on screen.
- **Direction:** `budget = clamp(k × viewArea × bytesPerPixel, floor, ceiling)`, with `k` chosen by measurement (start at 6 screens). No per-entry position: a chunk can be placed at several spots and the device box is clipped to the view (`mesh-place.ts:198`); raster tiles are keyed in translation-independent space (`rasters.ts:161`). The working set drawn in the last frame is never evicted; when it alone exceeds the budget, the cache holds it and evicts everything else, as today. Also record, on the map, the cold per-frame cost of recording and lowering off-screen content, for a later decision on deeper culling.
- **Tests:** a renderer test pans a large picture across 20 screens and back, for meshes and for tiles, and asserts `held.meshBuffers` and `held.tileBytes` stay below the budget; the `cli perf` benchmark's frame time is checked against today's.

### Track 9: write headless captures as they arrive

- **What:** `FrameRecorder` encodes and writes each distinct capture when it is taken, instead of holding raw pixels for every capture until the end (`dapple/src/headless/recorder/frame-recorder.ts:140`, `:195`).
- **Why:** a 1440×900 capture is 5.2 MB raw; logs, events and snapshots force captures between `--every` intervals, so a long run with many events holds hundreds of MB.
- **Direction:** keep deduplication by hashing each capture; keep the output file names and transcript references unchanged.
- **Tests:** the existing recorder tests; one run with 50 forced captures asserts that peak heap does not grow with the capture count.

## Could this be simpler?

The simplest version is Track 1 plus Track 2: the stall can no longer happen, and the map loses 94 MB everywhere. That leaves the server render at about 1 GB, still over the 512 MB admission floor beside two chats, so the map could not render on the server. Track 3 is what brings the headless run under 850 MB. Tracks 4–7 are small and independent. Track 8 is the only one with design risk; it is last so the others' savings are measured first, and it is the one the boxholder asked about directly. A smaller Track 8, lowering the fixed budgets to 64 MB, would cut memory on large figures but would make a small figure on a large screen thrash; the view-relative budget avoids that.

## Subplans

None.

## Failure modes

- **Track 1 kills an innocent run:** a run started while another chat's process is growing. The message names both numbers, so the agent can tell. Accepted.
- **Track 1 never fires:** the cgroup path differs (cgroup v1 host). `readBoxMemory` returns `unguarded` and the transcript says "memory guard off: no cgroup limit". Production is cgroup v2 (checked).
- **Track 2 recompiles after sleep:** a woken figure recompiles its chunks; the first frame after wake is slower. Accepted: wake already re-uploads.
- **Track 3 interns two different sites as one:** two calls whose first sketch frame and caller chain are equal are the same site for every warning text. A collision across sketches cannot happen within one run.
- **Track 3 heap cap too low:** a large but legitimate figure stops headless. The message names the cap; the cap is set from measured examples with headroom.
- **Track 4 precision:** heavy overlap in one pixel loses precision in `r16float`; caught by the new overlap test, with `r32float` as the fallback.
- **Track 9 output order:** writing captures as they arrive must keep deduplication and the transcript's frame references; checked by the existing recorder tests.
- **Track 8 thrash:** a budget too small recompiles chunks each frame when panning back and forth; measured by `cli perf` before landing.

## Agent-flow / user-flow edge cases

- A box agent that hits the Track 1 refusal retries at once. The message names the box's use and limit, so the agent can see the box is full; the figure guidance gains one line: a run stopped for memory is the box's state, and retrying at once will stop again.
- A box agent that copies a job file and calls `run-one` gets the "internal" refusal naming the right command.
- A person sees no change except less memory and, after Track 8, possibly a brief recompile when panning back to a far area.

## NOT in scope

- Map-side changes (the box's own sketch code). They belong to the box and go through a box chat.
- A bigger server, and `systemd-oomd` on the box units. Both are boxholder decisions, listed in the issue.
- Changing the per-box `MemoryHigh`/`MemoryMax`.
- The tile path's heap churn (the related issue stays open; this plan only addresses the texture churn shared by both paths).
- Reducing Dawn's own memory (about 250 MB) or the JS heap's garbage ceiling.

## Open design questions

None inside Track 1. Track 8's `k` is chosen by measurement during that track.

## Knowledge audits

None: the agent-facing change is one line in the figure guidance and the refusal texts, which say what to do.

## What will hold this after it ships

- Acceptance workloads, before and after, recorded in dapple `docs/perf.md`: (a) browser: `cli perf` on the map with the engage, pinch, wheel-pan and button script used for the census, reporting `held`, JS heap and page/GPU process footprint; (b) headless: `bbx figure run` on the map card with `--frames 60 --every 1000`, reporting the child's `VmHWM` (Linux) or peak RSS (macOS).
- The Track 3 experiment is `scratch/callsite/experiment.diff` in the session scratchpad; its measurements are re-run on the implementation, not cited from the experiment.
- The Track 1 tests; the Track 2, 7 and 8 renderer tests on `held`.

## Implementation order

0 (measurement only, so its findings can join a later track), 1, 2, 3, 9, 4, 5, 6, 7, 8. Commit after each, with `cli perf` `held` and headless peak RSS recorded in the commit message.

## Rollout shape

All tracks land together after cross-model review and the boxholder's yes. Track 1 needs no migration; it is active on the next deploy. Server renders of the map stay off until Track 1 is deployed and the headless acceptance run (b) peaks below 900 MB; Track 1 is best effort, so restoring them also needs one run on production beside an open chat, watched with `memory.current`.

## Outcome (2026-11-29)

Implemented in commits 29df8e9b9, 72690de7a, 699fe167f, 924606a2d and c45590af0. Measured on the map (macOS, Metal):

| Measure | Before | After |
|---|---|---|
| `held.meshCpu` | 94.2 MB | 0.47 MB |
| GPU buffers created in a pan session | ~104,000 | 1,401 |
| `writeBuffer` calls in a pan session | ~328,000 | 2,059 |
| Page process `partition_alloc` (memory-infra) | 201 MB | 74 MB |
| Pool texture creations in a pan session | 1,186 | 678 |
| Map frame p50 | 30.0 ms | 27.3 ms |
| Browser GPU + page process footprint after the pan script | 1,740 MB | 1,481 MB |
| Headless child peak RSS, a capture every frame (60) | 2,058 MB | 1,134 MB |
| Headless child peak RSS, `--frames 60 --every 1000` | 1,080–1,170 MB | 1,077 MB |

Not shipped, after measurement: Track 4 (`r16float` failed the tolerance at about 16 opposing windings per pixel; filed as `issues/closed/bugs/2026-11-29-dapple-r16float-coverage-overlap-error.md`) and Track 5 (256 or 384 rows were 8–12% slower per frame).

Deviations: Track 6 keeps a free texture up to 30 unused frames under a 32 MB idle cap, instead of a one-frame trim; Track 7 also evicts `v.pixels` images (the map's photo is one); Track 10 (per-frame buffer arena) was added from Track 0's census.

The headless estimate in *Smallest fix and budget* did not hold. The child's peak at sparse captures is JS heap about 360 MB (under the 384 MB cap), external buffers about 114 MB, Dawn about 250 MB, and the figure's GPU objects about 350 MB, which on Metal and on the server's software Vulkan are host memory. The `meshCpu` arrays were outside the V8 heap figure but inside RSS; their removal is offset by V8 using the heap up to its cap. Further headless reductions (a lower heap cap, smaller kept still layers, a smaller headless canvas) need a follow-up plan.

Open human decisions: a hard per-render memory limit outside the box's cgroup, and a guarantee for the render when its `figure run` parent dies abruptly.

## Follow-up tracks (2026-11-29)

From the page-process and pool census (private-copy experiments, `scratch/memory-exp/out3/`, `out4/`). Correction to the earlier figure: the page renderer alone is 447 MB after GC for dapple and 413 MB for PixiJS WebGPU; the "+600 MB" summed six renderer processes. The gap that remains is allocation churn (4.3 GB of JS allocated per pan script against 0.28 GB) and three single costs. The boxholder approved all four: "yes, go ahead with all".

- **Track 11, banded image upload.** `dapple/src/gpu/images.ts:55-59` uploads a 28.7 MB raster with one `writeTexture` and a whole-image premultiplied copy, leaving a 30 MB Dawn transfer chunk mapped in each process. Upload in bands of about 1 MB, premultiplying per band. Measured: renderer mapped memory 30 → 0 MB, GPU process about −30 MB, frame identical.
- **Track 12, allocation-free `transformed()`.** `dapple/src/scene/bounds.ts:40`, called per entry from `mesh-place.ts:199`, builds four arrays and an iterator per box (about 1.1 GB per script). Compute the transformed corners into locals. Measured: 4.3 → 3.4 GB per script, lowering −15%, frame identical.
- **Track 13, full-view rectangles without the coverage atlas.** Three full-view four-point rectangles (background fill, ground fill, canvas clip) take 12.6 of the atlas page's 12.8 Mpx (`atlas.ts:118`; lowered at `lower.ts:333-338`). Draw an axis-aligned rectangle with analytic coverage instead (exact for pixel-aligned edges; a box filter for fractional edges), so the page shrinks from about 49 MB to about 1 MB. Tests: a fractional-edge rectangle matches today's coverage within the existing tolerance; the map's frame matches.
- **Track 14, bind group reuse and a `deepFreeze` fast path.** About 690 `createBindGroup` calls per frame (`mesh-pass.ts:208,209,276`, `draws.ts:49,141`); cache by the identity of the resources bound (invalidated when a buffer, texture or arena page is destroyed). `browser/runtime/freeze.ts:22` uses `getOwnPropertyDescriptor` for every property (109 MB per script); skip already-frozen objects and plain arrays of primitives. Test: a warm frame creates no bind groups; pixels unchanged.

Acceptance: the census pan script, page renderer and GPU process footprint after GC and before GC, `held`, JS bytes allocated per script, frame p50/p95, and a pixel comparison against the current head.

### Follow-up outcome

Tracks 11-14 are implemented in 4bc6ec7c9 (12), fcd7ec3f5 (11), f5b93d996 (14), 328016bb6 (13) and review fixes 14992c63c. The map's headless frames are byte-identical to the commit before Track 11. Measured on the pan script (single runs, about ±15 MB noise):

| Measure | Before | After |
|---|---|---|
| Page renderer after GC | 367 MB | 334 MB |
| GPU process after GC | 917 MB | 807 MB |
| `held` | 277 MB | 227 MB |
| JS allocated per pan script | 4,558 MB | 3,410 MB |
| `present.render` p50 / p95 | 12.5 / 19.1 ms | 10.9 / 17.2 ms |

Deviation: Track 14's `deepFreeze` does not skip already-frozen objects or primitive arrays, because the check costs as much as the work it skips. Not tested: the bind-group cache against an actual device loss. Review accepted one difference: with `r16float` coverage, a fractional-edge rectangle's alpha differs from the atlas by one level (the analytic value is more accurate); `issues/closed/bugs/2026-11-29-dapple-r16float-coverage-overlap-error.md` covers that format.
