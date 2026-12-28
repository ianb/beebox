---
title: "Select tests by how likely each is to fail: a smoke run and a complete run"
workstream: unattached
needs: [design]
area: beebox
labels: [tests]
discovered-by: Ian
---

Test selection today asks one question: does the diff implicate this test
(`bin/test-select.ts`, `pnpm test:changed`). Every implicated test runs every
time, so an edit to a widely imported module selects about half the suite and
takes about 10 minutes. Most of those tests have never failed.

Proposal from the boxholder: also weigh each test by how likely it is to fail.
A test that fails seldom still runs sometimes, but not on every selection. That
gives two runs:

- **Smoke:** the implicated tests that are likely to fail, plus a sample of the
  unlikely ones. Fast; the default while iterating.
- **Complete:** every implicated test, or the whole suite. Run less often.

## What exists to build on

- The test ledger (`.git/beebox-test-ledger.jsonl`) records each run's files,
  results and times. `test:changed` already reads it for the time estimate.
- [Failure history](../../research/test-value/failure-history.md) analyzed the
  ledger per file: which files have failed, how often, and what a failure
  meant.
- [Removing tests that never earn their keep](2026-10-08-remove-tests-that-never-earn-their-keep.md)
  uses the same evidence to delete tests. This issue keeps them and runs them
  less often.

## To design

- The likelihood score: past failure rate alone, or also file churn, test age,
  and distance from the diff. A new test has no history and should count as
  likely.
- The sampling rule for unlikely tests, so each still runs at a known minimum
  rate. The run must print what it skipped and why.
- Where the complete run happens: the scheduled full suite already runs on
  `main`. Whether a branch needs one before landing, given that
  [testing.md](../../beebox/docs/testing.md) records why there is no full run
  at merge.
- Flaky tests have a high failure rate for the wrong reason. They must not
  crowd the smoke run.
- A skipped test that would have failed is found later by the complete run.
  The bisect that names the landing must still work.

## 2026-12-28: what the wide selections cost

Entries from four workstreams in three days report long runs for narrow edits:

| Edit | Selected | Time | Entry |
|---|---|---|---|
| one new field in `core/box/config.ts` | 765 | stopped at a 7 min limit | `agent-a8734ac3d846c73a5/20261225T191349Z-review-adjudicated.md` |
| recipe plugin view and body model | 768 | 24 min | `recipe-table-refinements/20261227T033905Z-landed.md` |
| `prompts.ts`, `static-file-path.ts` | 252 | 869 s | `wake-word-frontend/20261227T033243Z-landed.md` |
| box config, credential env, webpage schema | 993 | 838 s | `bug-burn-down/20261228T051749Z-landed.md` |

The counts and causes are the sessions' own; `node --import tsx bin/test-select.ts --why`
was not rerun. Three entries ask for narrower import seams instead: the plugin registry,
`STATIC_FILE_PATH` with the chat prompts, and the box config. An earlier issue
did that for the docs generator and kept the rule for the schema registry
([closed](../closed/code-quality/2026-12-01-test-changed-selects-700-files-for-narrow-changes.md)).
