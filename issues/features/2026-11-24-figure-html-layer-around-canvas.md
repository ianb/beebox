---
title: "figures: an HTML layer around or over the drawing (controls, text, chrome), owned by canvas-loop or by the box figure"
workstream: unattached
area: canvas-loop
filed-by: agent
discovered-by: boxholder
discovered-in: worktree-canvas-brushes — figure key engagement discussion (2026-11-24)
---

Needs a design pass with the boxholder before any plan.

The boxholder: "make an issue about figures deserving hybrid HTML/embed-canvas layers or something. Or at least... maybe that's specific to canvas-loop, and should become part of canvas-loop, I'm not sure (the concept of an HTML wrapper around the canvas-loop code)".

Today:
- A box figure's module runs in the page, not in an iframe (`beebox/src/frontend/src/components/FigureView/FigureMount.tsx`, the `FigureSketch` factory). It gets a mount element and may build any DOM around its drawing, by hand and outside any contract: the box cannot see what that DOM does (it cannot tell, for example, whether the figure wants keys; see `issues/closed/features/2026-11-24-figure-key-engagement.md`).
- canvas-loop has one HTML layer: `v.control(name, box)` places a param's native input over the canvas for a frame, with a drawn stand-in in headless renders (`canvas-loop/docs/input-params.md`, "Inputs over the canvas"). Everything else is drawn into the canvas.
- This session's sketches drew HTML-shaped things into the canvas: the fence-weaving palette and buttons, the cavern game's score and restart card, all the text of the Registry plate. That text cannot be selected, found, translated or read by a screen reader, and the buttons are not real buttons.

Questions:
- **Where the wrapper lives.** In canvas-loop, as a TEA-driven HTML layer (draw returns HTML elements placed like `v.control`, with headless stand-ins so the events-file and render loop keep working), or in the box figure, as a container that any runtime fills? canvas-loop owning it keeps the determinism and the headless checks; the box owning it covers p5, three and d3 too.
- **What goes in it.** Real text (selectable, accessible), buttons and palettes that are not params, overlays (a game's score, a restart card), the key-engagement chip, and page chrome such as a title or caption.
- **Layering.** HTML under and over the canvas, positioned in the sketch's logical pixels, and how it scales with the figure.
- **Relation to other issues:** the box fullscreen container (`issues/features/2026-11-24-box-fullscreen-container.md`), the param panel restyle (`issues/features/2026-11-24-canvas-loop-param-panel-controls.md`), and the tab order of `v.control` inputs (`issues/docs-and-chores/2026-11-22-canvas-loop-control-tab-order.md`).
