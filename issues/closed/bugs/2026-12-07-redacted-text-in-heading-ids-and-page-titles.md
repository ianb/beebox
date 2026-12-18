---
title: "Redacted words in a heading leak into its id and the published page title"
workstream: small-fixes-dec18
area: beebox
labels: [publishing, privacy]
filed-by: agent
discovered-by: cross-model review (codex gpt-6.2-astra)
discovered-in: card-action-buttons workstream, round-2 diff review
resolution: implemented
---

**Closed (implemented, 2026-12-18):** headingText skips redacted subtrees, so the heading id and the published title (both derived from it) leave the words out; test in test/publish/prepare.anchors.test.ts.

`headingText` (`beebox/src/shared/markdoc-config/heading-ids.ts`) walks every
text node under a heading, including the children of a `{% redacted %}` tag.
So `# Answer {% redacted %}secret{% /redacted %}` gets the id
`answer-secret`, and a published page whose title comes from that heading has
`<title>Answer secret</title>`, though the page body leaves the redacted words
out (`docs/box/publishing.md`: "`redacted` content is left out").

Checked on `main`: `headingText` of that heading returns `"Answer secret"`.

Likely fix: skip `redacted` tag subtrees in `headingText` (the card-button
label flattener in `tags/button.ts` does the same), and check where the
publisher derives the page title (`publish/prepare/core/markdown-page.ts`).
A heading id change moves existing `#anchor` links to such headings; few
should exist.
