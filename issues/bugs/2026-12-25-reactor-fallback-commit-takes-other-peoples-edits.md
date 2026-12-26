---
title: "The commit after an unattended job can take edits the job did not make"
workstream: unattached
area: beebox
labels: [git, reactor]
filed-by: agent
discovered-by: agent
discovered-in: worktree-fast-cheap-box — cross-model review of the whole branch, 2026-12-25
---

When a reactor batch ends, `ensureAgentCommitted`
(`beebox/src/core/agent/invoke/commit.ts`) looks for uncommitted work. It leaves
out untracked files that were there before the job, but counts every modified or
staged file as the job's, also one that was already modified before it started.

So if a person or a chat has an unfinished edit in a tracked file while a wakeup
runs, the job's agent is asked to commit everything, and if it does not, Bee Box
stages the whole box and commits it as "Reactor: agent work (fallback commit)".
No text is lost, but an unfinished edit is committed under the wrong name and
can be pushed.

A chat's own fallback commit does not do this: it commits only files it can show
the turn changed (`beebox/src/core/chat/session/run/leftovers.ts`).

A small first step: the baseline already holds the modified and staged files, so
leave out the ones that were there before and have not changed since. The
procedure engine's callers of the same function need the same look.

## 2026-12-26 note

The reported case is fixed for the reactor: an edit made before the job starts. `captureBaseline` records a hash of each changed tracked
file, and `ensureAgentCommitted` leaves out files that have not changed since. The
nudge names the job's files, and the fallback commits only those paths. A file that
a person and the job both changed is still committed whole.

Two parts remain. First, an edit a person makes while the job runs still counts as
the job's. The box can tell only when a file changed, not who changed it, so the fix
needs evidence of which files the agent wrote, as a chat's own fallback commit has.

Second, the procedure engine. It does not call `ensureAgentCommitted`. Its
own `ensureGitClean` (`beebox/src/core/procedure/engine/phase.ts`) stages the whole
box after a step and commits it as `[procedure] <step>`, so an unfinished edit still
goes in there. It takes no baseline. The engine's own run cards are also uncommitted
when a step starts, and that commit must keep them, so the same filter does not fit
as it is.
