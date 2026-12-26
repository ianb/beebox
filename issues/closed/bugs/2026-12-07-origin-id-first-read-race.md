---
title: "Two concurrent first reads of origin-id can see a file with no UUID yet"
workstream: bug-burn-down
area: beebox
labels: [tests, flaky]
filed-by: agent
discovered-by: change-selected test run (card-action-buttons)
discovered-in: card-action-buttons workstream, test:changed on 2026-12-07
resolution: implemented
---

**Closed (implemented, 2026-12-26):** The id is written to a temporary file and hard-linked into place, so a reader never sees an empty file.

`test/core/chat/session/origin.test.ts`, "Nothing serializes the very first
read", failed once in a loaded `pnpm test:changed` run (869 files, 6 jobs)
and passed when run alone:

```
not ok 1 - …/bbx-test-z0hXwX/state/origin-id does not contain a UUID —
restore it or delete it (deleting makes this machine a new origin)
```

The test runs two `readOrCreateOriginId(idFile)` calls at once on a fresh
box. One read found the file present but without a UUID, so it reads as the
other call's create landing between its existence check and its write
being complete. If so, a real first start with two readers could throw the
same "restore it or delete it" error. Likely fix: create the file by writing
a temp file and renaming it (or `wx` plus retry-read on an empty file), so a
reader never sees a partial id.

Unrelated to the card-buttons change; it was selected through the import
graph.
