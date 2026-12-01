---
title: "test:changed selects about 700 test files for a narrow change to a widely imported module"
workstream: unattached
area: beebox
labels: [testing, dev-tooling]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261201-022325
---

Two finish runs in one workstream reported `pnpm test:changed` selecting more
than 700 files for small diffs:

- 716 files (about 10.5 minutes) for a narrow `bbx figure` CLI change; the
  session attributes it to `figure.ts` and the docs generator being widely
  imported.
- 712 files (about 11 minutes) for an eight-path main delta; the session
  attributes it to a `bin/lib` helper with a broad import.

Selection is in `bin/test-select.ts` and `bin/test-select-lib.ts`. The second
session asked for a narrower selection for changes under `bin/lib` that
`canvas-loop` and `beebox/src` do not import. A `bin/lib` change selects graph
importers and also every `bin/` test that spawns a `bin/` script
(`bin/test-select-lib.ts`), so run `bin/test-select.ts --why` on a similar diff
to learn which rule drives the count before changing it.

Evidence: `canvas-brushes/20261128T135326Z-landed.md`,
`canvas-brushes/20261130T070945Z-implemented.md`.
