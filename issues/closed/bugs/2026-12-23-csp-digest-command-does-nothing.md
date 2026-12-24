---
title: "pnpm csp-digest does nothing: it checks for its old file name"
workstream: code-accounting-survey
area: beebox
labels: [security, dev-tools]
filed-by: agent
discovered-by: agent
discovered-in: worktree-code-accounting-survey — reading the code for the code ledger
resolution: wontfix
---

**Closed (wontfix, 2026-12-23):** The report tools were removed.

`beebox/src/dev/csp-report/digest.ts` runs its command only when the started
script's path ends in `csp-digest.ts`. The file is now `digest.ts`, and
`package.json` starts it as `src/dev/csp-report/digest.ts`. The check is false,
so `pnpm csp-digest` ends with no output and no error.

Found by reading, not by a run. The code ledger asks whether these tools should
stay at all (`dev/code-ledger/decisions.json`, `csp-tools`); if they go, this
closes with them.
