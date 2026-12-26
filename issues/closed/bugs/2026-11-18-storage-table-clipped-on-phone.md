---
title: "Storage page: git storage table clipped on the right at phone width"
labels: [tours, mobile]
workstream: bug-burn-down
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-tour-check — weekly tour check run 20261118-161345
priority: normal
resolution: wontfix
---

**Closed (wontfix, 2026-12-26):** Not reproducible: at 375px the table fits its region exactly and every value is visible (checked 2026-12-26).

At phone width the Storage page's git storage table is cut off at the right
edge. The Annexed row shows "105 MB ·" and "708 KB · 4" with the rest hidden,
and the All / Linked / Unlinked headers are squeezed. Desktop is fine.

## Evidence

- Tour `nav-pages`, checkpoint `storage`, mobile:
  `beebox/test/tours/.artifacts/nav-pages/2026-11-18T22-44-40-162Z/storage.mobile.png`.

## Checked 2026-12-26: no clipping found

At 375px on `test1`, the git storage table's scroll region is exactly as wide as
its content (283px both), and every cell is visible after scrolling the card.
The size and file count wrap onto two lines ("105 MB ·" then "76"), and the
second line sat behind the message box in the unscrolled view. "708 KB · 4" is
the whole value: four files. At 320px the storage table still fits; the separate
"Inventory by type" table scrolls sideways by 10px, as tables are built to.
This reads as a misread screenshot and can be closed unless a phone shows
otherwise.
