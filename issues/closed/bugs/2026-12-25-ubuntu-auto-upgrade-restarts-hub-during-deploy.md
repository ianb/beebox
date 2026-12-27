---
title: "Ubuntu's daily automatic upgrade can restart the hub during a deploy and fail it"
workstream: bug-burn-down
area: beebox
labels: [deploy, production]
filed-by: agent
discovered-by: agent
discovered-in: worktree-sdk-update — deploying Agent SDK 0.3.357 and Codex 0.180.0
resolution: implemented
---

**Closed (implemented, 2026-12-26):** Ubuntu's daily upgrade now runs at 03:20 in the boxes' timezone, set by each deploy; deploys already retry a hub restart.

The deploy of `eeae97e8e` (2026-12-25) is recorded as `failed`, exit 1, although
the new release is live and the hub check and box canary passed. Six of eight
boxes reported `Box verification failed … fetch failed`, and reopened with an
unfinished maintenance record.

What happened on the server (UTC):

- 06:32:13: `apt-daily-upgrade.timer` starts `unattended-upgrade`.
- 06:32:28: the deploy starts verifying each box through the hub on port 3210.
- 06:32:29: the upgrade installs a new `libc6`.
- 06:32:34: services stop for a restart: the hub, the scheduler, a running box,
  nginx, cron, ssh. The upgrade is the likely trigger (`needrestart` or the
  package's own script; which one was not checked).
- 06:32:41: the hub listens again. Requests made in between were refused.

`verifyHubBox` in `beebox/src/cli/commands/maintenance/controller.ts` makes one
request per box and does not retry, so a hub restart of a few seconds fails
every box checked during it.

An unfinished record does not close a box
(`beebox/src/lib/box-maintenance/admission.ts:28`). It stays until the next
maintenance attempt completes, which the next successful deploy does.

The timer runs daily, at about 06:30 UTC on the days seen, which is a time when
scheduled agents land work. Outside a deploy the same restart also interrupts
any chat running on the server.

## Possible fixes

- Retry a refused connection in `verifyHubBox` for up to about 30 seconds.
- Have the deploy hold off the upgrade while it runs, for example with
  `systemd-inhibit` or by waiting for a running `apt-daily-upgrade.service`.
- Exclude the Bee Box units from automatic restarts. They would then keep using
  the old libc until the next deploy restarts them.

## Note 2026-12-26

The recorded failure is fixed. `verifyHubBox` tries a refused or dropped connection again, for up to 30 seconds over all boxes of one deploy.

Still open:

- The daily restart still interrupts any chat running at that time.

The deploy's own box canary now does the same: it tries a refused or dropped
connection again for up to 30 seconds. An answer, or a request that times out, is
still final.

**Question for the boxholder (2026-12-26).** Ubuntu installs security updates on
the production server every day at about 06:30 UTC. When an update replaces a
library that Bee Box uses, Ubuntu also restarts the Bee Box services, and a chat
that is answering at that moment is cut off. Should Ubuntu leave the Bee Box
services running?

- Leave them running: no chat is cut off by an update. Bee Box keeps the old
  library, with its security hole, until the next deploy or restart.
- Keep the restart: security fixes apply the same day. A chat that is running at
  that time can be cut off, on days with such an update.

Either way the change is small: one configuration file on the server. Lean: keep
the restart. Deploys now survive it, the time is fixed and early, and the server
faces the internet.

**Answer (boxholder, 2026-12-26):** "Ideally the restarts happen at the box's 3am or
something, where I think it'll be reasonably safe."

Done: every deploy runs `beebox/deploy/server-bin/bbx-upgrade-time`, which puts
Ubuntu's daily upgrade at 03:20 in the timezone most boxes use. A box's first default
nightly job is at 04:00. Checked on an Ubuntu 24.04 VM: the upgrade runs at 03:20, and
setting or changing the time does not start one. The production server gets it with the
next deploy; not yet seen there.
