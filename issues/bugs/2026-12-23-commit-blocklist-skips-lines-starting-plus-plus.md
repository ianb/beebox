---
title: "The commit blocklist check never scans an added line that starts with `++ `"
workstream: code-accounting-survey
---

`parseAddedLines` in `bin/commit-blocklist-check.ts` treats every diff line that
starts with `+++ ` as a file header. An added line whose own text starts with
`++ ` looks the same in the diff, so it is skipped, and later hits in that file
are reported under the wrong file name.

`bin/lib/added-lines.ts` is the shared parser other checks use. It cannot simply
replace this one: it also skips symlink and submodule content, which the
blocklist check should keep scanning. Fix the header test (a header can only
appear before the first `@@` of a file) or add an option to the shared parser.

Found while removing unused dev tools; not fixed there because this guard
protects private data and needs its own tests.
