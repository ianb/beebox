---
title: "bbx serve went unresponsive for ~4 minutes, then self-healed silently"
workstream: bug-burn-down
area: beebox
filed-by: agent
discovered-in: worktree-integration-tests — field-test operator prototype (Priya, activity 2)
labels: [field-test-findings, code-error]
priority: backlog
resolution: wontfix
---

**Closed (wontfix, 2026-12-26):** Not reproducible: no recorded recurrence since 2026-08-09, which meets the condition set on 2026-10-30. The first occurrence stays unexplained.

> **Naming note (2026-10-18):** doctests (`*.doctest.md`) are now `.test.ts` files with `t.check`, in the same directory under the same base name, and `agent-doctest` is now `tap-check/` (`@ianbicking/tap-check`). See `beebox/docs/implemented-plans/retire-doctest.md`.

> `reconfirm?` checked 2026-09-05: still live. Nothing since the 2026-08-18 checkpoint touched `bulk-upload.ts`, `bulk-upload/worker.ts`, `git.ts`, or `git-lock.ts`. The remaining suspects (git-index contention vs. a tab hang) need what the checkpoint already named: a credentialed identity driving bulk upload concurrently with a chat turn under `node --cpu-prof` plus a heartbeat curl.

> **Checked 2026-08-18 — still live, and today's git-lock work argues *against*
> this issue's leading hypothesis.** Tagged `reconfirm`; removed.
>
> `0a9b0be5` (today) takes the box git lock in every index mutator, replacing
> the old best-effort single 2s retry — which is exactly hypothesis (a), index
> contention between a chat-turn commit and `stageAndCommitPaths`. It is gated
> by a 5-writer race test (`test/lib/git-concurrent-commit.doctest.md` (moved to `beebox/test/lib/git.concurrent-commit.test.ts`)).
>
> **That fix probably does not explain the freeze**, though it fixes a real
> correctness bug (dropped commits). `src/lib/git-lock.ts` states its design
> goal outright — the lock "can never wedge a box": on expiry it logs loudly and
> proceeds unserialized rather than blocking. A mechanism that deliberately
> refuses to block is a poor candidate for a multi-minute stall, so hypothesis
> (a) looks weaker after this landed, not stronger.
>
> Hypothesis (b) — server hang versus tab hang — remains completely
> unexercised, and it is now the more likely one.
>
> **This needs a credentialed human step, as the issue already anticipated.**
> Reproducing it wants a boxholder-authorized test identity to drive the
> bulk-upload panel concurrently with a real chat turn, plus `node --cpu-prof`
> on the server and a parallel curl heartbeat to tell "server dead" from "tab
> dead". A test identity was deliberately not minted for this investigation.

During the field-test prototype, the served app stopped responding entirely:
no clicks landed, and two successive page navigations each hung for ~2 minutes
before timing out with no response. On the third attempt the app loaded
normally with all state intact — no error shown, no reconnect notice, no trace
in the UI that anything happened.

Context: standalone `bbx serve <box> --port 3555` (fresh `bbx init` box, dev
build), immediately after rapid navigation between the three card views
(chat side panel → browse page → full card view) and keyboard scroll attempts.
A real chat-agent turn had completed a minute or two earlier.

Low information — filed so the symptom is on record. Worth checking when it
recurs: whether the Node process was blocked (event-loop stall — a sync FS
walk? search-index rebuild? git operation on the box?), whether it correlates
with the chat session pool, and whether anything landed in the box's
`.beebox/` logs. The field-test harness (agent-field-tests plan) will
surface this class of stall as a harness event if it recurs in runs.

Note: a stall long enough would starve the WS ping/pong watchdog
(`server-box-scope.ts` `keepAlive: pingMs 30s / pongWaitMs 5s`) and close live
sockets — which made this a suspect for the (now-fixed-by-watchdog)
[chat-status-lies-after-completion](2026-08-08-chat-status-lies-after-completion.md)
finding, same environment.

## Recurrence (2026-08-09, field-test run 2)

