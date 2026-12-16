---
title: "The smoke walk has no landmark-row selector, so a new control below the place menu header can count as a landmark"
workstream: unattached
area: bin
labels: [smoke]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261207-025811
---

`readPlaceMenu` in `bin/smoke-snapshot.ts:152` takes landmark rows to be
every `menuitem` or `button` below the "Switch to" header, minus controls
whose id starts `bbx-switch-menu-`. Rows have no marker of their own, so the
reader has broken each time the menu changed shape: nav-card entries above the
header (its doc comment at `:146`), a menu role change, and most recently the
sort control from `PlacePill-order.tsx`, which smoke counted as a landmark
until the skip at `:160` was added.

If each landmark row carried a shared DOM id prefix, the reader could select
rows by it and ignore every other control.

Evidence (coding-feedback entries):

- `landmark-sort/20261206T223122Z-landed.md`
- a 2026-11-13 entry where a menu role change broke the reader (retrospective watch list)

**2026-12-16 (retrospective 20261216-033134):** The landmark step broke again
for the same reason. With the root place card open, its "Places inside" list
held a button with the same name as the target row, earlier in the snapshot,
and the step clicked it (`dapple-migration/20261215T015703Z-landed.md`).
`f738cf24d` now slices the snapshot from `id=bbx-switch-menu-box` before the
lookup in `bin/smoke.ts`; a row marker would cover both readers.
