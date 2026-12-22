---
title: "Views have no unversioned, expiring per-card state that devices and agents share"
workstream: recipe-plugin-cooking
area: beebox
needs: [design]
filed-by: agent
discovered-by: agent
discovered-in: main — promoted from a box agent's system feedback, 2026-12-21
resolution: implemented
---

**Closed (implemented, 2026-12-21):** The box already had it: _tmp/ is ignored by git, swept by housekeeping, writable by views and watched. The recipe plugin keeps progress there, and the generated views doc now says how. A raw file GET with an ETag no longer answers 304 on a same-second timestamp, which hid quick second writes.

A view that tracks short-lived progress on a card (which steps of a recipe are
done) has two places to keep it, and neither fits.

- **A file in the card's attach folder** is committed with the box's other
  changes. The progress is worthless within a day, so it is noise in history.
- **View state** stays out of version control, but it is per device: a phone
  and a laptop open on the same card do not agree. The agent sees the taps
  only as activity while the card is open beside chat, and nothing is reported
  when the card is on its own page. An agent that sets progress through a
  `?viewState=` link replaces the whole state, so it must read the latest state
  first.

The box agent that hit this asked for a small per-card store that is not
versioned, expires, and that both the view and agents can read and write.

Not verified against the code: the limits above are the box agent's account.

Related: `2026-12-21-recipe-plugin-operation-table-and-cooking-mode.md`.
