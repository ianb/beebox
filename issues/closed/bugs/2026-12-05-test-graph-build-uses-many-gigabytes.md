---
title: "The test-graph esbuild pass can grow to 9–20 GB and push a 16 GB machine out of swap"
workstream: test-select-memory
area: beebox
labels: [testing, dev-tooling, performance]
filed-by: agent
discovered-by: agent
discovered-in: main session — the developer's machine slowed to a crawl during a worktree's test:changed run
resolution: implemented
---

**Closed (implemented, 2026-12-05):** The graph build now bundles one synthetic stdin entry that imports every test, and each test's deps are its closure over the metafile's import records (bin/test-graph-closure.ts). Measured under a 2.5 GB watchdog: the old build passed 2.5 GB at 600 of 1,549 entrypoints; the new full build takes ~0.8 s and peaks under 1 GB for the process tree. Batching (a batch of 50 router tests passed 2.5 GB) and code splitting (rejects export * from a package across chunks) were measured and rejected. The closure counts imports before tree-shaking: against main's 2026-12-02 cached graph it loses no edge and adds 8%. A failed build prints esbuild's errors; the ledger records failures as unknown.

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

- [test:changed selects about 700 files](../../code-quality/2026-12-01-test-changed-selects-700-files-for-narrow-changes.md)
- [ledger bookkeeping times out](2026-11-17-selected-tests-pass-but-ledger-bookkeeping-times-out.md)
