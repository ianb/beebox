---
title: "canvas-loop: warn when draw rebuilds the same drawing"
status: implemented
workstream: canvas-brushes
issues:
  - ../../../issues/features/2026-11-22-canvas-loop-idle-and-static-redraw.md
---
# canvas-loop: warn when draw rebuilds the same drawing

Sketches that keep time in the model make the browser call `draw` every frame
while nothing moves, and sketches that rebuild static art every frame skip
`v.picture`. Both held 60 frames/s in the head-to-head, so the cost warnings
stayed quiet. This plan adds two development and headless warnings that name
the waste and the fix.

**Issues addressed:** `issues/features/2026-11-22-canvas-loop-idle-and-static-redraw.md`
(its first two proposals; the boxholder: "okay, let's do the first two").
Searched `issues/` for "picture", "idle", "redraw", "same drawing": no other
open item covers this.

## Design

No design section: the change is a developer-facing log line in headless runs
and in development pages; nothing a box user meets changes.

## Smallest fix and budget

Smallest fix: one module, `canvas-loop/src/scene/same-drawing.ts`, with a
`SameDrawingWatch` that compares each frame's recorded scene with earlier ones,
called from the headless runner after `draw` and from the browser surface's
`draw` when cost warnings are on. Docs: a line each in TEA.md's Performance
section and BRUSHES.md's cost-warning section.

Estimate: source and tests about 250 lines; authored docs about 15 lines;
generated output none. Uses touched: `TeaRunner.#runFrame` (one caller),
`SceneSurface.draw` in the browser (one caller, `Engine.#draw`). No type or
signature changes outside the new module.

## Stated preferences this plan trades against

- Boxholder, 2026-11-22: "okay, let's do the first two" — the two warnings,
  not the TEA.md idle pattern (already written) and not render bundles.
- Brief: per-frame cost must be smaller than what the warning saves; it may be
  development and headless only.
- `canvas-loop/AGENTS.md`: `examples:check` "fails on a warning", so the
  warning must stay quiet on the examples' scripted runs.
- Memory "bias toward strict" against "stop over-engineering rare failures":
  one fixed threshold, said once per run, no configuration.

## What already exists

