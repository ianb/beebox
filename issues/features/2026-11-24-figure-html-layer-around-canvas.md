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

## Anchored HTML popups (2026-11-27)

The boxholder, on the Powderhorn picture-book map's info cards: "it would be nice if when you click on something, it's HTML that shows the little popup. Then links or whatever work nicely, it can flow, etc. But it would need some positioning hints, because the size is unknown until the HTML renders it."

Shape discussed (not decided):
- The sketch declares a popup with an anchor point in logical canvas pixels, a preferred side, fallbacks (flip, shift), and a max width. It never needs the popup's size.
- The runtime places an invisible anchor element over the canvas and lays the popup out with CSS anchor positioning (`position-anchor`, `position-try-fallbacks`), or Floating UI where unsupported. Pan and zoom move the anchor only; the popup hides when its anchor leaves the view.
- Content is structured (title, lines, links, image) or a sanitized HTML subset, never raw markup, because box figures run in the page.
- Link and button clicks and "closed" come back to `update` as messages, so the model knows a card is open and replays stay complete. The measured size is not recorded unless a sketch asks for it (for example to pan so the card does not cover its target), in which case it arrives as a recorded message.
- Headless renders draw a stand-in box at an estimated size, as `v.control` does.

Related: `issues/closed/features/2026-11-27-canvas-loop-zoom-pan-and-outside-input.md` (a page handle for params and triggers).

## Direction from the boxholder (2026-11-27)

"I would be interested in things like the popups or buttons being part of canvas-loop. Then they really are dependent on the containers, TEA principal, etc." Leaning: canvas-loop owns an Elm-style HTML layer. `draw` returns HTML nodes beside canvas drawings from a small fixed vocabulary (text, links, buttons, toggles, chips, lists, images, small inputs, anchored panels and popups). Every meaningful state (a toggle's value, the open card, the selected chip) lives in the model, and DOM events arrive in `update` as recorded messages. Only transient browser state (focus, caret, hover, a popup's scroll position) stays in the DOM. The host page keeps everything outside the figure's mount element. The concern raised: this must not grow into a React- or Svelte-like framework, so the vocabulary needs a firm boundary.

## Markdown popups (2026-11-27)

The boxholder: "I'm okay having full Markdown rendering or stuff inside those popups. And they aren't _required_ to be completely pure, like we couldn't enforce it. Markdown is tricky, because we don't want them to build unspecified on the parent environment. But I do like the idea of Markdown as a format for popups and might need native support to be easy...?"

Leaning:
- canvas-loop ships its own Markdown renderer pinned to a written spec (CommonMark plus tables, strikethrough, task lists), so a popup renders the same in a box card, an exhibit, or the dev page. Sketches cannot import npm packages, so it must be native. Load it only when a sketch opens a popup (a small CommonMark parser is roughly 30–50 KB minified).
- Sanitized: raw HTML shows as text; links must be http(s) and open in a new tab; images only from declared images or https.
- `#msg:<name>` links arrive in `update` as messages, so cards can link to other things in the figure.
- Theming only through named CSS custom properties (`--cl-popup-*`), as the key-focus colours are; the popup sits in its own style scope.
- Headless: the same parser feeds canvas-loop's text drawing (bold, italic, underlined links, simple tables).
- Purity is a convention, not enforced: meaningful state belongs in the model, or it is lost in replays and comments.

## Box-specific wrapper (2026-11-27)

The boxholder: "inside boxes we should allow for an HTML wrapper, but it'll be box-specific". Split of ownership: canvas-loop's HTML layer (plan `beebox/docs/implemented-plans/canvas-loop-html-layer.md`, in the `worktree-agent-a5b11e19f33e198d4` branch) covers things tied to the figure (anchored popups, overlay buttons). Chrome around a figure (title, key, legend, controls) belongs to the host: the exhibit page's HTML, or in a box a box-specific HTML wrapper that drives the figure through the page handle (`setParam`/`trigger`, `beebox/docs/implemented-plans/canvas-loop-page-handle.md`). How a box declares, sandboxes, themes and lets the agent write such a wrapper is an open beebox design question, not part of the canvas-loop plan. The boxholder, later: it "will probably be a generic aspect of figure"; to be discussed separately.

Status (2026-11-28): canvas-loop's HTML layer is done: `v.popup` Markdown cards anchored to the drawing, `v.buttons`, the `html` message category, Esc closing the topmost card (`beebox/docs/implemented-plans/canvas-loop-html-layer.md`). Still open: the box-wide HTML wrapper around a figure.
