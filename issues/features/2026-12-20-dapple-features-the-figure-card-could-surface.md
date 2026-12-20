---
title: "dapple features the figure card does not surface yet"
workstream: unattached
area: figures
labels: [dapple]
filed-by: agent
discovered-by: agent
discovered-in: dapple-update-dec20 — pinning dapple at 347f014c
---

The dapple pin at `347f014c` adds host-facing features that Bee Box does
not use. Each works without a host change where noted; the rest need one.

- **A text param's `suggestions`** (`{ type: "text", suggestions: [...] }`).
  dapple's own panel shows the list. The card's `params` frontmatter maps a
  dapple `text` param to a card `string` param
  (`beebox/src/frontend/src/lib/figure-dapple.ts`, `MODULE_TYPES_FOR`); the
  card's embed controls do not offer the list.
- **A mount that starts at a manifest moment** (`mountFigure` options
  `moment`, `momentInputs`). An embed could open a figure at a named moment,
  for example `![](Fig.figure.card?moment=after-push)`. Needs the figure
  route to send the inputs file and the embed syntax to name the moment.
- **The mount handle's transport** (`paused`, `seek`, `recording()`, …). A
  host control bar, or saving the state a person reached as a moment.
- **`dapple run --param`**: `bbx figure run` already has `--params`; check
  that both check values the same way.
- **`size` as a function of params**: works now through `mountFigure`. A
  param change in the card remounts the figure (the `FigureMount` key in
  `beebox/src/frontend/src/components/FigureView/view.tsx`), so the new
  size applies.
