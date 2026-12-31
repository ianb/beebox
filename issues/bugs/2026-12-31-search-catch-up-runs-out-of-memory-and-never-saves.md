---
title: "A search index far behind the box runs the server out of memory, and never catches up"
workstream: unattached
area: beebox
labels: [search, memory, scale]
filed-by: agent
discovered-by: agent
discovered-in: "main session — checking search on production after the OpenRouter routing change, 2026-12-31"
---

A search first brings the index up to date with the box. On a production box
with about 8,900 searchable files, the index was last saved two months earlier
(51 MB). One search then had to add everything since, in one pass. The server
passed its 1,120 MB heap limit after about 30 seconds and crashed. systemd
restarted it.

The index is saved only at the end of the pass (`persistSearchIndex` in
`src/core/search/refresh/core.ts`). A crash saves nothing, so the next search
starts from the same old index and can crash again. The box stays without
search, and each attempt drops the open chats and pages for a few seconds.

The heap profile puts most of the memory in Orama's insert path
(`insertTokenScoreParameters`, the radix tree), then the restored index.

Not known: why the index first fell behind, and whether earlier searches failed
the same way. The box's log showed no other out-of-memory crash in the 14 days
before.

Tensions:

- Saving partway lets a second attempt go further, but the full index may still
  not fit in the heap at this box's size.
- Fewer indexed files would fit, but then a search misses them.
- A refresh in a child process protects the server, and the search still fails.

Related: [large-box mode](../features/2026-11-01-large-box-mode.md),
[index restore cost](../decisions/2026-07-10-orama-vector-index-restore-cost.md).
