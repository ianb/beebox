---
title: "Experiment: does review need the other model family, or only a separate reviewer?"
workstream: unattached
needs: [decision]
area: docs
labels: [review, process]
discovered-by: Ian
---

Root guidance requires a review from the other model family for anything
beyond a small bug fix, and the [cross-model skill](../../.claude/skills/cross-model/SKILL.md)
says "Other family only". The rule assumes that a different family finds
problems that a second agent of the driver's own family would miss. That has
not been measured here. The alternative explanation is that the value comes
from a fresh reviewer with no stake in the work, whatever its model.

The boxholder wants an experiment that separates the two.

## Experiment

Give the same review targets to two reviewers and compare the reviews:

- **Cross:** a reviewer from the other family, as today.
- **Same:** a fresh reviewer from the driver's family, with the same brief and
  the same material, and no access to the driver's conversation.

## To settle before running it

- **Targets.** Real plans and branch diffs from recent workstreams, enough of
  each to see a pattern. Include some where a defect is already known (found
  later by tests, a full-suite red, or the boxholder), so a miss can be counted.
- **Both directions.** Claude driver with Codex or Claude reviewer, and Codex
  driver with Claude or Codex reviewer. The answer may differ by direction.
- **Measures.** Per review: findings the driver accepted and acted on, findings
  rejected as wrong, known defects caught, and known defects missed. Count
  findings unique to one reviewer. Record cost and time.
- **Judging.** Who decides that a finding is valid. The driver adjudicates
  today and may favor one source; grade with the reviewer's identity hidden.
- **Capability, separately from family.** A weaker same-family reviewer and a
  stronger one are different conditions. Fix the tier per comparison.

## What each result would change

- Same-family review is as good: drop the "other family" requirement, which
  removes a second quota and a second tool from every workstream.
- Cross-family finds more: keep the rule and cite the numbers in the skill.
- Each finds different things: decide whether larger work gets both.
