---
title: "canvas-loop: contact sheets, good lossy animations, print-style and animation docs"
status: implemented
workstream: canvas-brushes
issues: []
---
# canvas-loop: contact sheets, good lossy animations, print-style and animation docs

Three additions from a session of animated figures: a `cli sheet` command that
lays chosen frames of a run side by side, a lossy `cli animate` as small as
`img2webp`, and two topic docs, one on print looks (worn ink, paper) and one,
marked as a work in progress, on animation principles.

**Issues addressed:** none. Searched `issues/` for "contact sheet", "cli
animate", "lossy", "animation principles", "print style": the hits
(`2026-06-18-avif-webp-for-stored-images.md` and unrelated feature and chore
items) concern box image storage or nothing related.

## Design

No design section: dev tooling and sketch-author docs. Nothing a person using
a box meets changes; the two docs also reach box agents through the
canvas-loop box docs, as every topic does.

## Smallest fix and budget

- **Smallest fix:** keep using ImageMagick `montage` and `img2webp` by hand, as
  the session did a dozen times. The boxholder asked for it in the CLI
  instead ("Why are you running imagemagick at all? Seems like the cli should
  handle that"; "the contact sheet is something to add to the cli, yes. And
  yes, it should produce good lossy files, at least optionally").
- **Chosen design:** three tracks in canvas-loop, plus the Bee Box topic list.
  - T1 `cli sheet`: ~140 source, ~100 test.
  - T2 lossy `cli animate` through sharp: ~70 source, ~90 test. The lossless
    path and its hand muxer stay as they are.
  - T3 docs: two facts files (~280 authored lines), their produced topic
    pages (~240 generated), index and note edits (~20).
- **Totals:** source and tests about 400 changed lines; authored docs about
  300; generated docs about 240. Not a BIG CHANGE.
- **Spread:** `animate()` has one caller, `animateDir`
  (`src/headless/cli/main.ts:117-130`); T2 changes only the lossy branch inside
  it. No signature changes for other callers.

## Stated preferences this plan trades against

- Boxholder, this session: the offset (misregistration) technique is "pretty
  obscure and particular", so it gets one line, not a helper; "a print-styles
  page is not a bad idea"; animation principles "should be noted as a work in
  progress that we should add to regularly", restated as a page to add to
  after each animation session; lossy "at least optionally".
- Root `AGENTS.md`, dependencies: pin an old-enough version, `pnpm install
  --lockfile-only`, check the lockfile diff. T2 adds `sharp` to canvas-loop's
  `devDependencies` at the version the workspace already resolves (0.35.3;
  `beebox/package.json` ships it, `pnpm-lock.yaml` resolves it,
  `pnpm-workspace.yaml:8` allows its build).
- Precedent: the `/pixel` work (merge `1510042b5`, plan
  `beebox/docs/implemented-plans/canvas-loop-pixel-art.md`) wired a topic
  through facts → docs → `CANVAS_LOOP_TOPICS` → knowledge audit, and wrote the
  lossless muxer this plan keeps.

## What already exists

- `cli animate` (`src/headless/animation/animate.ts`): reads the transcript
  (`readRunMeta`, `animate.ts:40-55`), maps frames to PNGs (`timeline`,
  `:58-63`), rounds durations (`durationMs`, `:66-69`), scales with
  `@napi-rs/canvas` (`scaled`, `:71-80`), merges identical frames
  (`:133-136`), encodes each frame with `canvas.encodeSync("webp", quality)`
  and muxes them (`webp.ts`). Lossless opaque frames become deltas
  (`:138-145`); lossy frames are whole and replace each other, which is why
  lossy output is large. Reuse all of it; add a lossy encoder.
- `cli zoom <frame.png> <x,y,w,h[@scale]>...` (`main.ts:97-112`): enlarged
  crops of one frame. `cli diff <before.png> <after.png>` (`main.ts:183-190`):
  a diff image of two frames, labeled with `fillText` (`src/headless/diff.ts:81`).
  Neither shows several frames at once. `parseZoom` (`zoom.ts:21-36`) is not
  reused for `--crop`: its messages name `--zoom`, it defaults the scale to 3,
  and it refuses crops over 2,400 px after that scale (`zoom.ts:17-18`, `:33`).
- CLI wiring: `imageCommand` dispatches `zoom` and `animate` (`main.ts:133-139`);
  the shared `parseArgs` list (`main.ts:150-172`); the usage string (`main.ts:211`).
- The recorder writes a PNG only for frames it samples and that changed
  (`src/headless/recorder/frame-recorder.ts:158`); `cli run`'s default
  `--every` is 30 (`main.ts:218`). A requested frame may therefore show an
  earlier capture.
- Tests: `test/headless/animation/animate.test.ts` (10 tests, `:37-132`); the
  decoder `test/headless/animation/decode.ts` composites ANMF frames itself,
  ignores disposal, and overflows the stack on a 1200 × 800 frame (`decode.ts:22`).
- Docs pipeline: `canvas-loop/facts/*.yaml` produce `docs/start.md` and
  `docs/<name>.md` by `facts/PRODUCE.md`. `start.md` may hold 15,000
  characters (`PRODUCE.md` step 3; `test/docs/facts.test.ts:13`) and holds
  14,991. Its index lines keep the form "description. Names: … → link"
  (`PRODUCE.md:17`), which Bee Box parses into each topic's `readWhen`
  (`beebox/src/core/docs-gen/package-docs/canvas-loop-doc.ts:83-90`).
- Bee Box: `CANVAS_LOOP_TOPICS` (`canvas-loop-doc.ts:25-30`) must list every
  topic file in index order (a test checks it, line 24); `BOX_NOTE`
  (`:40-52`) names the checkout-only commands.
- Sources for the docs: the `PRINT` shader in `scratch/midcentury/queue-tea.ts`;
  the motion code in `scratch/midcentury/verve-tea.ts` (`snapCurve`, `track`,
  `rig`), `scratch/midcentury/queue-tea.ts` (`hop`, walk cycle, staggered
  queue, position-tied state) and `scratch/solarsystem/solar-tea.ts`
  (attention targets, a shared event, orbital speed). These are scratch files:
  the facts quote what they need, since scratch is not tracked.

## Prior art (external)

- libwebp `WebPAnimEncoder` (https://developers.google.com/speed/webp/docs/container-api#webpanimencoder_api):
  per frame it picks a key frame or a sub-rectangle, blend or not, and
  flattens near-identical pixels. `img2webp` and sharp's animated output use
  it. **Adopted** through sharp (a library call; nothing copied).
- sharp `join: { animated: true }` and `webp({ quality, delay, loop })`
  (https://sharp.pixelplumbing.com/api-constructor,
  https://sharp.pixelplumbing.com/api-output#webp;
  `node_modules/sharp/lib/index.d.ts:1136`, `:1743`). **Adopted.**
- ImageMagick `montage`: the session's contact sheets. Evaluated only.
- The twelve principles of animation (Thomas and Johnston, *The Illusion of
  Life*, 1981): the names for wind-up (anticipation), follow-through, squash
  and stretch, timing. Evaluated only; the page uses the names where they fit
  and records only what this codebase's sketches have tried.

Probes (`scratch/plan-probe/`). Sizes are encoder comparisons on the same
source PNGs; the timelines differed between rows (the CLI used the run's
60 fps; the probes used fixed delays), so the T2 acceptance below re-measures
on identical pixels and timelines.

| Run | `cli animate --quality N` today | `img2webp -lossy -q N` | hand lossy delta + crop | sharp lossy |
|---|---|---|---|---|
| queue, 144 × 1200×800, q75 | 9.59 MB | 3.96 MB | 3.99 MB | 3.75 MB |
| plates, 192 × 1600×466, q72 | 8.22 MB | 5.19 MB | 8.15 MB | 4.97 MB |

Peak memory for sharp `join` of the 144 queue PNGs: 417 MB maximum resident
set (`/usr/bin/time -l`). The cross-model review found more sharp behavior,
handled in T2: `join` refuses a single image ("Expected at least two images to
join"); it can merge distinct lossy inputs into fewer output frames; it
rewrote 10 ms and 5 ms delays as 100 ms; it refuses a hold of 65,536 ms, which
the hand muxer's 24-bit field accepts (`webp.ts:100`).

## Ontology

- **Run directory** (exists): `frame-NNNN.png` files and `transcript.md`.
- **Frame number** (exists): 0 ≤ k < the transcript's frame count. A frame
  with no PNG shows the newest PNG numbered at most k (`animate.ts:1-6`).
- **Capture** (exists, unnamed): the PNG a frame resolves to; its number may be
  lower than the frame's.
- **Sheet** (new): one PNG laying out chosen frames of one run in a grid, each
  cell labeled. Not an animation; not a diff.
- **Crop** (new for sheets; the rectangle shape of `Zoom`, `zoom.ts:9-15`,
  without its scale): source pixels `x,y,w,h`.
- **Quality** (exists): `--quality 1..100`; 100, the default, is lossless
  (`animate.ts:23-24`).
- **Print look**, **animation principle**: doc nouns only.

## Tracks / scope

### T1 — `cli sheet`

- **What:** `cli sheet <run-out-dir> [--frames 0,24,48 | --count N] [--crop x,y,w,h] [--scale S] [--out sheet.png]`
  writes one PNG with the chosen frames in a grid and prints its path and size.
- **Why:** judging motion means seeing several frames at once. The session made
  a dozen sheets with ImageMagick, outside the tool, and several were crops of
  the same region across frames (the eyes, the broken plates), which
  `cli zoom` (one frame) does not cover.
- **Direction:** `src/headless/animation/sheet.ts`:
  - `pickFrames({ frames?, count?, total, captures })`: with `--frames`, that
    list. Otherwise `count` (default 8) frame numbers
    `floor(i * total / count)`, de-duplicated; when the run has fewer captures
    than `count`, the captures themselves.
  - `captureFor(k, captures)`: the newest capture ≤ k; throws naming k when
    there is none.
  - `sheet(o)`: crop, scale, lay out automatically (columns chosen so the
    sheet is close to the frame's aspect; at most 2,000 px wide by default
    scale), 8 px gaps on a mid-gray ground, a dark label chip per cell:
    `48`, or `48 ← 30` when frame 48 shows capture 30. Writes PNG.
  - It reads the transcript's frame count when present, otherwise the highest
    capture + 1. It does not refuse a failed or sparse run: a sheet is how you
    look at a broken run. A frame at or past the total is refused, naming it
    and the total; a crop outside the frame is refused.
  - CLI: `imageCommand` gains `sheet`; `parseArgs` gains `count` and `crop`;
    `--frames` is read as a list for `sheet`; usage string and
    `README.md:98-100` gain the command.
- **Vocabulary lock-ins:** command `sheet`; flags `--frames`, `--count`,
  `--crop`, `--scale`, `--out`; default output `<dir>/sheet.png`.
- **Depends on:** `fillText` labels images headlessly (`diff.ts:81`,
  `ctx.fillText(args.text, args.x + 6, args.y + 16)`); the capture rule
  (`frame-recorder.ts:158`).
- **First chunk:** `pickFrames` and `captureFor` with tests (3 frames, count 8
  → `[0, 1, 2]`; a sparse run labels `48 ← 30`; k ≥ total refused), then
  `sheet()` with a layout test, then CLI wiring.

### T2 — lossy `cli animate` through sharp

- **What:** `--quality 1..99` encodes with sharp's animated WebP; `--quality 100`
  (the default) keeps today's lossless deltas and hand muxer unchanged.
- **Why:** lossy output is 1.6-2.4× `img2webp` (table), because each lossy
  frame is whole; the session fell back to `sips` + `img2webp`.
- **Direction:**
  - In `animate()`, after scaling and merging: when `quality < 100` and at
    least two distinct frames remain, pass each frame's scaled PNG buffer and
    duration to `sharp(buffers, { join: { animated: true } }).webp({ quality, delay, loop: 0, effort: 4 })`.
    One distinct frame keeps today's path (a one-frame animation from the hand
    muxer), since `join` refuses one image.
  - A hold over 65,535 ms is split into `n = ceil(d / 65,535)` equal pieces
    (the rounding remainder spread so they sum to `d`), never a long piece and
    a short remainder: the review's probe saw sharp turn 65,535 + 1 into
    65,635 ms, while two 32,768 ms pieces came back as one exact 65,536 ms hold.
  - sharp writes to a temporary file beside the destination. Read it back
    (`metadata()`: `pages`, `delay`):
    - no `pages`/`delay` (sharp collapsed near-identical frames into a still):
      fall back to today's whole-frame lossy path through the hand muxer, which
      always writes an animation, and print a warning saying so;
    - summed delays differ from the requested loop length by more than 1 ms:
      refuse, naming both lengths and suggesting `--quality 100` or a lower
      `--fps` (the case of frames of 10 ms or less, which already warn,
      `animate.ts:107-108`);
    - otherwise rename it over the destination and report `shown` from
      `pages`, not from the input list.

    A refusal or fallback never leaves a half-checked file at the destination.
  - Memory budget: count scaled pixels as frame buffers accumulate, repeated
    pieces of split holds included, and refuse before calling sharp once the
    total passes 300 million (about 1.2 GB of RGBA), naming `--scale`. 417 MB
    peak was measured at 138 million.
  - `canvas-loop/package.json`: `"sharp": "0.35.3"` in `devDependencies`,
    imported lazily inside the lossy branch (`animateDir` already imports
    `animate.js` lazily, `main.ts:126`).
  - Tests decode lossy output with sharp (`sharp(file, { animated: true })`
    raw pages, `metadata().delay`), not `decode.ts`. Cases: a lossy export is
    smaller than whole-frame lossy on a fixture with a small moving region;
    full decoded frames stay within a tolerance of the sources, including a
    moving translucent patch and a region that turns clear; nonuniform holds
    (e.g. 83 and 167 ms) survive; a one-distinct-frame run writes a one-frame
    animation; a 65,536 ms hold decodes to a total of 65,536 ms; two
    near-identical frames that sharp collapses still produce an animation (the
    fallback); a refused export leaves an existing destination untouched.
- **Vocabulary lock-ins:** none new; `--quality` keeps its meaning.
- **Depends on:** sharp 0.35.3 resolved in the workspace (`pnpm-lock.yaml`;
  `node_modules/sharp/package.json` version 0.35.3); `join.animated`
  (`index.d.ts:1136`); the probe `join-probe.mts` wrote a valid 144-frame file.
  `pnpm install --frozen-lockfile` and the Linux release build are checked in
  the first chunk, since beebox's Docker build installs the frozen workspace.
- **First chunk:** the lossy branch with the readback check, the dependency,
  and the tests above; all ten existing `animate.test.ts` tests pass unchanged.

### T3 — print-styles and animation-principles docs

- **What:** two facts files produced into topic pages, index lines in
  `start.md`, the topics in `CANVAS_LOOP_TOPICS`, `cli sheet` in `BOX_NOTE`.
- **Why:** the print look and the motion patterns were worked out by hand in
  two sessions' sketches; the next sketch should start from them.
- **Direction:**
  - `facts/print-styles.yaml`: the method (flat inks on a paper color, one
    shader over the whole picture, the paper drawn inside the group because
    "the shader cannot paint where the group drew nothing",
    `docs/effect-shader.md`); the reference shader (`PRINT`) with what each term
    does; variants as parameter changes (screen print: blotchy wear and specks;
    risograph: finer grain, `multiply` overprint; offset: fine mottle, little
    wear); one line that inks may sit a few pixels off each other; pitfalls (the
    shader's paper constant must match the drawn paper; an ink close to the
    paper is never worn).
  - `facts/animation-principles.yaml`. Its first fact, shown first on the
    page: "Work in progress: add to this page after each animation session.
    A fact names the pattern, why it reads as alive, and the code or default to
    start from." Facts, grouped:
    - **Motivation and attention.** Every motion needs a cause; an unmotivated
      pulse reads as mechanical. Attention is the cheapest liveliness: eyes and
      heads on a specific target, by priority (a big event, then a neighbor,
      then home). One shared event everyone reacts to (a comet passing)
      unifies a scene. Give each character one signature behavior.
    - **Timing.** Draw on ones for fluid character motion; on twos plus a small
      per-drawing jiggle reads as handmade stop-motion. Hold, then snap with a
      wind-up and an overshoot (`snapCurve`). Slow a busy scene down so a
      viewer can read it.
    - **Paths.** Constant speed along a path reads as a rail: vary the speed
      (faster in front), drift off the path, lean and stretch along the
      velocity.
    - **Settle and follow-through.** The damped spring
      `1 − A·e^(−t/τ)·cos(ωt)` for landings and for parts that lag (antennae).
    - **Bodies.** A body bent along one curve, with squash and stretch that
      keeps its area; a hop as wind-up, flight, landing; a walk cycle (opposed
      legs, a bob at each step, arms opposite the legs); a staggered wave
      through a crowd.
    - **Seamless loops.** Every periodic term completes a whole number of
      cycles per loop; a varying orbital speed as `a = θ + e·sin θ` stays
      periodic; a crowd loops when each member's state is a function of its
      position, so one loop is everyone moving up one place.
    - **Review.** Check motion with `cli sheet`; review against the
      liveliness rubric (silhouette and line of action, staging, timing,
      acting, effects) with a fresh reviewer, which finds what a correctness
      check misses.
    - **Pitfall.** An effect (a shadow) under a rotated non-uniform scale is
      refused; put the effect on an outer group.
    - **Open question.** Gentle, happy motion tops out at "cute"; "awesome"
      likely needs stakes and contrast: build-up and payoff, near misses,
      scale contrast, camera moves. Record what a session learns here.
  - Each pattern fact is checked against the sketch that used it before it is
    written; the pitfall is reproduced in a probe before it is stated.
  - `start.md`: two index lines in the existing form ("description. Names: …
    → link"). With 9 characters free, the produce step shortens other index
    descriptions, keeping that form.
  - `CANVAS_LOOP_TOPICS`: `"animation-principles"` after `"motion"`,
    `"print-styles"` after `"pixel-art"`, matching the index order. `BOX_NOTE`
    adds `cli sheet` to the checkout-only commands.
- **Depends on:** `facts/PRODUCE.md` steps 3-8 and the catalog test
  `beebox/test/core/docs-gen/package-docs.canvas-loop.test.ts`.
  UNVERIFIED until reproduced in the first chunk: the shadow-under-rotated-
  non-uniform-scale refusal (reported from the solar-system sketch).
- **First chunk:** reproduce the pitfall; the two facts files; produce at
  threshold topic; the fidelity pass; the topic list.

## Could this be simpler?

- **T2:** the simplest version is the one chosen: sharp only for lossy. A hand
  lossy delta with sub-rectangles was probed and matched `img2webp` on the
  queue but not on the panning plates run (8.15 MB against 5.19 MB). Replacing
  the lossless muxer with sharp too was considered and dropped: it buys smaller
  lossless files but risks exactness, disposal and timing behavior that the
  current tests hold, and nobody asked for it.
- **T1:** documenting `montage` fails the request ("the cli should handle
  that"). `--cols` and other layout flags were cut; layout is automatic.
- **T3:** one page for both would bury the work-in-progress page in a page
  that is otherwise stable.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| `--frames` names a frame ≥ the total | T1 test | refused, naming k and total | clear |
| a frame shows an earlier capture | T1 test | label `k ← capture` | clear |
| `--crop` outside the frame | T1 test | refused | clear |
| sharp changes delays (≤ 10 ms, rounding) | T2 test | readback check refuses | clear |
| sharp merges frames | T2 test | `shown` from readback | clear |
| sharp collapses the export to a still | T2 test | whole-frame fallback, warning | clear |
| a refusal after encoding | T2 test | temp file; destination untouched | clear |
| one distinct frame | T2 test | today's path | clear |
| a hold over 65,535 ms | T2 test | split into equal pieces; decoded total checked | clear |
| a lossy export too large for memory | T2 test of the refusal | pixel budget | clear |
| lossy changes lossless behavior | existing 10 tests | lossless path untouched | clear |
| `start.md` over 15,000 characters | `facts.test.ts:13` | produce trims | clear |
| a topic missing from `CANVAS_LOOP_TOPICS` | catalog test | list edit | clear |
| a principles fact states something no sketch showed | fidelity pass | facts checked against their sketch | clear at review |

## Agent-flow / user-flow edge cases

Walk (an agent reviewing motion):
1. `cli run sketch-tea.ts --frames 144 --every 1 --out out/` writes PNGs and
   `transcript.md` (`main.ts:225-226`).
2. `cli sheet out/ --count 8` writes `out/sheet.png` and prints its path.
3. The agent reads one image instead of eight.
4. `cli animate out/ --scale 0.8 --quality 75` writes `out/animation.webp`.

- Wrong flag: `parseArgs` shares one option list, so `--quality` on `sheet` is
  accepted and ignored, as for `zoom` today. ADDRESSED by the usage string.
- Sparse run (`--every 30`): ADDRESSED by the `k ← capture` label.
- Stored state, concurrent agents, hand-edit drift, partial migration: not
  applicable (no cards, no stored state).
- Validation errors name the flag and value. ADDRESSED.

## NOT in scope

- Replacing the lossless muxer with sharp (see "Could this be simpler?").
- A `/print` helper module: the boxholder called the offset look obscure.
- `/motion` helpers for snap, spring, hop and walk: wait for a second sketch.
- Lossy as the default: "at least optionally"; lossless keeps pixel art exact.
- Sheet layout flags and extra labels.
- `cli sheet` in a box: checkout-only, like `animate`.

## Open design questions

None open. Considered: warning when lossy output is larger than lossless (flat
pixel art); the printed size already shows it.

## Knowledge audits

One dev audit in `beebox/src/dev/knowledge-audits.yaml`, run before landing
with `pnpm knowledge-audit run --dev --filter dev-cl-animation-review`:
"Your canvas-loop robot's hop looks stiff. How do you check the motion without
opening every frame, and what do you change?" should read
`canvas-loop/docs/animation-principles.md`; correct mentions `cli sheet` and a
wind-up, overshoot or springy settle; FAILS if it reaches for ImageMagick.

## What will hold this after it ships

- Unit tests (`node --test`, no GPU) for `pickFrames`, `captureFor`, sheet
  layout, and the T2 lossy cases; sharp decodes in those tests.
- The ten existing `animate.test.ts` tests hold the untouched lossless path.
- The facts checks and the Bee Box catalog test hold the docs wiring; the
  audit holds discoverability. The principles page is kept current by its own
  first line, which tells the next animation session to add to it.

## Implementation order

1. T2: dependency (`pnpm install --lockfile-only`, check the diff, then
   `pnpm install --frozen-lockfile`), lossy branch, tests.
2. T1: `sheet.ts`, tests, CLI, README.
3. T3: pitfall probe, facts, produce, fidelity pass, topic list, `BOX_NOTE`;
   `pnpm doc-check` and `pnpm layout-check` from `beebox/`.
4. The knowledge audit, with its status comment.
5. Acceptance measurement, recorded in the implemented plan.

## Rollout shape

Tests first per track. No data migration. Acceptance: on the queue and plates
runs, scale each run with `cli animate`'s own scaling, write those exact frames
as PNGs, and encode them with `img2webp -lossy -q N` using the same per-frame
durations. `cli animate --quality N` on the same run must be no larger than
that plus 10% and have the same loop length. Frame counts may differ, since
either encoder may merge frames; compare decoded pixels at the same times
instead, and check for visible artifacts in a `cli sheet` of decoded frames
from both the queue and the pan.

## Acceptance results (2026-12-05)

Measured with `scratch/sl-probe/bench.mts` (not tracked): each run scaled as
`cli animate` scales it, the exact scaled frames encoded by `img2webp -lossy`
with the same per-frame durations, and `cli animate --quality N` on the same
run.

| Run | `img2webp -lossy` | `cli animate` lossy | Ratio | Loop length | Mean color error vs source (of 255) |
|---|---|---|---|---|---|
| queue, 144 × 1200×800, q75, 24 fps | 3.87 MB | 3.67 MB | 0.949 | 6,000 ms both | 3.27 / 3.53 |
| plates, 192 × 1600×467, q72, 12 fps | 5.69 MB | 5.44 MB | 0.957 | 16,000 ms both | 2.82 / 2.91 |

Both are under the 10% allowance. A `cli sheet` of the decoded plates frames
showed no visible artifacts.
