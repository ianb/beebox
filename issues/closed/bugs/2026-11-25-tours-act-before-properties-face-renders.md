---
title: "card-themes and system-themes act on Properties before its face renders"
workstream: tour-check
area: beebox
labels: [tours]
filed-by: agent
discovered-by: agent
discovered-in: worktree-tour-check — weekly tour check run 20261125-161600
resolution: implemented
---

**Closed (implemented, 2026-12-23):** Fixed in 4925a6508: the two tours wait for the Properties face before they act.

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

## 2026-12-02 (tour check run 20261202-162206)

Same misses at both viewports, after the theme-tour fixtures were
installed:

- `card-themes`: "saved stock persists after returning to Properties"
  fails at `saved-post-it`. Both passes then abort at `chose-original-text`:
  `click @e327 refused: offscreen — box 53,823 … outside 1280x800`
  (desktop) and `click @e293 … box 29,922 … outside 375x800` (mobile). The
  `scrollIntoView` in `clickVisibleButton` ran, but "Original text" was
  below the fold when the click resolved its box.
- `system-themes`: heading "System theme" (level 4) and button "Use box
  default" not found. The summary attributes them to `box-system-theme`;
  they are the landmark steps. The AX tree at `landmark-system-theme` again
  shows the Appearance "Change" disclosure `expanded=false`.

The saves themselves work. The clone's git log shows "Set card theme" then
"Clear card theme" on `comparison.doc.card` for each pass, so the post-it
save and "Use default" both reached the box.

No change to the Properties face landed since 2026-11-25. A likely cause on
the tour side: `e3999aa3d` (2026-11-22, "browse: run under plain node with a
compile cache") cut `bin/browse` per-command cost about 4x. It landed between
the last clean run (2026-11-18) and the first failing one (2026-11-25).
Tour steps now follow each other faster, so a step that relied on the
previous command's startup time as a wait now races the render. This points
to a wait in the tours or `tour-lib` (expect the face, or `wait --fn` on the
disclosure) rather than an app regression.

One more race of the same kind this run: `theme-studio` desktop missed its
first `expect.heading("Theme studio", { level: 1 })` before any checkpoint,
while the AX tree at `draft-theme` has that heading. A re-run walked clean.

Artifacts: `beebox/test/tours/.artifacts/card-themes/2026-12-02T22-33-19-256Z/`,
`beebox/test/tours/.artifacts/system-themes/2026-12-02T22-34-36-986Z/`.

## 2026-12-09 (tour check run 20261209-162419)

Same two misses at both viewports, after the theme-tour fixtures were
installed:

- `card-themes`: "saved stock persists after returning to Properties"
  fails at `saved-post-it`, and both passes abort there with
  `Could not resolve button "Use default"`. The `saved-post-it` screenshot
  shows "Use default" on screen with the "Change" disclosure open.
- `system-themes`: heading "System theme" (level 4) and button "Use box
  default" not found on the landmark Properties face. The screenshot shows
  that face without a System theme section.

Artifacts: `beebox/test/tours/.artifacts/card-themes/2026-12-09T22-33-35-581Z/`
and `beebox/test/tours/.artifacts/system-themes/2026-12-09T22-34-26-278Z/`.
No landing this week changed the Properties face.

## 2026-12-16 (tour check run 20261216-162850)

Same two misses at both viewports, after the fixtures were installed. The
`landmark-system-theme` screenshot again shows the landmark Properties face
with no System theme section. No landing in the last 14 days changed
`SystemThemePicker.tsx` or the "Use default" / "Use box default" labels.
Artifacts: `beebox/test/tours/.artifacts/card-themes/2026-12-16T22-37-31-218Z/`
and `beebox/test/tours/.artifacts/system-themes/2026-12-16T22-38-18-168Z/`.

## 2026-12-23 (tour check run run-20261223-164004): fixed in the tours

Measured in the running app: the Appearance section is absent when the
"Properties" click returns and appears about 180 ms later. The tour's next
command ran before that. Opened after the face renders, "Change" shows the
System theme section and "Use box default", so the app is correct.

`beebox/test/tours/properties-face.ts` now holds bounded waits (5 seconds) that
`card-themes` and `system-themes` use: for the Appearance section, for the card
to turn back to its front, and for a button to hold still before a click. A wait
that runs out records nothing, so the expectation after it still fails if the
face never renders. No expectation changed.

`card-themes` then walked all 16 checkpoints with no findings, twice in a row.
`system-themes` walked with no findings once. Artifacts:
`beebox/test/tours/.artifacts/card-themes/2026-12-23T22-56-07-325Z/` and
`beebox/test/tours/.artifacts/system-themes/2026-12-23T22-53-54-475Z/`.

The `theme-studio` heading race noted on 2026-12-02 is a different step and was
not changed: it missed once this run and passed on the re-run.
