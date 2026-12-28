---
title: "In a card body, hidden text over more than one paragraph shows everything after the first"
workstream: bug-burn-down
area: beebox
labels: [cards]
filed-by: agent
discovered-by: agent
discovered-in: worktree-bug-burn-down — fixing callouts inside hidden text
resolution: implemented
---

**Closed (implemented, 2026-12-26):** The shared Markdown parser hides the whole span, for chat, cards, lint and publishing, and keeps the file's line numbers for todos.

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

**2026-12-26: fixed in chat, still open in card bodies.** Chat now runs
`hiddenSpansAsBlocks` on every reply before the Markdown step, so all of the span
stays hidden (test: `ChatMessages.hidden-span.test.ts`). A card body that uses the
same markers still shows the rest: `components/Markdown/body.tsx` parses it
unchanged. The chat fix adds lines, and a card body cannot take them, because each
`{% todo %}` finds its place in the file by line number. A fix there must map the
parsed lines back to the file's lines, or change the parse itself.
