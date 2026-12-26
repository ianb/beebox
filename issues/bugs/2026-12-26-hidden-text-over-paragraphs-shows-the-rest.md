---
title: "Hidden text that runs over more than one paragraph shows everything after the first"
workstream: unattached
area: beebox
labels: [chat]
filed-by: agent
discovered-by: agent
discovered-in: worktree-bug-burn-down — fixing callouts inside hidden text
---

An agent hides text from the reader until a tap with `{% redacted %}` and
`{% /redacted %}`. When the opening marker shares a line with text and the hidden
part has a second paragraph, only the first paragraph is hidden. The rest shows at
once. With each marker on a line of its own, all of it is hidden.

    {% redacted %}The answer is

    42.{% /redacted %}

`beebox/src/shared/hidden-spans.ts` finds the whole span correctly for speech and
callouts. The Markdown step reads the marker as inline, and an inline tag ends with
its paragraph. One likely fix puts such markers on their own lines before the
Markdown step.
