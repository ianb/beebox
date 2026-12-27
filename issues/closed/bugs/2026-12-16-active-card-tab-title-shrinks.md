---
title: "Active card tab shrinks to one or two letters when four or more tabs are open"
labels: [tours]
workstream: bug-burn-down
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-tour-check — weekly tour check run 20261216-162850
priority: normal
resolution: implemented
---

**Closed (implemented, 2026-12-26):** The active tab is now at least 160px wide, so its title has as much room as an inactive tab's. The strip still scrolls and can cut the last tab at its edge.

When a pane holds four or more card tabs, the active tab's title is cut to one
or two letters followed by an ellipsis. The inactive tabs keep their full
labels. The active tab is the one the user is reading, so it is the tab whose
name matters most.

Example: `nav-pages`, checkpoint `settings`, desktop. The tab strip shows
"Browse", "Landmarks", "History", "Storage" and then "S…" with a close button
for the active Settings card.

The screenshot review saw the same at both viewports in `card-theme-previews`,
`card-themes` and the `nav-pages` checkpoints `admin`, `history`, `landmarks`
and `storage`. In `card-themes` `markdown-file`, the last tab is also cut off
where the tab strip meets the pane controls.

No tour expectation failed, because the tours locate cards by heading, not by
tab label.

## Evidence

- `beebox/test/tours/.artifacts/nav-pages/2026-12-16T22-32-52-764Z/settings.desktop.png`
- `beebox/test/tours/.artifacts/nav-pages/2026-12-16T22-32-52-764Z/` (other checkpoints)
- `beebox/test/tours/.artifacts/card-themes/2026-12-16T22-37-31-218Z/markdown-file.desktop.png`

The artifacts directory is not committed; re-run `bin/tour nav-pages` to
reproduce.

## Re-encounter, 2026-12-23 (tour check run run-20261223-164004)

Same at both viewports. On a phone it starts at three tabs: `nav-pages`
`settings.mobile.png` shows "History", "Storage", "S…". On desktop,
`history`, `storage`, `settings` and `admin` show one or two letters for the
active tab. The priority may be stale. Artifacts:
`beebox/test/tours/.artifacts/nav-pages/2026-12-23T22-44-17-403Z/`.

## Fixed 2026-12-26

The active tab had the same 88px minimum as the others, but always shows its pin
and close buttons, which left its title 2px. Its minimum is now 160px, which
leaves the title 74px, the same as an inactive tab. Measured in the theme studio
with ten tabs at 1366px and 375px.
