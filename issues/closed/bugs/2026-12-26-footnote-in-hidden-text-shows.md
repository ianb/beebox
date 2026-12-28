---
title: "A footnote written inside hidden text shows at the end of the page"
workstream: bug-burn-down
area: beebox
labels: [markdown, redacted]
filed-by: agent
discovered-by: agent
discovered-in: worktree-bug-burn-down — review of the fix for hidden text over several paragraphs
resolution: implemented
---

**Closed (implemented, 2026-12-27):** Implemented, 2026-12-27: a footnote defined inside hidden text, or referenced only from it, is hidden too, and a published page leaves its text out.

`{% redacted %}…{% /redacted %}` hides text until a tap, and a published page leaves it out.
A footnote defined inside such a span is not hidden: the footnote plugin moves every
definition to the end of the document before the hiding pass runs
(`beebox/src/shared/markdoc-config/parse/hidden-tokens.ts`). Its text shows in the chat, in
cards, and on published pages. It was so before that pass too.

```
Q {% redacted %}Answer[^1]

[^1]: Secret

End{% /redacted %}
```

Found by review, not in use. A fix could hide a footnote when every reference to it is hidden.
