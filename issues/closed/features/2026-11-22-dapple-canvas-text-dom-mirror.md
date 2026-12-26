---
title: "dapple: canvas-drawn text has no DOM equivalent for screen readers or selection"
workstream: bug-burn-down
area: dapple
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — dapple head-to-head, worksheet (2026-11-22)
resolution: superseded
---

**Closed (superseded, 2026-12-26):** Moved to the dapple repository: https://github.com/ianb/dapple/issues/15

dapple draws its own text so that headless renders match the browser. The cost: text drawn with `v.text` is invisible to screen readers and cannot be selected or found. In the head-to-head, the code judge flagged the all-canvas worksheet: "the sketch paints the problem and feedback without exposing equivalent readable text or live feedback". The D3, p5.js and PixiJS builds used HTML for that text.

Possible change: in the browser, mirror the frame's text drawings into a visually hidden DOM layer beside the canvas, in drawing order, with an `aria-live` region for text a sketch marks as feedback. Headless renders are unchanged. Needs a decision on what to mirror (all text, or only text the sketch marks) and how to keep it from re-announcing every frame.

Related guidance (boxholder, 2026-11-22: "the rule is fine, though it's more contextual"): where the host page has its own prose (a box card's markdown, an HTML page around `mountFigure`), prose and feedback belong there and canvas text is for labels; the mirror covers what remains on the canvas.

## Research (2026-11-22): the PixiJS accessibility plugin

Not a current focus (boxholder, 2026-11-22). From the PixiJS survey, `research/pixijs-features/README.md` (interaction rows 29-35, ranked candidate 1):

- PixiJS keeps an invisible DOM overlay with one element per accessible object. Properties: `accessible`, `accessibleTitle`, `accessibleHint` (the aria-label), `accessibleText`, `accessibleType` (button or div), `accessiblePointerEvents`, `accessibleChildren`, `tabIndex`.
- The overlay turns on at the first Tab (`activateOnTab`), so mouse users pay nothing. Tab moves focus across objects. Enter or Space on a focused object sends a click.
- The overlay needs the main-thread DOM; PixiJS skips it in a Web Worker.

Candidate for dapple (survey estimate: cost M-L): a named drawing takes an optional label and role. A browser figure keeps a hidden, focusable DOM layer over named drawings. Enter or Space sends the same press a pointer would. Headless has no DOM: it skips the overlay and lists the names in the transcript. A figure-level `describe(model)` export, like `activity`, could give the overall description. Tab order relates to [dapple-control-tab-order](../docs-and-chores/2026-11-22-dapple-control-tab-order.md).

PixiJS pages: [accessibility guide](https://pixijs.com/8.x/guides/components/accessibility), [accessibility API reference](https://pixijs.download/v8.23.0/docs/accessibility.html.md).
