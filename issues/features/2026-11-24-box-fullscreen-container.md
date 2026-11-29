---
title: "box: a container that can go fullscreen, with responsive children (cards, views, figures)"
workstream: unattached
area: frontend
filed-by: agent
discovered-by: boxholder
discovered-in: worktree-canvas-brushes — fullscreen discussion after the Turns sketch (2026-11-24)
---

Needs a design pass with the boxholder before any plan.

The boxholder, on fullscreen for canvas-loop figures: "It almost seems like it should be a box feature, like a container that allows full-screenedness, and just relies on the children to be responsive."

So fullscreen belongs to where something is shown, not to the thing shown. The box would offer one container that can take any card, view or figure fullscreen through the Fullscreen API, with Escape to leave. Its children fill it because they are responsive. Open design questions:
- where the control appears;
- what can go fullscreen: a card, a view, or one figure in a card;
- what happens on iPhone Safari and in the iOS app's web view, which lack element fullscreen (a viewport-filling overlay may stand in);
- whether chrome such as card headers and panels stays visible.

**canvas-loop's part.** A figure must fit its container in both width and height, letterboxed at its aspect ratio. Today it sizes to the container's width and takes its height from the aspect ratio, so in a short, wide box it overflows. The fit is useful in any fixed-size container, fullscreen or not.

**Prior work.** The superseded plan `beebox/docs/unimplemented-plans/canvas-loop-fullscreen.md` designed fullscreen inside canvas-loop: a figure button, letterboxing, and a `?full` page mode for live pages and exhibits. Its cross-model review found the traps a container will meet too:
- the fullscreen element must be the box, not the canvas, or the browser stretches the canvas and click positions drift;
- resizing must not recreate the canvas under a running sketch;
- fixed bars outside `<body>` can cover the content.

The plan's letterbox and `?full` sections can be reused.

## Re-encounter (2026-11-28)

Seen again while moving a large map figure (1440×900 canvas) from a standalone page into a real box (worktree-canvas-brushes). The standalone page had its own full-screen button around the figure and its controls. In the box, the figure is a chat-column embed at about 560 px wide, and nothing offers full screen. As a workaround, the figure's factory now calls `mount.requestFullscreen()` when `mountSketch`'s `onEvent` reports a press on its own "Full screen" `v.buttons` item. canvas-loop reports that press on the next animation frame, not inside the click, so Safari may refuse the request; this was checked headless only, not in a browser. The workaround also lives in every figure that wants it, and the fixed-size canvas is not letterboxed in the full-screen mount. A box container would remove all three problems.
