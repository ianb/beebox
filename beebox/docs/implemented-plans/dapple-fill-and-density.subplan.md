---
title: "dapple figures fill their space and render at the size shown"
status: implemented
workstream: canvas-brushes
issues: []
---
# dapple figures fill their space and render at the size shown

A dapple figure is drawn at its declared logical size and shown at that
size or smaller. This plan makes a figure fill the width it is given (capped
so it fits in the viewport) and renders it at the number of device pixels it
is actually shown at, recomputed when its size changes.

**Issues addressed:** none. Searched `issues/` for "resolution",
"devicePixelRatio", "responsive", "figure size": no open item.

## Design

No design section: the change is how large and how sharp a figure is drawn.
What a figure shows, when, and what it does are unchanged. The boxholder's
request: "the figures are rendered at a fixed size in cards, though I think
they should expand (at least by default) into the available area."

## Smallest fix and budget

Smallest fix: CSS `width: 100%` on the canvas. The figure fills the card, but
the browser stretches a backing store sized for the declared size, so it is
blurry (and blocky, with `image-rendering: pixelated`).

Chosen: fill by CSS, plus a render ratio taken from the shown width. Estimate:
~150 source lines, ~120 test lines, ~10 doc lines. No generated output.

## Stated preferences this plan trades against

- Boxholder: "expand (at least by default) into the available area." Filling
  is the default; a host that wants a smaller figure constrains its container.
- Boxholder memory "minimize invented concepts": no new sketch-facing option.
  The sketch API does not change.
- Determinism (dapple/AGENTS.md): headless renders keep a fixed ratio.
  The ratio is a browser display concern only; the scene a `draw` records does
  not depend on it.

## What already exists

- `src/browser/canvas-dom.ts:88` `setDensity`: backing store = logical size ×
  `min(2, devicePixelRatio)`; kept in a WeakMap read by `pixelRatioOf`
  (`:102`) and by pointer mapping `coords` (`:107`). Reuse; add a ratio input.
- `src/browser/canvas-dom.ts:82` `sizeCanvas`: also sets `style.width` to the
  logical width. Kept for explicit callers (the playground's 1×/2× zoom,
  `src/browser/app/playground.ts:138,207`).
