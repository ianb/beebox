---
title: "card-themes and system-themes act on Properties before its face renders"
workstream: tour-check
area: beebox
labels: [tours]
filed-by: agent
discovered-by: agent
discovered-in: worktree-tour-check — weekly tour check run 20261125-161600
---

Two tours click "Properties" and then act at once: they run an `eval` that
opens the Appearance "Change" disclosure, or take a snapshot. On run
20261125-161600 both reached the Properties face before it finished rendering,
at both viewports, on three consecutive runs of `card-themes` and one of
`system-themes`. The 2026-11-18 run walked both tours without these misses.
No landing between 2026-11-18 and 2026-11-25 changes the Properties face
(`git log` on `components/themes/ThemedFileCard/` and `SystemThemePicker.tsx`
shows only the 2026-11-18/19 sources-line and text-file changes), so the tour
check did not edit the tours.

A manual walk with `bin/browse` and a 2-second wait after each click shows
the claims still hold. The saved stock shows on reopening Properties ("Sticky
note yellow · Set on this card"), and the landmark's "System theme" heading
(level 4) and "Use box default" button appear once "Change" is open.

## Misses

- `card-themes`, checkpoint `saved-post-it`, both viewports: "saved stock
  persists after returning to Properties" fails. The desktop pass then aborts
  with `Could not resolve button "Use default"`. On one mobile pass the next
  step aborted instead: `click @e293 refused: offscreen` on "Original text"
  (checkpoint `chose-original-text`).
- `system-themes`, checkpoint `landmark-system-theme`, both viewports:
  expected heading "System theme" (level 4) and button "Use box default" not
  found. The AX tree shows the "Change" disclosure still closed
  (`expanded=false`), so the `eval` that opens it ran before the face
  rendered.

## Evidence

- `beebox/test/tours/.artifacts/card-themes/2026-11-25T22-23-07-262Z/` and
  `2026-11-25T22-26-55-754Z/` (`saved-post-it.*.ax.txt`, `summary.md`).
- `beebox/test/tours/.artifacts/system-themes/2026-11-25T22-25-21-556Z/landmark-system-theme.desktop.ax.txt`
  (lines 96-102: Appearance with "Change" `expanded=false`).

## Open question

The cause can be in the app or in the tours. A slower Properties render
(possibly a dev-server load effect) explains both misses. If the render is
slower than before, find which change made it slower. If not, the tours need
to wait for the face before they act: for example, expect the "Appearance"
heading, or a `wait --fn` on the `[data-card-section=appearance] details`
element, before the `eval`. That change belongs to `tour-lib` (a `t.waitFor`)
or to the two tours, and it should be tested by a session that can confirm
the wait does not hide a real regression.
