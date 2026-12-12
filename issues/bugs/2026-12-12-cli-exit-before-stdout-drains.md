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
`beebox/src/cli/commands/source/command.ts` now waits for
`stream.writableLength` to reach 0 before it exits
(`beebox/test/cli/commands/source/changes.pipe.e2e.test.ts`).

Other commands exit the same way and were not changed. One of them,
`beebox/src/cli/commands/view/command.ts`, waits with
`process.stdout.write("", callback)`. In the source command that form did
not wait: the test above failed with it.

## What to do

Put the wait in one helper that every command's exit uses, and replace the
empty-write form.
