---
title: "Full-suite red: ../bin/test/doc-lifecycle-check.test.ts"
workstream: code-accounting-survey
area: beebox
priority: important
filed-by: agent
discovered-by: agent
discovered-in: worktree-canvas-brushes — the hourly full-suite run on main
resolution: implemented
---

**Closed (implemented, 2026-12-23):** Fixed 2026-12-23: bin/land runs the dapple pin check from its own checkout and passes the target with --repo, as the lifecycle check beside it does.

The hourly batched full-suite run (`schedules/full-suite/`) went red on `main` at
`e4b35623`. Bisecting the landings since the last tested
commit (`9ce705e1`) over first-parent `main` blames one landing:

- **Landing:** `e4b35623` — Merge branch 'worktree-canvas-brushes'
- **Workstream:** canvas-brushes
- **Failing file:** `../bin/test/doc-lifecycle-check.test.ts`

Each file failed in the batched run and failed again on an isolated re-run, so
it is not a flake by the ledger's definition. Nothing has been fixed; this is a
report.

```
not ok 10 - ../bin/test/doc-lifecycle-check.test.ts # time=7251.07ms
  ---
  stdio: inherit
  cwd: ~/.cache/beebox/tmp/full-suite-Nr0NwS/checkout/beebox
  externalID: ../bin/test/doc-lifecycle-check.test.ts
  command: ~/.nvm/versions/node/v24.18.0/bin/node
  args:
    - --import=file://~/.cache/beebox/tmp/full-suite-Nr0NwS/checkout/node_modules/@tapjs/mock/dist/esm/import.mjs
    - --enable-source-maps
    - --import=file://~/.cache/beebox/tmp/full-suite-Nr0NwS/checkout/node_modules/@tapjs/processinfo/dist/esm/import.mjs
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
    - ~/.cache/beebox/tmp/full-suite-Nr0NwS/checkout/bin/test/doc-lifecycle-check.test.ts
  jobId: 0
  exitCode: 1
  signal: null
  ...

# Subtest: ../bin/test/exhibits.cli.test.ts
    # Subtest: add creates the directory, maps one Markdown input to doc.md, copies the figu...
        ok 1 - (unnamed test)
        1..1
    ok 1 - add creates the directory, maps one Markdown input to doc.md, copies the figu... # time=552.247ms
    
    # Subtest: The manifest must satisfy the app's own schema, not just look right — the CLI...
        ok 1 - (unnamed test)
        1..1
    ok 2 - The manifest must satisfy the app's own schema, not just look right — the CLI... # time=126.316ms
    
    # Subtest: Refusals, all fail-closed:
        ok 1 - (unnamed test)
        1..1
```

Reproduce at the blamed landing:

```bash
git log -1 e4b35623
pnpm --dir beebox exec tap ../bin/test/doc-lifecycle-check.test.ts
```

Cause, found 2026-12-21: `bin/land` runs its dapple pin check with
`cd "$MONO" && node --import tsx`, and the test's fixture repository has no
`tsx`, so every landing in the fixture stops there. The lifecycle check above
it runs from `$LAND_SOURCE_ROOT`, which has one.