- `sameData` (`src/scene/recorder/pictures.ts:46`, "Deep equality of plain
  data (and of scene nodes, whose picture versions compare by identity)"):
  reused for exact comparison, re-exported through `recorder/view.ts` so
  `pictures.ts` stays inside the recorder unit (`pnpm layout-check`). Its version rule (`:52`, `if (isVersion(a) ||
  isVersion(b)) return false;` after `a === b`) means a kept picture compares
  equal and a new version does not.
- Structural keys (`src/scene/hash.ts`): memoized by object identity and
  computed lazily for caches; a fresh scene each frame would be hashed in full,
  so it saves nothing over a direct comparison with an early exit. Not reused.
- The browser draw-skip: `Engine.#fold` sets `#dirty` only when `next !==
  this.#model` (`src/browser/runtime/engine.ts:374`); input also sets it
  (`:312`); `#step` draws only `if (this.#dirty)` (`:273`). So a model that
  changes each frame draws each frame.
- Headless runs draw every frame (`src/headless/tea-runtime/runner.ts`,
  `#runFrame`), so the watch must itself skip frames whose model and params
  are the same objects as the last frame's, as the browser would.
- Cost-warning plumbing: `FrameRecorder.recordCostWarnings`
  (`src/headless/recorder/frame-recorder.ts:131`) writes quiet framed `warn:`
  lines and returns them in `RunResult.warnings`; `examples:check` fails on a
  framed `warn:` line (`src/headless/examples-check.ts:41`). Browser:
  `SceneSurface` builds a `CostWatch` only when `costWarnings` is true
  (`src/browser/scene/surface.ts:123`), set by the live page
  (`src/browser/live-page.ts:60`), the playground
  (`src/browser/app/playground.ts:149`) and Bee Box in development
  (`beebox/src/frontend/src/components/FigureView/FigureMount.tsx:83`).

## Prior art (external)

No decision depends on an external premise. React's development-only
"why did you render" style tools are the same idea (warn on renders whose
output did not change); evaluated only.

## Ontology

- **Same-drawing watch** (`SameDrawingWatch`, new): compares each drawn
  frame's scene children with earlier ones. Not a cost budget; it reads no
  renderer counters.
- **Idle repeat** (warning 1): a frame whose model or params changed but whose
  drawing is within `STILL_EPSILON` (1e-9) of the drawing that began the run,
  number by number. A run of `SAME_DRAWING_FRAMES` (60) warns.
- **Static part** (warning 2): a subtree exactly equal to the one at the same
  path (child indexes) in the drawing that began the run, at every redraw of
  the run, while the whole drawing changed. Size is nodes plus text glyphs
  plus outline points; a picture placement weighs nothing (its body is kept).
  A total of `STATIC_WEIGHT` (400) or more for 60 redraws in a row warns.

## Tracks / scope

### Track 1: the watch and its two warnings

- **What:** `SameDrawingWatch.drew({ frame, scene, model, params }): string[]`.
- **Why:** an author learns about idle redraws and missing pictures only from
  a judge or a profile today.
- **Direction:**
  - Skip a frame whose model and params are the same objects as the last
    drawn frame's (a browser would not draw it; input-only redraws stay
    neutral).
  - Idle repeat: compare with the anchor (the last frame before the run) by
    `nearData`, `sameData` with numbers equal within 1e-9. The tolerance
    catches an ease that never arrives (`x += (target - x) * k`), which
    changes numbers far below a pixel for thousands of frames; comparing with
    the anchor, not the last frame, keeps a slow drift from counting.
  - Static parts: only on frames that are not idle repeats. Walk both child
    lists by index; a subtree equal by `sameData` counts with its weight;
    otherwise recurse into `children` (or a mask's `mask` and `body`) when the
    kinds match.
  - Each warning is said once per watch.
- **Vocabulary lock-ins:** the warning texts; `SAME_DRAWING_FRAMES`,
  `STATIC_WEIGHT`, `STILL_EPSILON`. Idle compares the scene's children and
  its control placements; shader `inputs` compare exactly.
- **Depends on:** `sameData` treats a kept picture version as equal and a new
  one as unequal (`pictures.ts:50–52`, read). Text nodes hold their laid-out
  glyphs (`src/scene/nodes.ts`, `TextLine.glyphs`), so glyph count is in the
  scene. Measured with `--timing` (200 frames): the watch costs 0.34 ms p50
  a frame on the worksheet (`draw` 14 ms), 0.05–0.08 ms on the creature,
  motion and lamps examples, and 0.46 ms on night-room (`draw` 1.1 ms).
- **First chunk:** the module with unit tests over `SceneRecorder` scenes.

### Track 2: wire it in

- Headless: the scene surface owns the watch (`FrameSurface.sameDrawing`);
  after `draw` in `#runFrame`, outside the draw timing, the runner passes its
  warnings to `recordCostWarnings`.
  Every headless run judges every frame (sparse captures do not matter: the
  scene is recorded every frame).
- Browser: in `SceneSurface.draw`, when `costWarnings` is on, log each warning
  as the cost warnings are logged (`warning: …`, level `warn`).

### Track 3: docs

One sentence in TEA.md Performance and one in BRUSHES.md "Cost warnings"
naming the two warnings.

## Could this be simpler?

Simplest: warning 1 only, exact comparison with the last frame. It fails on
the worksheet itself: its seesaw angle eases by `* 0.22` toward 0 and moves by
less than 1e-9 rad after about 100 frames yet never equals its target in 300 frames (measured: with
exact comparison, no warning in 300 frames). The tolerance and anchor are what
make warning 1 fire on the case the issue names. Warning 2 is the second
authorized item; without it a sketch that animates something small while
rebuilding paragraphs never hears about pictures.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| False positive on motion below 1e-9 in local units under a huge scale | unit test: 9e-5 motion under scale 10,000 stays quiet | 1e-9 tolerance | accepted below 1e-9 |
| Two large parts that take turns changing read as static | unit test | parts must persist at every redraw of the run | — |
| Many placements of a kept picture read as static art | unit test | placements weigh nothing | — |
| Static art shifted in index each frame by an animated sibling inserted before it | — | accepted: positional matching | silent (no warning) |
| False positive on an example in `examples:check` | `examples:check` | thresholds measured | clear (check fails) |
| A long animation that shows static text beside it warns for pictures, rightly | — | intended | clear |
| A countdown that changes its drawing once a second never warns (59-frame runs) | — | accepted: under the threshold | silent, accepted |
| Comparison cost on large scenes in development pages | measured on worksheet | stops comparing after both warnings are said | — |

## Agent-flow / user-flow edge cases

Walk, headless: `cli run sketch.ts` → `TeaRunner.#runFrame` folds tick
(`runner.ts`, `#fold`) → `draw` records the scene → the watch compares →
`recordCostWarnings` writes `**[frame N]** warn: …` into `transcript.md` →
the agent reads it. Way out: said once; the run ends.

Walk, browser development: live page `cli page` → `Engine.#step` draws when
dirty → `SceneSurface.draw` → watch → `#log` → the page's log panel and the
console. Way out: said once per surface; a new mount makes a new watch.

- Validation error UX — ADDRESSED: each text names frames, what was the same,
  the browser consequence, and the fix, with the TEA.md section.
- Stored state that never clears — the watch keeps the last frame's children
  and the anchor's; both are replaced each frame and freed with the surface.
- Other edge cases (wrong tag, stale ref, concurrent agents, hand edits,
  migration) — not applicable: no stored data.

## NOT in scope

- WebGPU render bundles (the issue's renderer-side candidate): not trivially
  available; the renderer has no bundle path. The issue stays open for it.
- A TEA.md idle pattern section: TEA.md "Performance" already says it.
- Fixing examples that go idle past their scripted runs: separate issue.

## Plan review (codex gpt-6.2-sol, round 1) and adjudication

1. Tolerance 1e-4 calls visible motion idle under a large scale: accepted;
   tolerance is now 1e-9 (an ease reaches it about 100 frames after it is
   visibly done), with the scaled-motion test. Exact equality was rejected:
   the worksheet's ease never reaches its target, so warning 1 would never
   fire on the issue's case.
2. Static parts need not persist (alternating groups): accepted; parts are
   compared with the run's first drawing and kept only while unchanged at
   every redraw.
3. A fully static drawing never gets picture advice: partly accepted; the
   idle text now also says to keep the drawing in a picture when the model
   must keep changing.
4. No work ceiling: rejected for now; measured overhead above is under 0.5 ms
   p50 in development and headless runs only.
5. Kept picture placements counted as rebuilt art: accepted; they weigh 0.
   Long paths and polygons now weigh their points.
6. Wording "in a row" over frames with gaps: accepted; the text counts
   redraws, not frames.
7. Positive case for warning 2: the worksheet fires it (its paragraphs during
   the ease); the physics build stays quiet (its settled blocks weigh under
   400). Index shifts by an inserted sibling are accepted as a false negative.

## Diff review (codex gpt-6.2-sol, round 1) and adjudication

1. Shader inputs within 1e-9 read as idle, though a shader can scale them:
   accepted; `inputs` compare exactly.
2. Static walk compared nested subtrees once per level: accepted; one
   bottom-up pass compares each node's own fields once.
3. A sibling that changes now and then hid a fixed part inside the same
   group: accepted; a part inside a part kept so far stays kept, and a part
   that matches again keeps only the parts kept inside it.
4. A browser restart carried the run into frame 0: accepted; a frame number
   that goes back starts a new run, warnings included.
5. A control moving over still art read as idle: accepted; control
   placements are part of the idle comparison.
6. Params-only redraws were reported as model changes: accepted; the text
   counts redraws "for a new model or params", and TEA.md says redraws.

## Diff review (codex gpt-6.2-sol, round 2) and adjudication

Round-1 fixes 1–3 and 5 held; 4 and 6 held in part.
1. Headless control stand-ins showing a changing value read as idle:
   accepted; headless runs compare the stand-ins they draw.
2. `persisted` was quadratic when many groups matched again: accepted;
   both directions walk ancestors only.
3. Weights and map entries were redone at each nesting level: accepted;
   weights sum bottom up and a matching node replaces its children's
   entries in one list.
4. A restart while paused at frame 0 keeps the run: accepted as a risk. It
   needs a pause at frame 0, 59 param edits and a restart; the cost is one
   early or missing development warning.
5. In the playground, a moving control box hides an idle warning (its input
   sits in the panel): accepted as a risk; a missed warning, not a wrong one.
6. Params-only redraws still got `tick` advice: accepted; the advice now
   appears only when the model changed, and TEA.md says models or params.

## Open design questions

None.

## Knowledge audits

No new concept: the warnings point at existing guidance (TEA.md Performance,
Pictures).

## What will hold this after it ships

Unit tests (`canvas-loop/test/scene/same-drawing.test.ts`) over scenes from
`SceneRecorder`: idle repeat fires at 60 and not at 59; an ease below epsilon
fires; a slow drift does not; same model is neutral; static parts fire with
text named and stay quiet after the art moves into a picture. `examples:check`
holds the no-false-positive side on the gallery.

## Implementation order

1. Module and tests.
2. Headless and browser wiring.
3. Docs.

## Rollout shape

Tests first; done when the tests, `examples:check`, and the scratch worksheet
runs (fires on the original, quiet on the fixed copy) pass.
