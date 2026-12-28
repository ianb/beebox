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
| [Stale server schema shows nowhere](../closed/bugs/2026-12-21-server-schema-staleness-invisible-to-agents.md) | It can compare the server with the files. The server must still report what it loaded. |
| [Undo the last change to box code](2026-12-22-undo-the-last-change-to-box-code.md) | It can restore an earlier version when the box agent is the cause or is down. |
| [Schemas load in the server process](../bugs/2026-10-30-box-schemas-load-inside-the-server-process.md) | It can repair a box whose schema stops it from starting. It does not remove the credential exposure. |

It does not replace detection. A
[broken view](../closed/bugs/2026-12-22-broken-view-falls-back-to-the-built-in-display-silently.md)
or an [error in a browser](../closed/features/2026-12-22-agent-reads-errors-its-views-hit-in-browsers.md)
must still be recorded where some agent can read it.

**What exists.** On a machine without per-box users, the hub starts and
supervises boxes (`beebox/src/hub/`). In production, systemd starts them and the
hub only routes; it was deliberately given no privilege over a box's user
([per-box units](../../beebox/docs/implemented-plans/per-box-units.md)). Neither
has an agent. The hourly `schedules/box-convergence/`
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

## Part of a larger refactor (2026-12-22)

The developer says this ties into a refactor of the box container, which also
includes secret management. No issue for that whole refactor was found. These
cover parts of it:

- [A management plane for the server](2026-10-26-create-a-box-on-the-server-without-the-script.md)
  is the closest. It already asks for one owner-only place, above the boxes, that
  creates boxes, grants and revokes secrets, and shows health. This agent could
  be a user of those operations.
- [The agent files a grant request](2026-10-08-agent-files-a-grant-request.md):
  how a box agent asks for a secret. The approval could happen above the box.
- [Write-only secret capture in chat](2026-07-19-write-only-secret-capture-in-chat.md):
  how a person supplies a value that no model sees.
- [Central Google auth and policy proxy](2026-07-28-google-auth-policy-proxy.md):
  credentials held outside the box, which gets a limited view.
- [Schemas load in the server process](../bugs/2026-10-30-box-schemas-load-inside-the-server-process.md):
  box code can read the server's credentials.
- [Container install is the primary path](2026-09-06-container-install-is-the-primary-path.md)
  and its draft plan [container-first](../../beebox/docs/plans/container-first.md):
  one box in one container, with nothing above it.
- [Agent containment](2026-07-20-agent-containment-allowed-directories.md): put
  at lower priority because containers were to be the main restriction.

The per-box units plan (October 2026) dropped per-box containers and a secrets
broker as over-build. The refactor may reopen both.

Pi Roam is a useful contrast: its repair agent runs inside the server it
changes, and its docs advise a second, stable copy for risky work
([research](../../research/pi-roam/self-change.md)).
