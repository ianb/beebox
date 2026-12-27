---
title: "A callout inside hidden text is shown, not hidden"
workstream: bug-burn-down
area: beebox
labels: [chat]
filed-by: agent
discovered-by: agent
discovered-in: worktree-bug-burn-down — cross-model review of the hidden speech fix
resolution: implemented
---

**Closed (implemented, 2026-12-26):** A callout inside hidden text stays hidden until the reader reveals it. Phone notifications leave out hidden callouts and hidden words.

Text an agent puts between `{% redacted %}` and `{% /redacted %}` is hidden until
the person taps it. When a whole `<callout>` is inside, the callout shows at once.
`splitCalloutParts` (`beebox/src/frontend/src/lib/structured-output-parsing.ts`)
takes callouts out of the message before anything looks for hidden spans. Found by
reading the code; not seen in a real chat.

If the callout has a `<speech>` chunk, playback skips it as hidden but
`AssistantTextGroup` (`components/chat/ChatMessages/view.tsx`) counts it, so the
highlight for later speech is one chunk late.

`splitPersonaParts` (`beebox/src/shared/persona-tags.ts`) already keeps a tag inside
a hidden span with the text around it. Callouts need the same rule. The hidden text
then holds the callout's words, so check that the Markdown step does not strip them.
