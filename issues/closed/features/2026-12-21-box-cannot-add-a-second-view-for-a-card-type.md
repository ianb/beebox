---
title: "A box cannot add a second view for a card type"
workstream: app-cards
area: beebox
needs: [design]
filed-by: agent
discovered-by: agent
discovered-in: main — promoted from a box agent's system feedback, 2026-12-21
resolution: implemented
---

**Closed (implemented, 2026-12-29):** e4d7023b0: a card offers every view that claims its type as a tab, and ?view= names one by file; a box view sits beside a plugin's own display, so no wrapper is needed.

A box agent wanted a second presentation of a plugin's card type: the plugin's
own view and a new table view, with a way to switch between them. It reported
that a box can bind only one view to a type, and that `view` is a reserved URL
key that selects only among built-in renderers. It worked around this by
writing one view that wraps the plugin's view and adds a `layout` option.

The wrapper works, but the box now owns the whole view for that type, and the
plugin's later changes to its view reach the box only through the wrapper.

Verified 2026-12-21: `beebox/src/frontend/src/lib/view-bindings.ts` binds the
first view by slug that renders the type. The recipe plugin did not need a
second view: its own view now has a Steps and a Table layout. The limit still
stands for a box that wants its own view beside a plugin's.

Related: `2026-12-21-recipe-plugin-operation-table-and-cooking-mode.md`.
