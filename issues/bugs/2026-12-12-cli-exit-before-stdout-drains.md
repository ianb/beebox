---
title: "bbx commands that call process.exit after printing can cut piped output short"
workstream: unattached
area: beebox
labels: [cli]
filed-by: agent
discovered-by: agent
discovered-in: worktree-web-data-sources
---

`bbx source changes <Name> | wc -c` delivered fewer bytes than the same
command into a file: `process.exit` drops what a pipe has not yet taken.

`beebox/src/cli/lib/exit-after-output.ts` waits for each stream's
`writableLength` to reach 0 before it exits. `bbx source` and `bbx view`
use it (`beebox/test/cli/commands/source/changes.pipe.e2e.test.ts`). A
write callback on an empty write does not wait: the test failed with that
form.

## What is left

About 70 other files under `beebox/src/cli/` call `process.exit` after
printing. A command whose output can pass a pipe's buffer (64 KB) can be
cut the same way: `bbx query`, `bbx search`, `bbx show` and other commands
that print many cards are the ones to check first.
