---
title: "A weekly duplicate-list scan that reports only new drift"
workstream: mirrors-cleanup
area: dev
labels: [schedules, duplication]
filed-by: agent
discovered-by: Ian
discovered-in: main session — evaluating PostHog's Coherence
---

PostHog's Coherence (`@posthog/coherence`, MIT) has a read-only analysis,
`coherence query mirrors`. It reads the repo from git at HEAD and reports:

- hand-kept lists that copy a type, an object's keys, or a folder's files;
- values copied across files, ranked first when the copies have drifted
  (git history shows a commit that changed one copy only);
- import migrations that new code reverses.

A trial run on this repo took about 20 s, needed no config, and found real
drift ([binary-file list](../bugs/2026-12-05-frontend-binary-list-drifted-from-asset-extensions.md),
[hand-copied lists](../code-quality/2026-12-05-hand-copied-lists-found-by-mirrors-scan.md)).
About 10–15% of the surfaced groups were actionable; the rest were noise, such
as exhaustive `switch` visitors.

Add it to the weekly schedules, on the model of `schedules/knip-sweep/`: a
run script compares the report with last week's baseline and briefs an agent
only on new findings. The agent fixes, files, or records each as deliberate.

## Tensions

- **How to run the tool.** As a pinned dev dependency (the 7-day
  `minimumReleaseAge` applies; the package publishes often), or with a pinned
  `npx` outside the workspace. Do not install its hooks or CI, and keep its
  telemetry off (`COHERENCE_TELEMETRY=0`).
- **Noise.** Declined findings must stay quiet. Either a baseline file or
  Coherence's own config for silenced groups.
- **Scope.** Only Mirrors. Its boundaries, specs, and refutation need spec
  files this repo does not have.
