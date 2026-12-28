---
title: "Full-suite red: test/core/browser/card-shot/run.e2e.test.ts"
workstream: bug-burn-down
area: beebox
priority: important
filed-by: agent
discovered-by: agent
discovered-in: worktree-child-env-allowlist — the hourly full-suite run on main
resolution: implemented
---

**Closed (implemented, 2026-12-28):** The nightly run on `main` at `085e9f042` (2026-12-28) passed this file in 9.4 s with the display asleep. The Mac's power log shows the display off from 01:41, turned on at 02:33:03 by the `caffeinate` that the test starts, and the captures finishing by 02:33:11. Before the fix, all 14 runs with the display off the whole time failed.

The hourly batched full-suite run (`schedules/full-suite/`) went red on `main` at
`5ba73ccf`. Bisecting the landings since the last tested
commit (`edb2fed8`) over first-parent `main` blames one landing:

- **Landing:** `5ba73ccf` — Merge branch 'worktree-child-env-allowlist'
- **Workstream:** child-env-allowlist
- **Failing file:** `test/core/browser/card-shot/run.e2e.test.ts`

Each file failed in the batched run and failed again on an isolated re-run, so
it is not a flake by the ledger's definition. Nothing has been fixed; this is a
report.

```
not ok 520 - test/core/browser/card-shot/run.e2e.test.ts # time=37647.376ms
  ---
  stdio: inherit
  cwd: /private/var/folders/r2/19qcwg5d05nd8xs3lzpfp58c0000gn/T/full-suite-oVX6lI/checkout/beebox
  externalID: test/core/browser/card-shot/run.e2e.test.ts
  command: ~/.nvm/versions/node/v24.18.0/bin/node
  args:
    - --import=file:///private/var/folders/r2/19qcwg5d05nd8xs3lzpfp58c0000gn/T/full-suite-oVX6lI/checkout/node_modules/@tapjs/mock/dist/esm/import.mjs
    - --enable-source-maps
    - --import=file:///private/var/folders/r2/19qcwg5d05nd8xs3lzpfp58c0000gn/T/full-suite-oVX6lI/checkout/node_modules/@tapjs/processinfo/dist/esm/import.mjs
    - --disable-warning=DEP0040
    - --import=tsx
    - --import=./test/helpers/isolate-user-home.ts
    - --import=@ianbicking/tap-check/tap
    - --import=./src/frontend/test/helpers/react-compiler-register.ts
    - --import=./test/helpers/isolate-secret-store.ts
    - --import=./test/helpers/isolate-auth-file.ts
    - --import=./test/helpers/isolate-origin-id.ts
    - --import=./test/helpers/isolate-codex-home.ts
    - --import=./test/helpers/quiet-chat-session-log.ts
    - /private/var/folders/r2/19qcwg5d05nd8xs3lzpfp58c0000gn/T/full-suite-oVX6lI/checkout/beebox/test/core/browser/card-shot/run.e2e.test.ts
  jobId: 4
  exitCode: 1
  signal: null
  ...

# Subtest: test/core/browser/card-shot/run.test.ts
    # Subtest: a card is named by /views/<path> or /chat?card=<path> on this box only
        ok 1 - (unnamed test)
        1..1
    ok 1 - a card is named by /views/<path> or /chat?card=<path> on this box only # time=1.661ms
    
    # Subtest: a card taller than its panel: grow, measure, capture, restore
        ok 1 - (unnamed test)
        ok 2 - (unnamed test)
        1..2
    ok 2 - a card taller than its panel: grow, measure, capture, restore # time=6.801ms
    
    # Subtest: a page with no card says how to open one
        ok 1 - (unnamed test)
```

Reproduce at the blamed landing:

```bash
git log -1 5ba73ccf
pnpm --dir beebox exec tap test/core/browser/card-shot/run.e2e.test.ts
```

## Note 2026-11-08 (child-env-allowlist follow-up)

Not resolved. Leave open.

