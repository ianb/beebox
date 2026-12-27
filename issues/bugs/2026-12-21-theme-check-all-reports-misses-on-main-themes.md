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

## 2026-12-25: finish agents sort these misses by hand

Three landings on two workstreams ran `bin/theme-check --all` and had to separate
the misses above from their own. One of those branches only deleted CSS. The
entries ask for a recorded baseline of misses from main, so that the script
reports only new ones. `.claude/agents/finish.md` now points here: a miss listed
above with a measured value, and no worse than it, does not block a landing. Keep the list current, and remove an entry when
it is fixed.

- `focus-callouts-tab-arrows/20261222T215925Z-landed.md`
- `code-accounting-survey/20261223T232418Z-landed.md`
- `code-accounting-survey/20261224T024411Z-landed.md`

## Checked 2026-12-26 (code only; `theme-check --all` not run)

The phosphor placeholder color and the unmatched `.bbx-figure-mount select`
rule are unchanged. The figure chips have no host rule:
`themes/figure-controls.css` makes figure buttons and selects a white field in
every theme, but does not list `.dapple-choice`. So white chips on a dark card
match the buttons beside them, while on a dark-mode system the chips alone turn
dark. A host rule in that file can fix the chips without a `dapple/` change.

## Fixed 2026-12-26, one full run still to do

- Figure choice chips are an app white field with dark ink on every theme
  (`figure-controls.css`), and the chosen one has a heavier frame.
- The phosphor placeholder is `#3a8049`, 3.46:1.
- The dead `.bbx-figure-mount select` rule is gone: a figure's select is now chips.
- Lines never measured: the check planned its scroll steps before the studio
  reached full height, so it stopped short of the last card. It now reads the
  height again at the end. The composer text was hidden from it by an empty,
  transparent box; it now looks through a box that paints nothing.
- One slow page no longer ends the pass. A failed case runs again in a new
  browser session, then is listed as `NOT CHECKED` and counted as a miss. An
  image that does not load is requested three times.

Deck, Phosphor and rose post-it report no contrast, surface or measuring miss at
laptop and phone size. The other cases, and rule coverage across all themes,
need one `bin/theme-check --all`. When that passes, close this and remove the
paragraph in `.claude/agents/finish.md` that points here.
