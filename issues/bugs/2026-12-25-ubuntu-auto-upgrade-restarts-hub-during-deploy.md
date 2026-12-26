---
title: "Ubuntu's daily automatic upgrade can restart the hub during a deploy and fail it"
workstream: unattached
area: beebox
labels: [deploy, production]
filed-by: agent
discovered-by: agent
discovered-in: worktree-sdk-update — deploying Agent SDK 0.3.357 and Codex 0.180.0
---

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

- The deploy's own box canary (step 2 of the health check in `beebox/deploy/deploy.sh`) makes one request. A restart in that second still fails the deploy.
- The daily restart still interrupts any chat running at that time.