- The hourly full-suite run failed `card-shot/run.e2e.test.ts` twice (runs 20261108-140134 and 20261108-160652) at the screenshot step: "Failed to read: Resource temporarily unavailable (os error 35)". One isolated re-run failed with "agent-browser did not finish within 120 s".
- It does not reproduce after 5ba73ccf. It passes in the worktree, under a stripped launchd-like env (`env -i` with the com.beebox.schedules PATH), in a fresh detached checkout under `$TMPDIR` with a clean pnpm install and pretest, and as a one-off launchd job (`launchctl submit`).
- Suspected change: b5dbd6b23 (browser host spawned with `agentAllowlistEnv` instead of `process.env`). It changes the host process env only by adding `BBX_SPAWN_PROFILE=agent` and dropping non-allowlisted names. agent-browser's own env (`dashboardEnv`) is unchanged (built from HOME and PATH, both kept).
- 16 agent-browser/Chrome processes were left running on the machine at the time. Unconfirmed whether they matter.
- The same alerts also count `test/services/codex-sdk-session.boundary.test.ts`. It fails from c1aeab168 (`native-store.ts` now imports `codex-history-server.js`), not from this workstream.
- Commit ed6a83a3c shortens the fixture's loading delay to 300 ms (test time ~12 s to ~4 s). It is not a fix for this failure. The next hourly run shows whether card-shot is still red.

## Note 2026-11-11

`card-shot/run.e2e.test.ts` passes in isolation on main at 9e412427b, and `bin/schedules list` reports the last hourly full-suite run clean. Likely stale; close once the next runs stay green.

## Note 2026-11-11 (test-quiet, reopened)

Closed earlier today as not reproducible; that was wrong. In worktree-test-quiet (no browser code changed) `card-shot/run.e2e.test.ts` passed in one full run, then failed in the next two full runs and once run alone, each time at the screenshot step: "✗ Failed to read: Resource temporarily unavailable (os error 35) (the command reached the daemon but no response came back ...)". No agent-browser or Chrome processes were left running afterwards. The hourly runs since 20261110-111416 only happened to pass it. The 2026-11-09 report of the same failure (`issues/closed/bugs/2026-11-09-full-suite-red-box-feedback-bugs-6100813f.md`) stays closed as a duplicate of this one.

## Note 2026-11-24 (agent-work-idle)

The hourly run went red again on this file at `2fd78f4c` and bisect blamed the agent-work-idle landing, which changes no browser code ([closed report](2026-11-24-full-suite-red-agent-work-idle-2fd78f4c.md), closed as superseded by this issue). Isolated re-run in that worktree failed the same way: the screenshot step got "Failed to read: Resource temporarily unavailable (os error 35)". The same file also failed in that worktree's change-selected run before the merge. The bisect blames whichever landing came last; the failure is intermittent and environmental.

## Note 2026-12-26

Still failing on `main`. The test ledger, full runs on a detached checkout:

| Dates | Runs | Failed |
|---|---|---|
| 2026-11-24 to 11-30 | 42 | 22 |
| 2026-12-01 to 12-17 | 41 | 18 |
| 2026-12-18 to 12-26 | 13 | 11 |

Failing runs take 34 to 40 s. Passing runs mostly take 5 to 12 s. One run by
hand on 2026-12-26 passed in 35 s, with the load average between 80 and 130, so
high load does not always make it fail. The first 2026-11-11 note ("Likely
stale") is wrong, and the landing in the title is not the cause.

Not tried: `beebox/package.json` pins agent-browser 0.39.2, while `bin/browse`
uses 0.41.0. Run this file about ten times on each version. If the newer one
does not fail, the fix is the upgrade.

## Note 2026-12-26, second pass

Cause found: the display was asleep. A capture then gets no frame, and
agent-browser's client gives up after 30 s with "os error 35".
[The browse screenshot issue](2026-09-20-browse-screenshot-hangs-while-snapshot-works.md)
has the mechanism.

The test ledger was compared with the Mac's display log for 2026-12-19 to 12-26:

| Display in the 40 minutes before the run ended | Passed | Failed |
|---|---|---|
| Off the whole time | 0 | 14 |
| On the whole time | 4 | 0 |
| Both | 10 | 4 |

Load does not explain it: a run passed at a load average above 80. The
agent-browser version does not either; 0.41.0 stalls the same way.

The test now turns the display on and keeps it on while it runs, as `bin/tour`
does. It passes with the display on. It has not yet run with the display asleep;
the next nightly run settles that.
