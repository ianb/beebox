# Knowledge audit

A light check of what an agent learns from dapple's docs, modelled on Bee
Box's knowledge audits. A fresh agent (Claude Code in print mode) is put in
a project that has `@ianb/dapple` installed (the files the package ships,
copied into `node_modules`) and is told about it only by one of the two
suggested entries in [for-agents/](../../../for-agents/README.md): the
paragraph in `AGENTS.md`, or the skill. It has read-only tools and is asked
a question or given a small task in a person's words ("in one of this
project's drawings, how do I…"). The owner, 13 December 2026: "we really
ARE testing that agents can learn the structure and find the right ideas,
given an AGENTS.md that points to dapple". The audit records which files it read and
what it said it was looking for, and checks the answer.

    node test/docs/knowledge-audit/audit.mjs <dapple checkout> <model> <agents|skill> [filter]

`<model>` is a Claude Code model name (`haiku`, `sonnet`). `filter` is part
of an id, or a level (`find`, `know`, `write`). A report goes to
`reports/` (ignored by git). It costs model calls and takes a few minutes;
it is not part of `pnpm test`.

- `audits.json`: each entry has a `prompt`, `expect` (patterns the answer
  must contain), optional `forbid`, and `typecheck: true` for a task whose
  answer is a sketch to run through the sketch type check.
- Read the report, not only the pass count: `reads` and `looking` show
  where the docs sent the agent, and a pass that took eleven reads is a
  finding about the layout.
- When an audit fails, prefer fixing the docs over weakening the audit.
- The `Looking for:` line is in the audit's brief on purpose. The owner
  wanted it for studies, "for pushback against the docs themselves", not as
  standing practice (13 December 2026).

## Runs

| Date | Docs at | Entry | Model | Pass | File reads | Read start.md | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 2026-12-13 | `6bc9c29` | none (told it uses dapple, given the checkout) | sonnet | 11 of 11 | 48 | | First harness; not a fair entry. |
| 2026-12-13 | `6bc9c29` | none | haiku | 10 of 11 | 59 | | The written sketch failed the type check. |
| 2026-12-13 | `22df156` | AGENTS.md paragraph | sonnet | 11 of 11 | 24 | 9 of 11 | |
| 2026-12-13 | `22df156` | AGENTS.md paragraph | haiku | 11 of 11 | 32 | 8 of 11 | |
| 2026-12-13 | `22df156` | skill | sonnet | 11 of 11 | 44 | 4 of 11 | The skill was never invoked as a skill; its file was found by searching in 6 of 11. |
| 2026-12-13 | `22df156` | skill | haiku | 11 of 11 | 40 | 2 of 11 | Never invoked or read; answers came from searching `node_modules`. |
| 2026-12-14 | `203ffd0` (after the vocabulary renames) | AGENTS.md paragraph | sonnet | 11 of 11 | 23 | 10 of 11 | |
| 2026-12-14 | `203ffd0` | AGENTS.md paragraph | haiku | 11 of 11 | 35 | 8 of 11 | |
| 2026-12-14 | `c5a3a72` + the entry paragraph restored (declared inputs, figure directories, the new first read) | AGENTS.md paragraph | sonnet | 12 of 12 | 30 | 12 of 12 | One audit added since the earlier rows. |
| 2026-12-14 | same | AGENTS.md paragraph | haiku | 12 of 12 | 55 | 10 of 12 | |
| 2026-12-14 | `97017f8` (after `accepts`, pointer `"up"` and SVG coverage) | AGENTS.md paragraph | sonnet | 12 of 12 | 30 | not counted | |
| 2026-12-14 | `97017f8` | AGENTS.md paragraph | haiku | 12 of 12 | 48 | not counted | |
| 2026-12-14 | the 8,000-character first read around the pinwheel example | AGENTS.md paragraph | sonnet | 12 of 12 | 31 | not counted | |
| 2026-12-14 | same | AGENTS.md paragraph | haiku | 12 of 12 | 47 | not counted | |

Two things this run taught. Rewritten for the new vocabulary, the entry
paragraph had turned into a list of procedure and lost its two working
parts (that this project's drawings are dapple figures, and to open a
feature's topic before using it); it is restored as a short pointer. And
the harness itself misled for a while: with its test project inside a
scratch worktree under a temp path, agents did not have the project's
CLAUDE.md in context and went searching (about 70 reads, start.md opened
in 1 to 6 of 12). The project now lives under `~/.cache/dapple-knowledge-audit/`.

In print mode the model did not invoke the skill by itself, so these runs
do not show whether the skill triggers in an interactive session. The
paragraph is always in context and is the measured route.

The owner, 13 December 2026: "knowledge audits don't have to be adversarial
or a huge deal. It's okay if the docs are good enough! We don't have to A/B
test a bunch of stuff if the docs work as is!" So this is a check that the
docs still work after a change, not a contest: run it after a large change
to the docs, read where the agent went, and fix what it tripped on.
