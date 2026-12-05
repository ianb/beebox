---
title: "A spawn reference is dropped when an unrelated import shares its path suffix"
workstream: test-select-memory
area: beebox
labels: [testing, dev-tooling]
filed-by: agent
discovered-by: agent
discovered-in: worktree-test-select-memory — cross-model review (codex gpt-6.2-sol)
resolution: implemented
---

**Closed (implemented, 2026-12-05):** spawnerEdges keeps every spawn ref; whySelected drops the spawn reason when the test imports the changed path. On the real repo this keeps 312 refs across 168 tests, none matching a file the test does not import, so selections for five recent diffs are identical before and after.

`spawnerEdges` in `bin/test-select-lib.ts` drops a spawn reference when
`isCoveredByImports` finds a graph dep whose path ends with the reference's
tail. The match is by suffix, so a dep such as
`beebox/test/fixtures/src/worker.ts` also "covers" a test that spawns
`src/worker.ts`. A change to `beebox/src/worker.ts` then selects nothing for
that test. The reviewer reproduced this in a fixture.

On 2026-12-05 the real tree loses no spawn reference: 95 spawners have the same
reference sets under the graph from before and after the import-closure change
(issue `2026-12-05-test-graph-build-uses-many-gigabytes`). That change adds
edges, so a collision has become a little more likely.

Smallest remedy the reviewer proposed: keep every spawn reference as an edge.
When the changed path is already a direct graph dep, drop only the duplicate
reason. Selection grows only in the collision case.
