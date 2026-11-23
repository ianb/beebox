---
title: "bin/browse snapshot could default to the page's <main> and say what it left out"
workstream: unattached
area: browse
labels: [browse, agent-tokens]
filed-by: agent
discovered-by: agent
discovered-in: worktree-opencode-browse-research — comparing OpenCode Browse with bin/browse
---

OpenCode's Browse scopes its accessibility snapshot to `<main>` by default and
prints a note naming what it skipped. On the `test1` chat page its snapshot
was 1,046 bytes; `bin/browse snapshot -i` was 3,368 bytes for the same page
([research note](../../research/opencode-browse-review.md), "Snapshot of the
`test1` chat page"). Most of the difference is the nav bar's 8 controls and
the `id=bbx-…` annotations that `annotatedSnapshot` (`browse/src/act.ts`)
adds to each ref.

Every snapshot an agent takes goes into its context, so a smaller default
saves tokens on each page an agent reads.

Open questions:

- Tours and agents click nav controls and rely on `bbx-` ids. A scoped
  default needs a short "N controls outside <main> not shown; `snapshot
  --all` for the full page" line, and the ids must stay on what is shown.
- Which pages have a single `<main>`; pages without one fall back to the
  full snapshot.
- Browse also draws numbered labels on screenshots that match snapshot refs.
  That lets an agent tie an image to a ref; consider it in the same change
  or file it apart.
