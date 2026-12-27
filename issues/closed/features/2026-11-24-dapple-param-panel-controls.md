---
title: "dapple: the param panel stretches across the page; small ranges and selects want buttons and toggles"
workstream: bug-burn-down
area: dapple
filed-by: agent
discovered-by: boxholder
discovered-in: worktree-canvas-brushes — Thimble Quay painted-scene exhibit (2026-11-24)
resolution: superseded
---

**Closed (superseded, 2026-12-26):** Moved to the dapple repository: https://github.com/ianb/dapple/issues/21

The boxholder, looking at the Thimble Quay exhibit page: "I am noticing how much I dislike the styling of the parameters … very unergonomic."

The scene's params (Thimble Quay, the `busy-town-showcase` gallery piece; the painted copy is `scratch/oil-scene/paint/sketch-tea.ts:16-21`):

| Param | Declared as |
|---|---|
| `hour` | `number`, 0–24, step 0.25 |
| `pace` | `number`, 0–4, step 0.5 |
| `weather` | `select`, fair / rain / snow |
| `folk` | `number`, 0–9, step 1 |
| `hints` | `boolean` |
| `fireworks` | `trigger` |

## What looked wrong

On a wide page:
- Each slider spans the whole page, about 1,800 px, and its value sits at the far right, away from its label.
- Each hint takes a row of its own.
- The select stretches to full width.
- The checkbox sits centered in a page-wide cell, away from its label ("brutally wide").
- "Show what to click" wraps in the 96 px label column.
- The trigger button sits alone on a row.

## The boxholder's wishes

- **A small whole-number range** (0–9) as a row of styled number buttons.
- **A select with a few options** (weather) as a toggle, a segmented control with every value shown.
- **Time of day** maybe as a clock ("quirky … not sure").
- **Day speed:** the 0.5 step is coarser than expected, and the range going past 1 is odd. 1 should be a marked point on the slider.

## Where it lives

Almost all of it is dapple's:
- `dapple/src/browser/figure.css` holds about 15 `.dapple-param*` rules. The cause of the stretching is `.dapple-param-row { display: grid; grid-template-columns: 96px 1fr }` with no width cap.
- `dapple/src/browser/controls/overlay.ts` builds the rows, choosing a control per kind in `controls-model.ts`.

The box only recolors them (`beebox/src/frontend/src/themes/figure-controls.css`, 41 lines, keyed on the same class names). The live page and exhibits add nothing.

Day speed's step and range are the sketch's declaration, not the panel's.

## Possible changes

1. **Layout.** A responsive grid of control cards about 240–320 px wide. Each label sits with its value on one line, the slider below, and the hint small or as a tooltip. A checkbox sits before its label. A select takes its natural width. Triggers share a row. About 40–80 lines; check with the box's color overrides and in dark mode.
2. **Control choice by shape.**
   - A whole-number `number` with at most about 10 values becomes buttons.
   - A `select` with at most about 4 options becomes a segmented toggle.
   - A slider takes optional tick marks, such as `marks: [1]` on a number param.
   - Decide whether the choice is automatic or opt-in through `control:`, which already exists for `"field"`.
3. **Sketch fix.** Give Thimble Quay's day speed a finer step and a mark at 1, or a range of 0–2.

A clock control for an hour param is a maybe. Leave it out unless the controls in 2 leave it wanting.

## Update (2026-12-06)

Triggers now share one wrapping row at their natural width (commit `c84f91f9e`, `dapple-trigger-row`): "Show what to click" and the course figures' "Measure next wavelength" no longer wrap in the 96 px label column. The rest of change 1 remains.

The boxholder, on a chemistry course figure: "Sometime we should make these controls more customizable and thus ideally prettier. They are pretty unkept right now." So besides better defaults, a sketch or the box may want a say in how its panel looks: per-control styling, placement, or drawing its own controls over the canvas (`v.control`, and the HTML layer in `issues/features/2026-11-24-figure-html-layer-around-canvas.md`).