Reproduced during `upload-photos` (run
`onboarding-first-days-2026-08-09T18-10-43`): browse commands that normally
take a second timed out at 2–5 minutes, three times; each page reload
restored responsiveness briefly. The operator noted the seizures happened
"generally right after I opened the upload panel" — correlation observed
more than once, not proven causal. First concrete lead: profile the
bulk-upload overlay's open path (and whatever `browse`-route work it
triggers) against the candidate stall sites below.

## Investigation (2026-08-10) — candidates exonerated, suspicion moved

Served a copy of run 2's actual box and drove every candidate below hard
(5,700+ requests over ~6 min with a 500ms stall detector): **no stall
reproduced**, and code reading confirms all the listed request-path
candidates are async / bounded-concurrency (`fs.promises`, `mapInBatches`,
`simple-git` async spawns; the `execSync("which bbx")` is unreachable from
read routes). Consider `landmarks.list`, `navStatus`, `status.browse`,
`status.activity`/`getLog`, and the wakeup `execSync` **exonerated**.

Not exercised, still suspect: the bulk-upload create→register→upload→
finalize→git-commit path (`src/webapp/routes/bulk-upload.ts` (moved to `beebox/src/webapp/routes/bulk-upload/register.ts`),
`src/core/bulk-upload/worker.ts` (moved to `beebox/src/core/bulk-upload/worker/core.ts`)) — needs a cookie-authenticated local user
the browse key doesn't grant, and minting one needs `--agent-confirmed`
(correctly not done unilaterally). Nothing sync-CPU-heavy found by reading.

Reframed hypotheses, from the original transcript: every freeze coincided
with a long-running chat turn, and a page reload always restored
responsiveness with state intact. So either (a) git-index contention
between the chat turn's commits and the upload worker's
`stageAndCommitPaths` (`withIndexLockRetry` in `src/lib/git.ts` (moved to `beebox/src/lib/git/core/operations.ts`) retries
once after 2s — check whether real contention cascades), or (b) the
"freeze" is partly a FRONTEND/tab hang, not the server at all — total
non-response to snapshot/screenshot with reload-fixes-it fits a blocked
page as well as a blocked server. Next repro attempt should watch both:
`node --cpu-prof` on the server AND a parallel curl heartbeat that
distinguishes "server dead" from "this tab dead", while a real chat turn
runs concurrently with upload-panel use (needs a boxholder-authorized test
identity for the upload half).

## Research (2026-08-09)

Candidate request-path stall sites collected while investigating the stuck
chat status (flagged by code reading, none traced end-to-end or measured —
that's the next step when this recurs):

- `src/webapp/trpc/routers/landmarks.ts` (moved to `beebox/src/webapp/trpc/routers/landmarks/router.ts`) — `landmarks.list` runs a full-box
  `glob("**/*.landmark.card")` on every call, no caching; rapid navigation to
  the landmarks page re-walks the tree each time.
- `src/core/nav-counts.ts` — `fs.readdir(dir, { recursive: true })` (async
  but a full recursive box walk) backs `navStatus`, "the one query every page
  mounts" — fires on every page load.
- `src/webapp/trpc/routers/status.ts` (`browse`) — per-directory recursive
  `readdir` for attachment counts; potentially O(dirs) recursive walks per
  single call.
- `src/webapp/trpc/routers/status.ts` (`activity`) + `src/lib/git.ts` (moved to `beebox/src/lib/git/core/operations.ts`)
  `getLog` — git-log on the request path; check whether it shells out
  synchronously.
- `src/core/commands/wakeup.ts` — `execSync("which bbx", ...)`, a synchronous
  subprocess spawn; check reachability from any route handler.

Re-reviewed 2026-10-30: no recurrence since 2026-08-09, and the web upload panel the second run correlated with no longer exists. Consider closing as not reproducible if it does not recur.

**2026-12-26:** The bulk-upload suspect is gone. The web upload panel was
removed earlier, and the server side was removed in `815131280` (2026-12-23), so
`bulk-upload.ts` and `bulk-upload/worker` no longer exist and the reproduction
steps above cannot be run. The first occurrence (2026-08-08) did not involve
bulk upload, so it stays unexplained. There is no recorded recurrence since
2026-08-09. This meets the 2026-10-30 condition for closing as not reproducible.
A new occurrence should be filed with a CPU profile of the server and a parallel
request that shows whether the server or the tab was stuck.
