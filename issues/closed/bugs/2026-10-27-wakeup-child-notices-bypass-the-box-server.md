---
title: "Scheduled notify: actions and promotion notices raised inside a wakeup child are delivered in-process, without push keys"
workstream: bug-burn-down
area: beebox
filed-by: agent
discovered-in: worktree-box-isolation-followups — plan on-demand-job-triggers, NOT in scope
design: ../../../beebox/docs/implemented-plans/on-demand-job-triggers.md
resolution: implemented
---

**Closed (implemented, 2026-12-26):** The on-wakeup pass now sends `notify:` cards and promotion notices through the box server, which holds the push keys. With no box environment it still sends in process.

On a box whose wakeups run as a child process without the APNs and VAPID
keys, a notification raised inside that child never reaches a device. The
child sends it in-process, finds no keys, and records no delivery.

Finalize notifications and question alerts now go through the box server
(`routedSender` in `beebox/src/cli/lib/notify-route.ts`), which holds the
keys. Two senders still do not:

- the scheduled `notify:` action (`beebox/src/core/schedule/run-action.ts`)
  when it runs from an on-wakeup script in a `bbx engine wakeup` child
  (`beebox/src/cli/tick-utils.ts`);
- the schedule promotion notice (`beebox/src/core/schedule/promotion.ts`),
  reached from the same path.

Both work in the scheduler pass process and in the server's "run now".

Direction: pass `routedSender` to both on the on-wakeup path, as the plan did
for finalize. Check that a missing server falls back as `routedSender` already
does.

## Note 2026-12-26

Fixed. `bbx engine wakeup` passes `routedSender` to its on-wakeup scripts, and both senders use it. With no box environment they still send in process. A named server that does not answer is an error, as for finalize.
