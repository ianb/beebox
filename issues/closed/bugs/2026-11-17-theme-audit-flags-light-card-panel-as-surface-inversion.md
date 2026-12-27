---
title: "Theme audit flags an intentional light Card panel as a surface inversion"
workstream: bug-burn-down
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-theme-check-gate — checking nested material boundaries
resolution: implemented
---

**Closed (implemented, 2026-12-26):** A plain Card inside a themed card now resets the card theme's colors to the app's, so its text is dark on its own light surface and the audit treats it as its own material. A bare white box in a dark card is still reported.

A default `<Card>` inside a dark `CardThemeSurface` correctly paints white and
resets React MaterialContext, so its `<Hint>` uses dark app ink. The contrast
audit nevertheless reports that hint as a surface inversion (Deck: white
against paper `#29312e`, 13.35:1; Night Atlas: 9.37:1).

`Card.tsx` declares the app background and React context but not a new CSS
`--bbx-ink`. `test/tours/tour-lib/contrast-page.ts` recognizes app-panel classes
for its wrong-ink check, while the separate surface check excludes only
controls and descendants whose `--bbx-ink` differs from the enclosing theme.

A fixture with an open Accordion, Hint and ghost Button inside a default Card
reproduced this. The light-panel fixture now remains inside the composer
material in Theme Studio, where it verifies the same React-context reset
without triggering the themed-card surface check. The card-material
Accordion has its own specimen. No audit threshold or exemption was changed.

Decide whether the shared Card should declare its complete CSS material or
the audit should recognize intentionally painted app panels for both checks.
Retain detection of accidental light surfaces inside dark cards.

## Fixed 2026-12-26

A `Card` without `material` now declares its own material: it carries
`bbx-app-panel`, which resets the card theme's tokens in `themes/materials.css`.
The audit already skips a region with its own `--bbx-ink`, so it needed no
change, and a bare `bg-white` box in a dark card is still reported. Prose and
figures inside such a Card also stop reading the dark card's light ink. The
studio's reading card shows a panel with an Accordion, Hint, ghost Button and
prose; `bin/theme-check --system deck` and `--system phosphor` report no miss.
