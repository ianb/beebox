---
title: "A weekly duplicate-list scan that reports only new drift"
workstream: mirrors-cleanup
area: dev
labels: [schedules, duplication]
filed-by: agent
discovered-by: Ian
discovered-in: main session — evaluating PostHog's Coherence
resolution: implemented
---

**Closed (implemented, 2026-12-05):** Resolved on worktree-mirrors-cleanup (9fbd58625..677d15f6e); cross-model review fixes in 042708101 and 40abf9972.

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

## Decisions (2026-12-05)

Implemented as `schedules/mirrors-sweep/`.

- **How it runs.** `npm exec` at a pinned `@posthog/coherence@1.15.1`, outside
  the workspace, in a throwaway `--no-checkout` clone (the tool writes a
  `.coherence/` cache into the repository it scans). As a workspace dependency
  its optional dependencies (pyright, a TypeScript language server, TypeScript
  5.9) would be hoisted into every install, and the root lockfile change would
  deploy. Only `typescript@5.9.3`, which the mirror reading needs, is added.
  Install scripts, telemetry, and update checks are off.
- **Version.** 1.15.1 is the newest release at least 7 days old. It has the
  hand-list groups, but not the `restatements` (values copied across files)
  or `migrations` sections that the 1.18.0 trial printed. A bump is a manual
  edit of `COHERENCE_VERSION` plus deleting the baseline; see `run.ts`.
- **Noise.** A baseline of group keys in the store (the knip-sweep shape),
  rewritten every run, so a declined group is news once. Coherence's own
  silencing needs `## mirrors` declarations in spec files, which this repo
  does not have. 1.15.1 has no cutoff settings beyond `--limit`/`--all`, so the
  default cutoff (3 shared names, score 20) stands, and `prompt.md` tells the
  agent which groups are noise.
- The `--force` rehearsal on 2026-12-05 recorded a baseline of 178 groups.
