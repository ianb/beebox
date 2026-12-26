---
title: "A box view that stops compiling silently hands its cards to the built-in display"
workstream: research-pi-roam
area: beebox
labels: [views, competitive-research]
filed-by: agent
discovered-by: agent
discovered-in: worktree-research-pi-roam — comparing how a bad edit fails in Pi Roam
resolution: implemented
---

**Closed (implemented, 2026-12-26):** Resolved in 88bf4e1fe, with review fixes in 3e1c877c2 and 75e99b858: a view that does not load keeps its claim on its card types and shows its error. Only the first of the two proposed levels was built; the last version that compiled is not served. A view whose import times out still falls back to the built-in display.

A box view claims a card type with `rendersCardTypes`. When the view stops
compiling, it loses that claim, and the page draws those cards with the built-in
display. The person sees their cards change appearance, with no error.

**Observed (2026-12-22).** `getViewMeta`
(`beebox/src/webapp/views/compiler/compile.ts`) was called on two views that both
export `rendersCardTypes = ["recipe"]`:

- The valid view returned `["recipe"]`.
- The view with a mismatched closing tag returned `[]` and the description
  "Failed to compile".

**From the code, not watched in a browser.** `pageViewFor`
(`beebox/src/frontend/src/lib/view-bindings.ts`) selects a view from that list,
and the page asks again on every view edit. So the switch happens at once in open
pages. The error notice in `AgentViewRenderer.tsx` shows only when the view is
opened directly.

The agent learns of the failure only when it wrote the file with the Write or
Edit tool (`beebox/src/core/sdk-hooks.ts`). A view written from the shell gets no
check.

**Two levels of fix.**

- Keep the last known claim when a view fails to compile, so that the existing
  error notice appears where the view was.
- Also keep the last version that compiled and serve it, as schemas do
  (`loadOneSchemaFile` in `beebox/src/schemas.ts`), with a small notice that a
  newer version does not build.

**Tension.** Serving the last good version hides the failure better than the
fallback does, unless the notice is clear. A version kept in memory is gone after
a restart, which is when the person would see a change they did not make.

Related: [views written from the shell skip a check](../../bugs/2026-11-23-view-body-text-check-skipped-for-shell-written-views.md).
Source: [Pi Roam comparison](../../../research/pi-roam/comparison.md), item 3.
