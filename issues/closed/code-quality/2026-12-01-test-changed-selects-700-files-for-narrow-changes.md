---
title: "test:changed selects about 700 test files for a narrow change to a widely imported module"
workstream: test-select-memory
needs: [decision]
area: beebox
labels: [testing, dev-tooling]
filed-by: agent
discovered-by: agent
discovered-in: worktree-retrospective — retrospective 20261201-022325
resolution: implemented
---

**Closed (implemented, 2026-12-05):** Docs chain: option 2 landed (plan chat-docs-bootstrap-injection); a command-docs change selects 56 tests instead of 239. Schema registry: the boxholder chose to keep the rule (option 1), 'keeping it is fine I guess'; a schema change still selects ~720 tests, the honest cost of every card-loading test evaluating every schema.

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

## Findings (2026-12-05)

Replaying the commits with the current selector and graph shows that the count
comes from real import fan-in through two aggregator modules. The `bin/lib`
spawner rule is not the cause.

| Diff | Selected | Largest reason |
| --- | --- | --- |
| `c6b886fc4` (`bbx figure diff`, 10 paths) | 719 | 714 import `beebox/src/schemas/figure.ts` |
| `930418362` (stills timeout, 2 paths) | 239 | 226 import `…/package-docs/bbx-commands-figure.ts` |
| `369676d5d` (knip sweep, 14 paths) | 366 | 302 import `beebox/src/webapp/views/compiler/sources.ts` |
| `cd0cb2b1b` (`bin/lib` only, 8 paths) | 49 | 46 `bin/` spawners via the shared `lib` unit |

- `beebox/src/schemas.ts` statically imports all 65 schemas, and every test
  that loads cards imports it. Each such test evaluates `figure.ts`, so a
  module-level error there would break all 714.
- The test server (`test/helpers/test-server.ts`) loads the app, which loads
  the chat session registry. `core/chat/session/run/start-run.ts` imports the
  docs generator (`docs-gen/generate/core.ts` → `box-docs.ts` →
  `package-docs/bbx-commands.ts`), which imports every command's docs. Every
  test that starts a test server reaches them, 226 tests in all.
- The `bin/lib` rule adds about 46 tests per change, not hundreds.

Since 2026-12-05 the graph counts imports before tree-shaking (issue
`2026-12-05-test-graph-build-uses-many-gigabytes`), which adds about 8% edges.
None of the drivers above changed.

## Options (for a decision)

1. **Keep the rule.** These edges are real runtime edges, and selection stays
   sound. The cost is about 10 minutes for a change to a schema or command
   doc.
2. **Break the fan-in in code.** If the docs generator reached a chat run
   through an injected provider, the test-server tests would stop reaching
   the command docs. A dynamic `import()` still counts as an edge, so the
   import has to leave the module graph. This keeps the rule sound, but it
   changes product code, one aggregator at a time.
3. **Treat aggregators as leaves.** A change to a module that a registry
   imports would select only tests that import it by another path, plus tests
   that name the registry. This is the largest cut (719 → roughly 10 for the
   figure diff). Its cost is a class of misses: an error at module load in one
   schema would pass `test:changed`, and only the hourly full suite on `main`
   would catch it.

Lean: option 2 for the docs chain, because most server tests never start a chat run,
and option 1 for the schema registry until the ledger shows a cost worth
option 3's misses.

## Outcome (2026-12-05)

The boxholder chose option 2 ("okay sure, 2"). It is done for the docs chain
(`beebox/docs/implemented-plans/chat-docs-bootstrap-injection.md`): the chat run takes its
docs step from the server, and a change to one command's docs selects 56 tests
instead of 239.

Still open: the schema registry. A change to `src/schemas/figure.ts` still
selects 722 tests. Option 2 does not fit it, because every card-loading test
really evaluates every schema. The remaining choice is option 1 (keep) or
option 3 (treat the registry as a leaf and accept misses).
