---
title: "Full-suite red: test/webapp/routes/chat/send-target.exact-committed.test.ts"
workstream: agent-work-idle
area: beebox
priority: important
filed-by: agent
discovered-by: agent
discovered-in: worktree-agent-work-idle — the hourly full-suite run on main
resolution: implemented
---

**Closed (implemented, 2026-11-24):** Caused by d4136ce89: a fresh chat is now promoted at id assignment, so the exact target is admitted from the init frame. Test updated to the intended timing; chat route tests 129/129.

The hourly batched full-suite run (`schedules/full-suite/`) went red on `main` at
`49d29b74`. Bisecting the landings since the last tested
commit (`cabb4054`) over first-parent `main` blames one landing:

- **Landing:** `49d29b74` — Merge branch 'worktree-agent-work-idle'
- **Workstream:** agent-work-idle
- **Failing file:** `test/webapp/routes/chat/send-target.exact-committed.test.ts`

Each file failed in the batched run and failed again on an isolated re-run, so
it is not a flake by the ledger's definition. Nothing has been fixed; this is a
report.

```
not ok 1380 - test/webapp/routes/chat/send-target.exact-committed.test.ts # time=7591.117ms
  ---
  stdio: inherit
  cwd: ~/.cache/beebox/tmp/full-suite-H6OLdN/checkout/beebox
  externalID: test/webapp/routes/chat/send-target.exact-committed.test.ts
  command: ~/.nvm/versions/node/v24.18.0/bin/node
  args:
    - --import=file://~/.cache/beebox/tmp/full-suite-H6OLdN/checkout/node_modules/@tapjs/mock/dist/esm/import.mjs
    - --enable-source-maps
    - --import=file://~/.cache/beebox/tmp/full-suite-H6OLdN/checkout/node_modules/@tapjs/processinfo/dist/esm/import.mjs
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
    - ~/.cache/beebox/tmp/full-suite-H6OLdN/checkout/beebox/test/webapp/routes/chat/send-target.exact-committed.test.ts
  jobId: 5
  exitCode: 1
  signal: null
  ...

# Subtest: test/webapp/routes/chat/strip-routes.test.ts
    # Subtest: a request without the agent bearer is forbidden
        ok 1 - (unnamed test)
        1..1
    ok 1 - a request without the agent bearer is forbidden # time=2613.614ms
    
    # Subtest: a session that is not live gets 404 no-session
        ok 1 - (unnamed test)
        1..1
    ok 2 - a session that is not live gets 404 no-session # time=487.438ms
    
    # Subtest: set, then clear, changes the session feature and broadcasts it
        ok 1 - (unnamed test)
        ok 2 - (unnamed test)
```

Reproduce at the blamed landing:

```bash
git log -1 49d29b74
pnpm --dir beebox exec tap test/webapp/routes/chat/send-target.exact-committed.test.ts
```
