---
title: "A server using old box schemas shows nowhere: `bbx health` and `bbx status` check their own process"
workstream: bug-burn-down
filed-by: agent
discovered-by: agent
discovered-in: worktree-schema-watch-linux — while fixing schema hot reload on Linux
area: beebox
resolution: superseded
---

**Closed (superseded, 2026-12-26):** The server now finds a missed reload itself. The report for agents is part of issues/features/2026-12-21-agent-forces-schema-reload.md.

A running box server kept an early version of an edited box schema. Cards that
the command-line tools accepted were missing from the box's views. No health or
status output showed the disagreement. The cause of that case was the schema
watcher (fixed in the same workstream), but any other missed reload would be
equally silent.

**Why the checks miss it.**

- `bbx status` (`beebox/src/cli/commands/status.ts:99`) and the `box-schemas`
  check in `bbx health`
  (`beebox/src/webapp/trpc/routers/health/checks/engine.ts:100`) call
  `loadBoxSchemas` in the CLI process. That process reads the files fresh, so
  it reports on the files, not on the server.
- `/healthz` (`beebox/src/webapp/server-root/root-routes.ts:216`) does run in
  the server, but `loadBoxSchemas` returns the cached snapshot there. It
  reports failed loads only. A stale snapshot counts as healthy.
- A failed load in the server keeps the last good schema. The CLI sees the same
  failure only if the file also fails in the CLI process.

**What is open.** The server would have to compare the content hashes it loaded
(`SchemaFileRecord` in `beebox/src/schemas.ts`) with the files on disk, and the
agent would need a command that asks the server and not its own process. Which
command does that, and what it says when no server runs, is not decided.

Related: [no way to force a schema reload](../../features/2026-12-21-agent-forces-schema-reload.md).

**From Pi Roam (2026-12-22).** One command could both reload and report; the
sketch is on [the reload issue](../../features/2026-12-21-agent-forces-schema-reload.md).
Roam also keeps the last record on disk, so the answer survives a restart.

**Direction (2026-12-22).** The developer wants some box-recovery problems solved
by [a management agent above the boxes](../../features/2026-12-22-management-agent-above-the-boxes.md).
It would still need the server to report what it loaded.

## Update 2026-12-26

The server now finds a missed reload itself. When it uses its cached schemas, at
most once every 5 seconds, it compares the content hashes that it loaded with the
files on disk (`recheckSchemaFiles` in `beebox/src/schemas.ts`). On a difference
it logs `[box-schemas] … reloading` and loads them again. The case in this issue,
an edit that no watcher reported, now corrects itself.

What remains: `bbx health` and `bbx status` still check their own process. A
schema that fails to load only in the server shows in the dashboard and
`/healthz`, but not to the agent that wrote it. The command for that is part of
[the reload issue](../../features/2026-12-21-agent-forces-schema-reload.md).
