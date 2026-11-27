---
title: "Google Docs with tabs: lossy check sees only the first tab, and a push flattens the tabs"
workstream: gdoc-tabs
area: beebox
labels: [connectors, google-drive]
filed-by: agent
discovered-by: Ian
discovered-in: main session — a box agent refused to push a synced Google Doc that has tabs
resolution: implemented
---

**Closed (implemented, 2026-11-27):** Resolved by the gdoc-tabs branch (per-tab pull and push, refuse unsafe pushes with a reason on the card); implemented as in beebox/docs/implemented-plans/gdoc-tabs.md. Existing tabbed cards convert on next sync.

Google Docs can have several tabs. The Drive connector's docs handler
(`beebox/src/connectors/google-drive/handlers/docs/handler.ts`) does not know
about tabs:

- **Pull.** The local Markdown comes from the Drive export
  (`exportFile(..., "text/markdown")`). The export holds the content of all
  tabs one after another, with no record of where each tab starts. Not
  confirmed against a real tabbed doc.
- **Lossy check.** `getDocument` (`beebox/src/services/google-drive/core.ts`)
  calls `documents/<id>` without `includeTabsContent=true`. The Docs API then
  returns only the first tab in `body`, so footnotes, images, and complex tables
  in other tabs are not counted. The card's `<lossy>` block does not mention
  tabs.
- **Push.** `updateFileContent` uploads the local Markdown as the new content
  of the whole document. Google converts it into a single-tab document. The
  other tabs, or the structure that separates them, are lost.

A box agent that sees the tabs can refuse to push, but nothing in the
connector stops the push or warns about it.

## What a fix needs

- Read with `includeTabsContent=true` and count tabs. A doc with more than one
  tab gets a `tabs` lossy entry, and a push is refused (like the conflict and
  whitespace refusals) until there is a per-tab path.
- A per-tab path: pull each tab to its own file (the sheets handler already
  writes one file per sheet tab), and push changed tabs through the Docs API
  `batchUpdate` with a `tabId`. This needs the Docs API to be enabled. The
  Drive upload path cannot write one tab.

## Tensions

- Per-tab push through `batchUpdate` means Markdown → Docs requests, which the
  connector does not do today. It relies on Drive's Markdown import.
- Splitting the pull into per-tab files changes the card's on-disk layout for
  docs that are already synced (bbx-migration).

## Related

- [Google Docs 403 SERVICE_DISABLED crashes inspect](2026-09-21-gdoc-inspect-403-misattributed-to-scope.md)
- [Paired documents](../../exploration/2026-11-24-paired-documents-reject-one-sided-edits.md)
