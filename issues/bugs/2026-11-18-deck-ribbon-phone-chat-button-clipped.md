---
title: "Deck and Ribbon themes clip the toolbar's \"Chat\" button on phones"
labels: [tours, themes, mobile]
workstream: tour-check
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-tour-check — weekly tour check run 20261118-161345
priority: normal
---

At phone width under the Deck theme the top-left toolbar button reads "C…";
under Ribbon it reads "C", and the button is narrower than its label. Bloom and
the default themes show "Chat". Every mobile checkpoint of both tours shows it.

## Evidence

- `beebox/test/tours/.artifacts/deck-theme/2026-11-18T22-57-52-572Z/deck-workspace.mobile.png`
- `beebox/test/tours/.artifacts/ribbon-theme/2026-11-18T22-59-34-786Z/ribbon-workspace.mobile.png`

## Checked 2026-12-26

The clipped button is the place pill (`#bbx-nav-place`), which reads "Chat" on a
chat with no folder. At 375px with one badge showing, its label fits under the
default, Deck, Ribbon and Bloom top bar styles (measured by setting the chrome
theme attribute in the browser). Ribbon's 2px borders make its pill 2px wider
and its right-hand group 4px wider than the default, so it runs out of room
first. The squeeze is the app bar crowding in
[the place label issue](2026-09-15-mobile-app-bar-crowds-place-label.md). Re-check
both themes after that decision. The clipped state was not reproduced here.
