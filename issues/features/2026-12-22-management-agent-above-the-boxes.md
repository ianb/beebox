---
title: "A management agent above the boxes that can go into a box and fix it"
workstream: unattached
area: beebox
needs: [design]
labels: [box-recovery]
filed-by: agent
discovered-by: Ian
discovered-in: worktree-research-pi-roam — discussing how a box recovers from its own agent's bad change
---

The box agent works inside the box it may have broken. When the box does not
load, serves old code, or cannot restart, its agent is a poor or impossible place
to fix it from.

**Direction from the developer (2026-12-22).** A parent process has an agent of
its own. That agent:

- works a level above the box containers;
- can go into a box and fix it, without "being" that box;
- is not very self-modifying, because it is for management and not for normal
  runtime.

Some of the open box-recovery issues should be resolved this way, and not by
giving the box agent more power over its own server.

**Which issues it may resolve.** This mapping is the filing agent's reading, not
a decision:

| Issue | What the management agent changes |
|---|---|
| [Force a schema reload](2026-12-21-agent-forces-schema-reload.md) | It can restart or reload a box from outside. The box agent asks it, or it acts on a report. |
| [Stale server schema shows nowhere](../bugs/2026-12-21-server-schema-staleness-invisible-to-agents.md) | It can compare the server with the files. The server must still report what it loaded. |
| [Undo the last change to box code](2026-12-22-undo-the-last-change-to-box-code.md) | It can restore an earlier version when the box agent is the cause or is down. |
| [Schemas load in the server process](../bugs/2026-10-30-box-schemas-load-inside-the-server-process.md) | It can repair a box whose schema stops it from starting. It does not remove the credential exposure. |

It does not replace detection. A
[broken view](../bugs/2026-12-22-broken-view-falls-back-to-the-built-in-display-silently.md)
or an [error in a browser](2026-12-22-agent-reads-errors-its-views-hit-in-browsers.md)
must still be recorded where some agent can read it.

**What exists.** The hub already starts and supervises boxes
(`beebox/src/hub/`), and has no agent. The hourly `schedules/box-convergence/`
run may start a bounded repair agent for a failed migration, inside one box
([migrations](../../beebox/docs/cards/migrations.md)).

**Open.**

- **Reach.** In production each box runs as its own OS user, so that one box
  cannot read another. An agent that can enter every box crosses that line. It
  could enter one box at a time, as that box's user, for one task.
- **Untrusted content.** Box files can hold text written to steer an agent. A
  management agent that reads them has more power than the box agent does.
- **How a person reaches it.** A box that is down cannot show its own chat, so
  the way in must not depend on the box.
- **What starts it.** A person, a request from the box agent, or a health check.
- **Its own changes.** "Not very self-modifying" suggests that its instructions
  and tools ship with the product and change only by release. What it may
  remember or adjust is not decided.
- **Where it runs.** The production host, a self-hosted container and the Mac app
  each have a different "above the box".

Pi Roam is a useful contrast: its repair agent runs inside the server it
changes, and its docs advise a second, stable copy for risky work
([research](../../research/pi-roam/self-change.md)).
