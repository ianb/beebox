---
title: "canvas-loop: mountSketch gives the host no way to set params, so HTML inputs reach into the runtime"
workstream: canvas-brushes
area: canvas-loop
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — canvas-loop head-to-head, HTML worksheet template (2026-11-22)
resolution: implemented
---

**Closed (implemented, 2026-11-22):** mountSketch returns its teardown with setParam/trigger/dispose; host calls unlock sound and are checked like panel edits; onParamsChange reports host and restart changes

`mountSketch` (`canvas-loop/src/browser/mount.ts:274`) returns only a dispose function. Its options have `initialParams` and `onParamsChange` but no way for the host page to change a param later. `canvas-loop/README.md` "Uncontrolled vs controlled" describes host-owned params, but that is the React `<SketchFigure>`'s `params` prop.

The head-to-head template for a canvas-loop figure inside an HTML worksheet (HTML prose and inputs, canvas-loop diagram) had to take the `SceneFigure` handle from the `inspect` option (documented as "test pages, dev tools") and call `figure.runtime.setParam`. That path also skips the sound unlock the panel's own controls do first (`mount.ts:285–287`: `enableSound()` then `setParam`), so a sound on the first HTML-input change may not play.

Proposed change: `mountSketch` returns a handle with `setParam(name, value)`, `trigger(name)` and `dispose()`, each param call treated as a user gesture (unlocks sound) and validated like a panel edit. Document it in `TEA.md` "Dual-export entries" with a short HTML-input example.

**Earlier discussion.** `beebox/docs/implemented-plans/canvas-loop-figure.md` "NOT in scope" and "Open design questions" covered the outward direction: `onParamsChange` lets a host observe and persist param values, and whether a box figure's params persist per card stays a boxholder call. The inward direction (the host pushing a value in) was not planned for `mountSketch`. The boxholder (2026-11-22): "the two way push on parameters maybe has come up before". A plan should treat both directions together.
