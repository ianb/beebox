---
title: "bin/browse screenshot hangs on every app page while snapshot, click, and eval work"
workstream: bug-burn-down
area: beebox
labels: [browse, dev-tooling]
filed-by: agent
discovered-by: agent
discovered-in: worktree-collection-views — visual check of the rewritten todo list
priority: normal
resolution: implemented
---

**Closed (implemented, 2026-12-26):** Chrome draws nothing while the Mac's display is asleep. bin/browse screenshot now turns the display on and holds it during the capture (bin/lib/display-wake.ts). Not tested with the display actually asleep; reopen if an unattended screenshot still stalls.

On 2026-09-20, `bin/browse screenshot` did not return on any page of the
worktree app. Two sessions saw it: an implementation agent (two 120 s
timeouts) and the driving session (exit 124 at 45 s to 100 s, four attempts).
It hung with `--slug`, with an explicit path, on the new todo list, and on an
unrelated `person` card, so the page content is not the cause. No file was
written.

In the same browser session `open`, `snapshot -i`, `click`, and `eval` all
worked and returned promptly.

This differs from the closed
[screenshot and snapshot hang](2026-08-15-browse-screenshot-hangs.md).
There, `snapshot` hung too, and the cause was the readiness wait that both
commands share. Here `snapshot` passes that wait, so the hang is inside the
capture step itself. That is why this is filed as a new defect and the old
issue stays closed.

Not investigated: whether the capture call blocks in headless Chrome when the
machine's display is asleep or locked, whether `--full` or `--annotate`
behave differently, and whether a fresh daemon clears it. The router was not
restarted, because a worktree session must not manage the shared router.

Impact: no screenshot evidence and no exhibit for UI work in this worktree.
The visual check fell back to the accessibility snapshot and page text.

**Re-encountered the same day in `worktree-mobile-app-bar`,** with two of the
open questions answered:

- It is not the app. `bin/browse screenshot` also hangs on
  `data:text/html,<h1>hi</h1>`, a page with no app, no readiness marker, and
  no network.
- A fresh daemon does not clear it. `bin/browse close --all` followed by a new
  `open` still hangs on capture, as does a separate `--session` with its own
  Chrome profile.
- `--no-wait`, an explicit output path, and a selector-scoped capture all hang
  the same way. Six attempts, 30 s to 120 s timeouts, no file written.

One run launched in the background reported exit 0 after the foreground
timeout had already been moved aside, and still wrote no file — so the capture
does not merely block, it can also return without producing output.

The remaining untested hypothesis from the original filing stands: the display
was asleep or locked during every attempt in both worktrees.

**Re-encountered 2026-09-24 and 2026-09-25 in `worktree-todos-ui`.**
Screenshots worked in this worktree at the start of the session on
2026-09-24, then hung for every later capture across four implementation
agents and the driving session. On 2026-09-25, `https://example.com` also
hung after `bin/browse close` and a fresh `open` (60 s and 40 s timeouts, no
file). `open`, `snapshot`, `click`, and `eval` kept working throughout, so
all UI verification fell back to DOM reads. That screenshots worked earlier
in the same session and later stopped fits the asleep-or-locked display
hypothesis; it was not checked directly.

Re-encountered 2026-09-30 (weekly tour check, run 20260930-200521, worktree
`tour-check`). Four tours captured normally: browse-walk, capture,
card-theme-interface, and card-themes (01:06–01:15 UTC). After that, every
tour stopped at its first screenshot: card-theme-previews, nav-pages,
new-chat, system-themes, and workspace-panes. The error was
`✗ CDP command timed out: Page.captureScreenshot`. One mobile screenshot call
did not return for more than 16 minutes, and it was stopped by hand. A
new daemon with new Chrome profiles failed in the same way. `open`, `eval`,
and `snapshot` in new sessions kept working. The failure did not depend on the
page: `/chat`, a card in Browse, and the workspace-panes card all failed.
Artifacts: `beebox/test/tours/.artifacts/{nav-pages,new-chat,workspace-panes}/2026-10-01T02-*/summary.md`.

## Re-encounter 2026-10-09 (journey walks)

