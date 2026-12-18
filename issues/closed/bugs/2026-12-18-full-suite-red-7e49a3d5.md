---
title: "Full-suite red: ../bin/test/lib/schedules-branch.test.ts"
workstream: unattached
area: beebox
priority: important
filed-by: agent
discovered-by: agent
resolution: implemented
---

**Closed (implemented, 2026-12-18):** The test still expected the briefing sentence "This is a replay of run `<id>`"; 7e49a3d5c dropped the word "run" there because the id now starts with "run-". The test now expects the current sentence. The other bin/test/lib/schedules-*.test.ts files pass.

The hourly batched full-suite run (`schedules/full-suite/`) went red on `main` at
`cfc091f9`. Bisecting the landings since the last tested
commit (`783f0cc2`) over first-parent `main` blames one landing:

- **Landing:** `7e49a3d5` — Schedule run ids start with "run-"
- **Workstream:** none (a direct commit to main)
- **Failing file:** `../bin/test/lib/schedules-branch.test.ts`

Each file failed in the batched run and failed again on an isolated re-run, so
it is not a flake by the ledger's definition. Nothing has been fixed; this is a
report.

```
not ok 29 - ../bin/test/lib/schedules-branch.test.ts # time=5135.957ms
  ---
  stdio: inherit
  cwd: ~/.cache/beebox/tmp/full-suite-hUvtU0/checkout/beebox
  externalID: ../bin/test/lib/schedules-branch.test.ts
  command: ~/.nvm/versions/node/v24.18.0/bin/node
  args:
    - --import=file://~/.cache/beebox/tmp/full-suite-hUvtU0/checkout/node_modules/@tapjs/mock/dist/esm/import.mjs
    - --enable-source-maps
    - --import=file://~/.cache/beebox/tmp/full-suite-hUvtU0/checkout/node_modules/@tapjs/processinfo/dist/esm/import.mjs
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
    - ~/.cache/beebox/tmp/full-suite-hUvtU0/checkout/bin/test/lib/schedules-branch.test.ts
  jobId: 4
  exitCode: 1
  signal: null
  ...

# Subtest: ../bin/test/lib/schedules-run-lookup.test.ts
    # Subtest: A run id is found in the schedule that ran it
        ok 1 - (unnamed test)
        1..1
    ok 1 - A run id is found in the schedule that ran it # time=24.881ms
    
    1..1
```

Reproduce at the blamed landing:

```bash
git log -1 7e49a3d5
pnpm --dir beebox exec tap ../bin/test/lib/schedules-branch.test.ts
```
