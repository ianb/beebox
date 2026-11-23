---
title: "canvas-loop: brushed strokes silently ignore cap, join and miterLimit"
workstream: canvas-brushes
area: canvas-loop
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — planning the fading trail (2026-11-23)
---

A stroke drawn with a brush accepts `cap`, `join` and `miterLimit` but does not apply them: brush strokes draw their own ends and corners. An author who sets them sees no change and no warning. Dashes on brushed strokes are already refused.

The plan `beebox/docs/implemented-plans/canvas-loop-batching-trail-hit-overlay.md` refuses these keys only for a fading ink stroke and leaves other brushed strokes as they are (its NOT-in-scope list). Proposed change: refuse them on every brushed stroke, with an error naming the brush, the way dashes are refused.
