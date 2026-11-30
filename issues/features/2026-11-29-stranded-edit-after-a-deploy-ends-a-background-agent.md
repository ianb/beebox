---
title: "A deployment that ends a background box agent leaves its half-finished edit unmarked"
workstream: unattached
area: beebox
labels: [production, agents]
filed-by: agent
discovered-by: agent
discovered-in: production box field report (2026-11-29)
---

On a production box, a deployment ended a background agent in the middle of a task. Its half-finished edit stayed uncommitted in the box's working tree. Nothing marked it as stranded. The chat agent noticed the stray change later and resumed the work.

Tension: a restart can stop an agent at any point, and the working tree is the only trace. A later agent cannot tell a stranded edit from another live agent's work in progress. Possible answers: a marker written at agent start and cleared at a clean end, so the next start finds "agent X stopped mid-task, files Y"; a note in the chat or the run history when a deploy stops a run with uncommitted changes; or a resume path for the interrupted run.

Related: [parallel agents in one working tree](2026-11-29-commit-sweeps-in-another-live-agents-unfinished-files.md).