Seen again in [D](../../../beebox/test/plugins/courseware/journeys/D-chemistry/reports/2026-10-09.md) (H1) and [A](../../../beebox/test/user-stories/journeys/A-lending/reports/2026-10-09.md) (H1). Every `bin/browse screenshot` timed out (`CDP command timed out: Page.captureScreenshot`, or an empty exit) while snapshot, click and fill worked; `bin/browse close` did not help. The coordinator confirmed the cause: the Mac display had gone to sleep overnight, and capture works with the display held awake (screenshots worked in session `aa-d2`). This answers the open question in this issue. `95073661c` documents it in `beebox/test/user-stories/journeys/README.md`; `prepare.ts` does not check for it and the tooling is not fixed. The A walker fell back to `bin/browse pdf` plus `sips`, which loses the chat and top bar. The priority may be stale given the repeat.

## Re-encounter 2026-10-18 (turn-feedback workstream)

Seen again in the evening: `/turn-feedback/test1/chats` screenshots timed out while `/box` and `main`'s pages captured, which looked page-specific and cost a bisect through the agent's own change before the baseline hung too. Intermittent capture made it read as a code bug. Verification fell back to `bin/browse eval` polling. A first step of "is the display asleep?" in the browse skill would have saved the round trips.

## Mechanism and wrapper change, 2026-10-30 (browse-wedge)

Reproduced without a sleeping display by pausing (SIGSTOP) the session Chrome's GPU process: the capture waits for a frame that never comes. On agent-browser 0.27.0 the client re-sends the capture five times and fails after 152 s, while `eval` and `snapshot` keep working, the same as every report above. Details and a version comparison are in the [daemon wedge issue](2026-07-14-browse-daemon-wedges-on-animated-canvas.md).

`bin/browse screenshot` now stops after 45 s and prints "On macOS a stuck capture usually means the display is asleep: `caffeinate -u -t 2` wakes it" (713bf637e). The display could not be held asleep long enough tonight to test the real case: another app's wake lock turned it back on within seconds. Open question for the boxholder: should `bin/browse screenshot` wake the display itself (`caffeinate -u`) before capturing? That fixes unattended runs but turns the screen on.

Confirmed the same night with a real asleep display: the workspace-panes tour aborted at its first screenshot on both viewports, and passed once the display was woken. `bin/tour` now wakes the display and holds it on while tours run (ea3502dff). `bin/browse screenshot` itself still only names the cause; that is the open question above.

On agent-browser 0.41.0 (2026-10-30), a stalled capture fails after 30 s, other commands keep working, and captures recover once the display wakes. `bin/browse` reports upstream's 30 s failure with the same display-asleep hint. `mouse wheel` stalls the same way while the display is asleep.

Re-reviewed 2026-10-30: the hang is explained and bounded (30 s failure with a display-asleep hint; tours hold the display awake). What remains is the boxholder's choice whether bin/browse screenshot should wake the display itself.

Out of date in the body above: Retitle from 'hangs' to the remaining decision: should bin/browse screenshot wake the display (caffeinate -u) before capturing.

2026-10-31 (retrospective 20261031-234313): two more sessions hit this. A
screenshot hung until `caffeinate -u` ran (`calendar-cards/20261029T223918Z-implemented.md`),
and a tour run stalled on a sleeping display (`browse-wedge/20261030T084348Z-review-adjudicated.md`).
The retrospective left the skill's recovery wording in place, because a routine
wake-up turns the display on and that choice is still open in this issue.

2026-12-01 (retrospective 20261201-022325): a dapple session saw headless
Chrome WebGPU memory measurements hang while the display slept, on old and new
code alike; `caffeinate -u` fixed it
(`canvas-brushes/20261129T095432Z-implemented.md`). That session asked the
dapple measurement docs to say to run under `caffeinate -u`. The choice to
wake the display routinely is still open here.

## Fixed 2026-12-26: the command wakes the display

Decision: wake it. `bin/browse screenshot` now turns the display on and holds
it on during the capture. `bin/tour` and the card screenshot test use the same
helper, `bin/lib/display-wake.ts`. It runs only on macOS. If it cannot wake the
display, the capture runs as before and fails after 30 s with a hint.

The display log explains the nightly failures of the
[card screenshot test](../../bugs/2026-11-08-full-suite-red-child-env-allowlist-5ba73ccf.md):
14 of 14 runs with the display off failed.

Not tested: a capture that starts while the display is asleep, because the
display was in use. `mouse wheel` also stalls on a sleeping display and does
not wake it; the browse skill says to run `caffeinate -u -t 2` first.
