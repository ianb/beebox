---
title: "The test-graph esbuild pass can grow to 9–20 GB and push a 16 GB machine out of swap"
workstream: unattached
area: beebox
labels: [testing, dev-tooling, performance]
filed-by: agent
discovered-by: agent
discovered-in: main session — the developer's machine slowed to a crawl during a worktree's test:changed run
---

On 2026-12-05, `pnpm test:changed` in a worktree ran `bin/test-select.ts`,
whose esbuild service grew to 20 GB in 90 s, still growing, before it was
killed. A second run of the same graph pass reached 9 GB in 38 s. The
machine has 16 GB and its swap filled both times. The worktree's session
reports the same growth on a clean `main` checkout with none of its edits.

## Lead

`bin/test-graph.ts` builds the import graph with one esbuild call:
`bundle: true`, `write: false`, `metafile: true`, with every test file as an
entrypoint. With `write: false`, esbuild keeps every output bundle in memory.
Each test's bundle contains its whole non-package import closure, so memory is
about (number of tests) × (closure size). The file's comment measured about
630 entrypoints and 2.5 s; the worktree session counted 1546 test files now.
The graph needs only the metafile, not the bundles.

Options to check: `splitting: true` (shared modules are emitted once; the
graph then follows each entry's chunk imports), building in batches, or an
import scan that does not generate output.

## Consequence

When the build fails, `hardFailure` makes every test unresolved and the
selection runs the full suite (the safe direction). Under memory pressure a
failed graph build therefore starts a full-suite run on top of it.

## Related

- [test:changed selects about 700 files](../code-quality/2026-12-01-test-changed-selects-700-files-for-narrow-changes.md)
- [ledger bookkeeping times out](2026-11-17-selected-tests-pass-but-ledger-bookkeeping-times-out.md)
