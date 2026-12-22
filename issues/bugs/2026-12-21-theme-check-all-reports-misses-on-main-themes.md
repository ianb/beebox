---
title: "bin/theme-check --all reports contrast, surface and rule-coverage misses that no open work owns"
workstream: unattached
area: beebox
labels: [themes, theme-check, contrast]
filed-by: agent
discovered-by: agent
discovered-in: worktree-chat-sender-label — running the theme CSS landing gate before landing an unrelated chat label change
---

`docs/theme-authoring.md` names `bin/theme-check --all` as the landing gate for
theme CSS. It reports the misses below on themes and elements that the running
branch did not change, so a theme workstream has to sort its own misses from
these by hand.

## Observed 2026-12-21

Measured in `worktree-chat-sender-label` with main merged, one theme case at a
time, all 25 cases. Not measured on a clean main checkout; the branch changes
none of the selectors below.

- **Figure choice chips are light on dark themes.** `label.dapple-choice`
  ("seedlings", "cuttings") paints `#ffffff` and `#c7d2fe` inside deck,
  night-atlas, gold-thread, tempest, gilt and phosphor cards. The colors are in
  `dapple/src/browser/figure.css`, which follows `prefers-color-scheme` and not
  the card theme. `dapple/` is changed upstream (root `AGENTS.md`).
- **Phosphor composer placeholder** is 2.95:1 against a 3:1 floor (`#347441`
  on `#092313`, `themes/phosphor.css`).
- **Lines that are never measured** in many cases: the plain-file specimen's
  `pre.font-mono` block and its `packing-list.txt` tab in the workspace panel,
  and at laptop size `#bbx-composer-input` ("partly covered, or in a faded
  group over an image").
- **A rule that matches nothing** in any case: `.bbx-figure-mount select`
  (`figure-controls.css`). The studio renders no figure with a select control.

The same run also exits 2 before it finishes on this machine; see
[theme-check --all saturates the dev machine](../code-quality/2026-11-17-theme-check-all-saturates-the-dev-machine.md).
