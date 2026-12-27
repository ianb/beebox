---
title: "bin/browse mouse wheel fires at (0,0), so a wheel over a canvas or a pane cannot be tested"
workstream: bug-burn-down
area: browse
labels: [harness]
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — loose-ends pass, verifying dapple wheel input in the playground (2026-11-28)
resolution: implemented
---

**Closed (implemented, 2026-12-26):** Fixed upstream in agent-browser 0.41.2, now pinned for bin/browse.

`bin/browse mouse move X Y` followed by `bin/browse mouse wheel DY` does not send the wheel at (X, Y). Upstream agent-browser (0.41.0) sends it at (0,0). The earlier issue [browse-scroll-selector-accepts-a-hidden-match](2026-10-22-browse-scroll-selector-accepts-a-hidden-match.md) closed this part by documenting it in the browse skill. That workaround (`scroll --selector`) scrolls a pane by script and fires no wheel event, so it cannot test code that listens for `wheel`: dapple's zoom and pan, and wheel-based reader-scroll detection.

Reproduced 2026-11-28: the dapple playground, "Pan and zoom" example. `mouse move 300 300` over the canvas, then `mouse wheel -100`. The recorded events show the `mousemove` at canvas (183,134), then `mouseleave`, and no `wheel` event.

## Why it is not a one-line fix

Each `bin/browse` call is its own process, and upstream's `mouse wheel` takes no position. A wrapper fix needs two parts:

- keep the last `mouse move` point per session (a small file beside the session's socket, `AGENT_BROWSER_SOCKET_DIR`), cleared on `close`;
- send the wheel itself over the Chrome DevTools Protocol at that point: `bin/browse get cdp-url` gives the WebSocket, and `Input.dispatchMouseEvent` with `type: "mouseWheel"`, `x`, `y`, `deltaX`, `deltaY` sends a trusted wheel. dapple's `cli perf` already drives wheels this way (`dapple/src/headless/perf/drive.ts`).

Alternative: check whether a newer agent-browser takes a position for `mouse wheel`, past the workspace's 7-day release age.

When fixed, remove the limitation sentence from `.claude/skills/browse/SKILL.md` ("Scrolling a pane").

## Note 2026-12-26

No wrapper is needed: upstream fixed this. The agent-browser 0.41.2 command
reference (2026-11-03, past the 7-day age rule) says `mouse wheel` scrolls "at
the current tracked pointer", and that the pointer must be moved first. The
0.41.0 that `bin/browse` uses does not do this.

What remains: raise agent-browser from 0.41.0 to 0.41.2 or later for `browse/`
(`pnpm-workspace.yaml` names the version twice), repeat the playground check
above, and remove the sentence from the browse skill. The upgrade restarts
every session's browser, so do it when no agent is in the middle of browser work.

## Note 2026-12-26, second pass

Fixed by agent-browser 0.41.2, now pinned for `bin/browse`. With a canvas and
`mouse move 300 300`, 0.41.0 sent the wheel at (0,0) and 0.41.2 sent it at
(300,300). `open`, `snapshot`, `screenshot` and `eval` through `bin/browse` work
on it. The limitation is gone from the browse skill.

A newer release needs launcher work first: 0.45.1 keeps its binaries in separate
packages, where `agent-browser-typed` does not look.
