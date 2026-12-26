---
title: "dapple: brushed strokes silently ignore cap, join and miterLimit"
workstream: canvas-brushes
area: dapple
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — planning the fading trail (2026-11-23)
---

A stroke drawn with a brush accepts `cap`, `join` and `miterLimit` but does not apply them: brush strokes draw their own ends and corners. An author who sets them sees no change and no warning. Dashes on brushed strokes are already refused.

The plan `beebox/docs/implemented-plans/dapple-batching-trail-hit-overlay.md` refuses these keys only for a fading ink stroke and leaves other brushed strokes as they are (its NOT-in-scope list). Proposed change: refuse them on every brushed stroke, with an error naming the brush, the way dashes are refused.

**2026-12-26.** Still true in the pinned copy, which equals upstream `main` (`9043d74`). The style keys are now `strokeLinecap`, `strokeLinejoin` and `strokeMiterlimit`. Only a fading ink stroke refuses them (`checkFadingInk`, `src/scene/recorder/style.ts:143`), so the proposed change is to widen that check to any brushed stroke. `docs/draw-styles.md` and the `Style` comments in `src/core/paint.ts` describe line ends and corners as settings of a plain stroke.
