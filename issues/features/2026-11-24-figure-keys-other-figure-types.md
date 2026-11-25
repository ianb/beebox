---
title: "box: key engagement for figure types other than canvas-loop (p5, three, d3), with a card-frontmatter override"
workstream: unattached
area: frontend
filed-by: agent
discovered-by: boxholder
discovered-in: worktree-canvas-brushes — figure key engagement planning (2026-11-24)
---

Deferred from `beebox/docs/implemented-plans/canvas-loop-figure-keys.md`, which gives canvas-loop figures declared keys and three visible key states (no keys / wants keys / engaged). The boxholder: "Let's mostly defer supporting other figure types for now, but keep track of the pending work for that in an issue. In many cases they might put the data in the card frontmatter, like a way of forcing the figure to be treated as wanting or not wanting keyboard focus."

Pending work:
- **Frontmatter override.** A figure card field forcing the figure to be treated as wanting keys (with a hint) or wanting none, for runtimes that cannot declare keys themselves (p5, three, d3). It might also override a canvas-loop declaration.
- **Undeclared figures.** A figure that cannot declare keys may still use them through DOM focus. The container could detect focus moving inside it (`focusin` on the figure mount) and show the engaged style without knowing which keys.
- **A box-level container** that owns the key state for every figure type, taking over canvas-loop's controller and CSS variables. Likely shared with `issues/features/2026-11-24-box-fullscreen-container.md`.

Box figures run in the page, not in iframes: `beebox/src/frontend/src/components/FigureView/FigureMount.tsx` hands each runtime's library a mount element, and the figure's own code may build DOM around its drawing.
