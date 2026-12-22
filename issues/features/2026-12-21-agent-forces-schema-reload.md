---
title: "A box agent cannot make the running server reload box schemas"
workstream: unattached
filed-by: agent
discovered-by: agent
discovered-in: worktree-schema-watch-linux — while fixing schema hot reload on Linux
area: beebox
---

When the running server misses a schema change, a box agent has no command that
makes it reload. The only remedy is a server restart, which the agent cannot do
for itself. In the server, only the directory watcher
(`beebox/src/core/schema-watcher.ts`) calls `invalidateBoxSchemas`.

Two cases need a restart today, by the watcher's own design:

- The box had no `src/schemas/` directory when the server started, and the agent
  creates its first schema. (Current boxes get the directory with its `AGENTS.md`, so
  this needs an older or trimmed box.)
- The `src/schemas/` directory is deleted and made again.

The agent guide says schema edits need no restart
(`beebox/src/core/agent-guide/guide.md:379`), so an agent in either case has no
hint about the cause.

**What is open.** A reload command would cover every case but only helps an
agent that suspects the server. Watching for the directory's creation would fix
the two known cases with no command. One does not replace the other.

Related: [a stale server schema shows nowhere](../bugs/2026-12-21-server-schema-staleness-invisible-to-agents.md).
