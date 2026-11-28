---
title: "bin/browse mouse wheel fires at (0,0), so a wheel over a canvas or a pane cannot be tested"
workstream: unattached
area: browse
labels: [harness]
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — loose-ends pass, verifying canvas-loop wheel input in the playground (2026-11-28)
---

`bin/browse mouse move X Y` followed by `bin/browse mouse wheel DY` does not send the wheel at (X, Y). Upstream agent-browser (0.41.0) sends it at (0,0). The earlier issue [browse-scroll-selector-accepts-a-hidden-match](../closed/bugs/2026-10-22-browse-scroll-selector-accepts-a-hidden-match.md) closed this part by documenting it in the browse skill. That workaround (`scroll --selector`) scrolls a pane by script and fires no wheel event, so it cannot test code that listens for `wheel`: canvas-loop's zoom and pan, and wheel-based reader-scroll detection.

Reproduced 2026-11-28: the canvas-loop playground, "Pan and zoom" example. `mouse move 300 300` over the canvas, then `mouse wheel -100`. The recorded events show the `mousemove` at canvas (183,134), then `mouseleave`, and no `wheel` event.

## Why it is not a one-line fix

Each `bin/browse` call is its own process, and upstream's `mouse wheel` takes no position. A wrapper fix needs two parts:

- keep the last `mouse move` point per session (a small file beside the session's socket, `AGENT_BROWSER_SOCKET_DIR`), cleared on `close`;
- send the wheel itself over the Chrome DevTools Protocol at that point: `bin/browse get cdp-url` gives the WebSocket, and `Input.dispatchMouseEvent` with `type: "mouseWheel"`, `x`, `y`, `deltaX`, `deltaY` sends a trusted wheel. canvas-loop's `cli perf` already drives wheels this way (`canvas-loop/src/headless/perf/drive.ts`).

Alternative: check whether a newer agent-browser takes a position for `mouse wheel`, past the workspace's 7-day release age.

When fixed, remove the limitation sentence from `.claude/skills/browse/SKILL.md` ("Scrolling a pane").
