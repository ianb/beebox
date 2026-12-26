---
title: "dapple's fake DOM has no click focus, bubbling, closest or text nodes"
workstream: bug-burn-down
area: dapple
labels: [tests]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261128-022101
resolution: superseded
---

**Closed (superseded, 2026-12-26):** Moved to the dapple repository: https://github.com/ianb/dapple/issues/3

`dapple/test/fake-dom.ts` records `focus()` as a call and leaves the
test to fire the event. It has no `createTextNode`, no event bubbling, and no
`closest`. In one workstream:

- Layer-level delegation tests fire on the layer by hand and use empty popup
  Markdown.
- Focus-order defects were found by a cross-model review, not by a test: a
  click on a button that already had focus, Esc on a layer button with no
  card, and held-Esc repeat. A test can pass `repeat` or `relatedTarget` by
  hand, but a mousedown's default focus move is not modeled.

Possible remedy: let the fake model click focus (mousedown moves focus, with
`relatedTarget`) and bubbling from target to root, plus `closest` and text
nodes, so engagement tests can state focus order.

Evidence: `agent-a1a83f81486707c7b/20261128T065114Z-implemented.md`,
`agent-a1a83f81486707c7b/20261128T070553Z-review-adjudicated.md`.
