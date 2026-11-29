---
title: "In a box, one agent's commit can sweep in files another live agent is editing"
workstream: unattached
area: beebox
labels: [production, agents]
filed-by: agent
discovered-by: agent
discovered-in: production box field report (2026-11-29)
---

A production box ran a chat agent and two background agents in one checkout. One agent committed its notes, partly with `git add` of a directory. The commit took another agent's unfinished code and recorded it under an unrelated message. Nothing warned that the commit included files another live agent was editing.

The dev repo has answers for its own agents (one agent commits, others return paths; pre-commit checks read staged content only). A box agent has none of that. Earlier closed issues covered the commit race and pre-commit reads of the working tree: [parallel agent commit race](../closed/bugs/2026-07-06-parallel-agent-git-commit-race.md), [pre-commit checks read the working tree](../closed/code-quality/2026-10-10-pre-commit-checks-read-the-working-tree.md). Neither covers a correct, serialized commit that includes the wrong files.

Possible answers: guidance that a box agent stages named paths only; a commit check that lists staged files last modified by another running agent; or per-agent working copies.

Related: [a deploy that strands an agent's edit](2026-11-29-stranded-edit-after-a-deploy-ends-a-background-agent.md).
