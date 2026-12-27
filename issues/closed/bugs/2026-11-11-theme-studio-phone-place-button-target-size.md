---
title: "Theme studio phone specimen: place button fails axe target-size"
workstream: bug-burn-down
area: beebox
labels: [tours, a11y]
filed-by: agent
discovered-by: agent
discovered-in: worktree-tour-check — weekly tour check run 20261111-153355
resolution: superseded
---

**Closed (superseded, 2026-12-26):** Duplicate of 2026-09-15-mobile-app-bar-crowds-place-label: the place button is 12px wide at 375px under every theme measured.

In the theme studio at phone width, axe reports `target-size` (serious) on
`#bbx-nav-place`. The place button (`aria-label="Where you are: …"`,
`min-h-[40px] w-full`) either is smaller than 24px or has a neighbor too close
in the studio's specimen nav. The same button passes on the ordinary chat
pages in every other tour at both viewports. This suggests that the studio's
screen-scale frame or its specimen nav layout shrinks it.

Commit 269641389 ("Touch targets at least 24px") added the check.

## Evidence

- `theme-studio` `draft-theme` and `card-material`, mobile:
  `beebox/test/tours/.artifacts/theme-studio/2026-11-11T22-10-13-254Z/draft-theme.mobile.axe.json`,
  `card-material.mobile.axe.json`, with screenshots `draft-theme.mobile.png`
  and `card-material.mobile.png`.

## Cause (2026-12-26)

Measured at 375px: `#bbx-nav-place` is 12px wide and 40px tall. The studio's
screen-scale frame is not involved. The studio's bar draws the real faces with
every badge and alert on
(`beebox/src/frontend/src/pages/dev/components/ThemeStudioHarness/nav.tsx`), so
the right-hand group takes 302px and squeezes the place button. This is the
app bar crowding in
[the place label issue](../../bugs/2026-09-15-mobile-app-bar-crowds-place-label.md), and
the decision asked there settles it. A minimum width on the button alone would
push the row past the screen edge.

Measured again 2026-12-26: the button is 12px wide under the default, Deck,
Ribbon and Bloom themes alike. This is a duplicate of
[the place label issue](../../bugs/2026-09-15-mobile-app-bar-crowds-place-label.md); when
that one is fixed, this check passes or that fix is not enough.
