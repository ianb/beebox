---
title: "bin/theme-check fails at once in a worktree with a long name: the session socket path exceeds 103 bytes"
workstream: opencode-browse-research
area: browse
labels: [theme-check, tours]
filed-by: agent
discovered-by: agent
discovered-in: worktree-opencode-browse-research — measuring theme-check before and after the plan:browse-per-command-cost change
resolution: implemented
---

**Closed (implemented, 2026-11-22):** Fixed in 978cb9b90: fitSessionName shortens the session name hoisted into AGENT_BROWSER_SESSION. End-to-end theme-check pass not demonstrated (reloads/load).

`bin/theme-check` exits 2 on its first browser command in the
`opencode-browse-research` worktree:

```
theme-check: bin/browse --session theme-check-74505-01c171d5-1 set viewport 375 667 exited 1:
✗ Session name 'theme-check-74505-01c171d5-1' is too long. Socket path would be 104 bytes (max 103).
```

agent-browser puts the session socket at
`$AGENT_BROWSER_SOCKET_DIR/<session>.sock`. `bin/browse` sets that directory to
`~/.cache/beebox/browse/<worktree>/socket`, and `theme-check.ts:198` names each
session `theme-check-<pid>-<run id>-<n>` (28 characters). The macOS limit on a
Unix socket path is 104 bytes including the terminator. With a 17-character
home directory, any worktree name of 24 characters or more fails; the length
varies with the pid. Tours that use named sessions have the same budget.

Why the fix is not obvious: the socket directory is per worktree on purpose
(isolated daemons), and the session name carries a run id so concurrent runs do
not collide. Options: a shorter session name (hash the run id), a shorter
socket directory (a hashed worktree key under a short root), or both.

Workaround used for the measurement: `HOME=<a directory of 15 characters or fewer> bin/theme-check …`
with `~/.agent-browser` symlinked into that home.
