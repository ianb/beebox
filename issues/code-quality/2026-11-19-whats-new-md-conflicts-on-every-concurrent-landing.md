---
title: "beebox/docs/box/whats-new.md conflicts when two branches add entries on the same day"
workstream: unattached
area: beebox
labels: [finish, merge]
filed-by: agent
discovered-in: worktree-retrospective — retrospective 20261119-010700
---

`bin/finish-preflight` merges `main` and resolves a conflict only when every
conflicted path has a content rule and each rule accepts the merge (`CONTENT_RULES` in `bin/finish-preflight-merge.ts`:
`context-history.yaml` and `migrations.ts`). `beebox/docs/box/whats-new.md`
has no rule. Each user-facing branch adds one dated line under the intro,
newest first, so two branches landed on the same day touch adjacent lines and
the merge stops on a conflict that is always "keep both lines".

Evidence (coding-feedback entries):

- `ambient-callouts-only/20261118T224441Z-landed.md` — merge conflicted on
  whats-new.md; the commit hook then ran a full typecheck in the background.
- `card-source-chips/20261118T222816Z-landed.md` — merge conflicted in
  whats-new.md (adjacent entries), resolved by keeping both.

A rule in the style of `mergeLedger` would do it: when both sides kept every
base line and only added `- YYYY-MM-DD **Kind**: …` lines, emit the union sorted
newest first. An edited or removed line stays a person's call.

## 2026-11-22 re-encounter

Two more landings stopped on the same conflict:
`code-file-card/20261119T174018Z-landed.md` (resolved by keeping both lines;
it also suggests one file per entry or a merge driver) and
`canvas-brushes/20261120T013255Z-landed.md` (both sides prepended a line).

## 2026-11-25 re-encounter

Two more: `canvas-brushes/20261125T062330Z-landed.md` (two new top lines,
kept both; asks for a per-line file) and
`chat-turn-speed/20261122T224322Z-landed.md` (the conflict arrived during
preflight; main moved again during a 24-minute `test:changed`, forcing a second
merge and re-land).

## 2026-12-07 re-encounter

Two more landings stopped on a top-of-list conflict in whats-new.md, each
resolved by keeping both lines: `canvas-brushes/20261207T044026Z-landed.md`
and `dictation-keys/20261207T052843Z-landed.md`.

## 2026-12-22 re-encounter

Four finish runs in three workstreams hit the conflict on 2026-12-21, and the
runs handled it differently. Two stopped as BLOCKED and needed a new dispatch
(`claude-5-6-models/20261222T040850Z-landed.md`,
`claude-5-6-models/20261222T041324Z-landed.md`). Two kept both sides by hand
(`auth-store-per-box-users/20261222T045846Z-landed.md`, and the finish of
`figure-point-select`).

`.claude/agents/finish.md` step 1 now tells the finisher to keep every added
line and continue when this file is the only conflict. The rule in
`CONTENT_RULES` is still wanted. It removes the hand edit and the second
preflight run. It also covers a merge where `doc-graph.md` conflicts too:
`resolveConflicts` leaves both unresolved today, because one path has no rule. One entry
suggests `merge=union`; the header of `bin/finish-preflight-merge.ts` says why
that driver was rejected for the other append-only files.

## 2026-12-28 re-encounter

Three more landings: `bug-burn-down/20261227T035105Z-landed.md` (main moved
twice, a conflict each time, once together with `doc-graph.md`),
`recipe-table-refinements/20261227T034248Z-landed.md` (the retry conflicted in
both files) and `research-pi-roam/20261226T115417Z-landed.md` (asks for the rule
per file: one conflict without a rule left `context-history.yaml` unresolved,
although that file has one).

`.claude/agents/finish.md` step 1 now also covers `whats-new.md` together with
`doc-graph.md`. The content rules could also run when another file stays
conflicted, so that a person gets only the files that need judgment. The
generated `doc-graph.md` must still wait until its inputs are resolved.
