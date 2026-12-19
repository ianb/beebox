---
title: "The source record store matches record ids across targets, so each per-target rule needs its own cross-target guard"
workstream: unattached
area: beebox
labels: [sources]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective run-20261219-033953
---

A source run reports coverage per target, and a failed target is meant to
leave its records alone. The record store is one list for all targets:
`applyRecords` in `beebox/src/core/sources/apply/records.ts` builds one
id-to-record map across every target and pairs prior with incoming records by
id only. Each rule that depends on a target's outcome must therefore check the
target itself.

In the `source-runs-and-readers` work this was missed twice. The plan said a
failed part isolates itself; the cross-model plan review found that a partly
rejected run still commits the recipe's cursor and `finished`. The diff review
found two lookups across parts, and only one was guarded.

Proposal from the sessions, not a decision: keep records per target, so a
lookup cannot reach another target's records. A record can move between
targets today (a `keep` from a regrouped site, `records.ts:59`), so a split needs a
rule for that move.

Evidence (CODING_FEEDBACK entries): web-data-sources/20261217T175338Z-plan-reviewed.md,
web-data-sources/20261217T184042Z-review-adjudicated.md.
