---
title: "The file-watcher test that rewrites a card until its event arrives never sees the event on this Mac"
workstream: bug-burn-down
area: beebox
labels: [tests, file-watcher]
filed-by: agent
discovered-by: agent
discovered-in: "worktree-chat-presence — change-selected tests for chat calls, 2026-11-12"
resolution: wontfix
---

**Closed (wontfix, 2026-12-26):** Not seen again since 2026-11-12, and the macOS watcher no longer uses the code this subtest failed on. The cause was not found.

`beebox/test/core/box/file-watcher.test.ts`, subtest "Consumers key on path
alone, so that is what has to be right.", fails with "the card file-change
event was not true after 60000ms; last value: false". The test rewrites
`store/Note.doc.card` every 20 ms for 60 seconds and no `file-change` event
for that path arrives.

It fails the same way on `main` at `0157eed49` and on
`worktree-chat-presence`, both when the file runs alone
(`pnpm exec tap test/core/box/file-watcher.test.ts`, 19 of 20 pass) and
inside `pnpm test:changed`, where the whole file then takes about 300 s. The
other watcher subtests in the file pass in the same runs, including "The
direct statement of the bug."

Earlier watcher flakes were load-related
(`../closed/bugs/2026-08-08-file-watcher-rapid-write-event-count-flake.md`,
`../closed/bugs/2026-08-06-file-watcher-doctest-suite-timeout.md`). This one
reproduces on a lone run, so load alone does not explain it. Not checked:
whether FSEvents delivers for the temp directory at all on this machine (a
macOS update or a privacy setting could stop it), and whether the test passes
on Linux.

## Note 2026-12-26: passes now, cause not established

The subtest passed in four of four lone runs on the same Mac, in 0.2 to 1.5 s,
at load averages of about 40 to 90. The whole file passes. The one later change
to the watcher (`63172ebc8`, 2026-12-18) only filters the side files of locked
writes, so it does not explain this. macOS went to 27.2.1 on 2026-11-22, after
the failure was filed, and the machine has restarted since. That points at event
delivery on the host, but it is not proof.

To settle it: if the subtest fails again, run a small `fs.watch` script on a new
directory under `$TMPDIR` at that time. If the script also gets no event, the
host is at fault and not this code.

## Note 2026-12-26 (second)

The watcher now uses one recursive watch on macOS, so this subtest no longer runs
the code that failed. It passed in every run after the change. The cause of the
2026-11-12 failure is still not known.