- `src/browser/scene/surface.ts:39` `readonly ratio`, passed to
  `renderer.present(scene, { ratio, ... })` at `:216`. The renderer already
  takes the ratio per frame (`src/gpu/renderer.ts:264,289`), and picture tiles
  are keyed by it (`src/gpu/rasters.ts:7`: "a tile's pixels depend only on the
  version, the linear transform, the pixel ratio and the tile"). Old-ratio
  tiles age out under the existing 256 MB / 32 MB idle budgets
  (`rasters.ts:49-52`, eviction from `:123`). Reuse as is.
- `src/browser/scene/figure/visibility.ts:40` already has a `ResizeObserver`
  on the canvas, which calls `runtime.invalidate()` so over-canvas inputs
  re-place. Extend it.
- `src/browser/controls.ts:270` scales over-canvas inputs by
  `stage.clientWidth / size.width`. Correct as long as the stage is exactly
  as wide as the canvas.
- `src/browser/figure.css:10,12,45`: `.dapple-figure` is `inline-flex`,
  `.dapple-canvas` is `max-width: 100%; height: auto; image-rendering: pixelated`,
  `.dapple-stage` is `width: fit-content`.
- React `<SketchFigure>` (`src/react/SketchFigure/figure/view.tsx:206,321`)
  calls `setDensity` and sets an explicit CSS size from `displaySize`
  (`figure-internals.ts:38`, from the `scale`/`height` props, default 1×).
- beebox cards mount through `mountSketch` inside
  `.bbx-figure-mount w-full [&_canvas]:!max-w-full [&_canvas]:!h-auto`
  (`beebox/src/frontend/src/components/FigureView/FigureMount.tsx:192`).
  Compatible with the CSS below; no beebox change.

## Prior art (external)

- WebGPU canvas: setting `canvas.width` or `height` replaces the drawing
  buffer, so the canvas is blank until the next present, even when the value
  is unchanged (https://www.w3.org/TR/webgpu/#canvas-context-sizing). So the
  size changes only on the surface's GPU queue, immediately followed by a
  present, and only while awake; asleep or lost, waking applies it.
- CSS `aspect-ratio` on a replaced element overrides the intrinsic ratio from
  the width/height attributes, so the layout no longer depends on the backing
  store size (no resize feedback loop). Evaluated-only.

## Ontology

- **logical size**: the sketch's `canvas: {width, height}` (existing, `size`).
- **shown width**: the canvas's CSS width (`clientWidth`). New name, no type.
- **render ratio**: device pixels per logical pixel (existing name `ratio`).
  Today fixed at mount; after this, recomputed from the shown width.

## Tracks / scope

### Track 1: the ratio follows the shown width

- **What:** a pure `fitRatio({ size, shown, dpr })` in `canvas-dom.ts`:
  `min(2, dpr) × shown / size.width`, capped so the backing store is at most
  6 megapixels and at most 4096 px a side (a picture layer that reads its
  surroundings covers the canvas padded to 2048 px tiles, and must fit in
  8192), and at least 0.1 within those caps. With `shown`
  0 (not laid out), it returns `min(2, dpr)` (today's value).
  `setDensity(canvas, size, ratio?)` takes it.
  `SceneSurface.resize(ratio)` enqueues one op on the surface's GPU queue:
  set the backing store (`setDensity`), store the ratio, and present the kept
  record again (as `wake` does; no `draw` call). Asleep or lost: set the size
  and ratio only; `wake` presents.
  `watchVisibility` takes an optional `resized(shown)`; the first observation
  applies at once, later ones after 150 ms with no further change, and only
  when the ratio moved by more than 2%. `attachSketch` sets the initial
  ratio from `canvas.clientWidth` before frame 0, so a figure in the DOM
  draws its first frame at the right ratio.
- **Why:** a figure shown at 1920 CSS px on a 2× screen is drawn at 1920 device
  px and stretched 2×; one shown at 400 px is drawn at 1920 and shrunk.
- **Vocabulary lock-ins:** `fitRatio`, `SceneSurface.resize`.
- **Depends on:** renderer takes ratio per call (`renderer.ts:264`, read);
  tiles keyed by ratio (`rasters.ts:7`, read); `coords` reads the ratio from
  the WeakMap that `setDensity` writes (`canvas-dom.ts:107-110`, read).
- **First chunk:** `fitRatio` + test; `setDensity` ratio argument;
  `SceneSurface.resize` + fake-GPU test.

### Track 2: figures fill their width

- **What:** `figure.css`: `.dapple-figure` becomes a block-level column at
  `width: 100%`; `.dapple-stage` gets `width: min(100%, calc(var(--dapple-aspect) *
  90svh))` with `margin-inline: auto`; `.dapple-canvas` is `width: 100%`,
  `height: auto`; `pixelated` is dropped. `buildShell` (`mount.ts:212`) sets
  `--dapple-aspect` on the container and `aspect-ratio` on the canvas, and no
  longer fixes `style.width`. React: with neither `scale` nor `height`, the
  canvas gets the same fill style inline; with either, today's explicit size.
- **Why:** the request; and the stage must stay exactly the canvas's width for
  over-canvas inputs (`controls.ts:270`).
- **First chunk:** the CSS and `buildShell` change, with the mount test's
  expectations updated.

## Could this be simpler?

The simplest version is CSS fill alone (blurry when enlarged). The ratio
tracking is what makes enlarging worth doing, per the request's "resolution
dependence". A simpler ratio rule (recompute on every resize event, no
debounce) re-rasterizes every picture on each event of a window drag; for the
jungle that is up to ~150 ms of picture work per event. The debounce is the
one extra mechanism.

## Subplans

none

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Resize while a frame is encoding: frame drawn at old ratio into new-size texture | planned (surface queue test) | resize runs on the surface queue, after the frame | clear (one frame) |
| Huge shown size exceeds GPU texture limit | planned (`fitRatio` cap) | cap at 8192 px a side and 4 MP | n/a |
| Canvas not laid out at attach (`clientWidth` 0) | planned | falls back to `min(2, dpr)`, then the observer corrects | clear |
| Resize while asleep | planned | size set, `wake` presents | clear |
| Layout loop: new backing size changes CSS height, which fires the observer again | planned (CSS `aspect-ratio` set) | 2% threshold | clear |

## Agent-flow / user-flow edge cases

Walk: a card figure in a chat pane. `FigureMount` mounts → `mountSketch`
builds the shell and appends it → `attachSketch` reads `clientWidth` 600 on a
2× screen → ratio 600/960×2 = 1.25, backing 1200×675 → frame 0. The user
widens the pane to 900 → observer → 150 ms later `surface.resize(1.875)` →
backing 1800×1013, kept frame presented, then the next `draw` renders pictures
at 1.875.

Agent-facing edge cases (wrong tag, stale ref, concurrent agents, hand edits,
fabricated values, validation UX, migration, stored state): not applicable,
no agent-facing surface.

## NOT in scope

- Sketches that adapt their layout to the shown size (variable aspect, a
  resize message): considered, deferred until a sketch needs it.
- Keeping hairlines or text a fixed screen size: deferred, same reason.
- The playground's zoom: keeps its explicit size; it gets the sharper ratio
  through the observer like any figure.

## Review decisions

Cross-model review (codex gpt-6.2-sol), adjudicated:

- Adopted: the surface keeps the wanted ratio apart from the applied one, so
  of queued resizes the last wins; the size changes only when a present
  follows at once (wake applies a pending one); the 0.1 floor yields to the
  caps; 4096 px a side; pointer mapping and playground zoom use the declared
  size (`logicalSizeOf`), not the rounded backing store.
- Raised: the pixel budget from 4 to 6 MP (a 1500 px figure at 2× is 5.1 MP).
- Kept: the 90%-of-viewport height cap. The boxholder approved it with the
  proposal.
- Not changed: every ResizeObserver notification already called
  `runtime.invalidate()` (a `draw`) before this plan, to re-place over-canvas
  inputs. Unchanged; a `draw` records cached pictures and is cheap.
- Deferred: a density-only change (a window dragged to another screen) does
  not fire the content-box observer; the figure keeps its old ratio until its
  size next changes.

Round 2 (codex gpt-6.2-sol, on the diff), adjudicated:

- Adopted: a canvas whose CSS width came from its width attribute grew with
  each resize; `attachSketch` now pins the width it measured when the new
  backing store changed it. A hidden canvas's zero width no longer queues a
  size for waking. React's explicit `scale`/`height` keeps the shape in a
  narrower host (the height follows the width). A screen below 1 device px
  per CSS px draws at its own density. The backing store is at least 1 px a
  side.
- Not changed: frame 0 is measured before the device lease resolves; a
  layout change during startup is corrected by the observer's first report,
  which applies at once. The 6 MP cap is checked before rounding (overshoot
  of a few thousand pixels).

## Open design questions

none

## Knowledge audits

None: no agent-facing concept. The dapple README's figure section gets
one sentence on the fill default.

## What will hold this after it ships

Unit tests: `fitRatio` (pure), `SceneSurface.resize` with the fake GPU
(`test/fake-dom.ts`), the observer's debounce with fake timers, and the mount
test's canvas style. A live check on the jungle page at two window widths.

## Implementation order

1. Track 1 chunk (ratio + surface).
2. Observer wiring + attach-time ratio.
3. Track 2 (CSS, shell, React).
4. Live check, README sentence.

## Rollout shape

Done when: the new unit tests and the existing dapple browser tests pass,
`pnpm typecheck`/lint are clean, and the jungle page is sharp at a wide window
and costs no more frame time when narrow.
