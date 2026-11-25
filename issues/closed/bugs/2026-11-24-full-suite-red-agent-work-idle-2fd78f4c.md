---
title: "Full-suite red: test/core/browser/card-shot/run.e2e.test.ts"
workstream: agent-work-idle
area: beebox
priority: important
filed-by: agent
discovered-by: agent
discovered-in: worktree-agent-work-idle — the hourly full-suite run on main
resolution: superseded
---

**Closed (superseded, 2026-11-24):** Same intermittent agent-browser os error 35 failure as 2026-11-08-full-suite-red-child-env-allowlist-5ba73ccf; this landing changes no browser code. Evidence noted there.

The hourly batched full-suite run (`schedules/full-suite/`) went red on `main` at
`2fd78f4c`. Bisecting the landings since the last tested
commit (`0992b882`) over first-parent `main` blames one landing:

- **Landing:** `2fd78f4c` — Merge branch 'worktree-agent-work-idle'
- **Workstream:** agent-work-idle
- **Failing file:** `test/core/browser/card-shot/run.e2e.test.ts`

Each file failed in the batched run and failed again on an isolated re-run, so
it is not a flake by the ledger's definition. Nothing has been fixed; this is a
report.

```
not ok 604 - test/core/browser/card-shot/run.e2e.test.ts # time=36023.532ms
  ---
  stdio: inherit
  cwd: ~/.cache/beebox/tmp/full-suite-ISktwA/checkout/beebox
  externalID: test/core/browser/card-shot/run.e2e.test.ts
  command: ~/.nvm/versions/node/v24.18.0/bin/node
  args:
    - --import=file://~/.cache/beebox/tmp/full-suite-ISktwA/checkout/node_modules/@tapjs/mock/dist/esm/import.mjs
    - --enable-source-maps
    - --import=file://~/.cache/beebox/tmp/full-suite-ISktwA/checkout/node_modules/@tapjs/processinfo/dist/esm/import.mjs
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
    - ~/.cache/beebox/tmp/full-suite-ISktwA/checkout/beebox/test/core/browser/card-shot/run.e2e.test.ts
  jobId: 0
  exitCode: 1
  signal: null
  ...

# Subtest: test/core/browser/card-shot/run.test.ts
    # Subtest: a card is named by /views/<path> or /chat?card=<path> on this box only
        ok 1 - (unnamed test)
        1..1
    ok 1 - a card is named by /views/<path> or /chat?card=<path> on this box only # time=1.692ms
    
    # Subtest: a card taller than its panel: grow, measure, capture, restore
        ok 1 - (unnamed test)
        ok 2 - (unnamed test)
        1..2
    ok 2 - a card taller than its panel: grow, measure, capture, restore # time=8.882ms
    
    # Subtest: a page with no card says how to open one
        ok 1 - (unnamed test)
```

Reproduce at the blamed landing:

```bash
git log -1 2fd78f4c
pnpm --dir beebox exec tap test/core/browser/card-shot/run.e2e.test.ts
```
