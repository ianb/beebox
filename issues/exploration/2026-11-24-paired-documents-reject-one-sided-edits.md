---
title: "Paired documents: reject a commit that changes one side of a pair and not the other"
workstream: unattached
area: beebox
labels: [cards, connectors, git]
filed-by: agent
discovered-by: Ian
discovered-in: main session — boxholder idea, "a little speculative"
---

A box can hold documents that must stay consistent with each other. One
example is a Google Doc synced as a card, plus a local doc or a set of local
docs that restate, extend, or depend on it. Nothing in the box records that
relationship. An agent can edit one side and leave the other side out of date,
and nobody sees the drift until someone reads both.

## The idea

- **Declare a pair.** Some record says that document A and documents B, C go
  together. It could be a field on the cards, or a separate list of pairs.
- **Refuse one-sided commits.** When a commit changes one side of a pair and
  not the other, the commit fails.
- **Allow a one-sided edit only when the agent says so.** A commit trailer
  (for example `One-Sided: <path> — <reason>`) lets the commit through. The
  agent must make a positive statement that the edit applies to one side only.
  It cannot get past the check by doing nothing.
- **Show connector drift.** A connector (Drive sync, for example) can update
  its file from upstream without an agent, so nothing updates the paired
  files. The box needs a visible sign that the pair is now out of step, and
  the sign stays until someone updates the other side or accepts the
  difference.

## Tensions

- **Hook point.** The box's git hook today is `pre-commit`
  (`bbx validate --pre-commit`, installed by
  `beebox/src/core/install-validation-hooks.ts`). A pre-commit hook cannot
  read the commit message, so a trailer check needs a `commit-msg` hook or a
  check inside the box's own commit path.
- **Commits the box makes.** Some commits are made by the box, not by an
  agent's `git commit`: connector syncs, card submissions
  (`beebox/src/core/cards/accept-submission.ts`, which already writes a
  `Created-By` trailer). These must either be exempt or produce the drift
  sign, not fail.
- **Granularity.** A pair can be whole files, or a section of one file against
  another file. Whole files are simple, but a small edit outside the shared
  content then also needs the trailer.
- **Noise.** If most edits are one-sided by nature (a typo fix in the local
  notes), the trailer becomes a habit and stops meaning anything. The check is
  useful only where a one-sided edit is rare.
- **Where the drift sign appears.** On each card of the pair, in box health,
  or as a question for the boxholder.

## Related

- [Connectors as plugins](../features/2026-10-15-connectors-as-plugins.md)
- [Duplicate Drive cards can overwrite upstream edits](../closed/bugs/2026-08-23-duplicate-drive-cards-can-overwrite-upstream-edits.md)
