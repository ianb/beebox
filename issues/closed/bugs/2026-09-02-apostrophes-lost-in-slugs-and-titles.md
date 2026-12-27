---
title: "Apostrophes are lost in slugged filenames and the titles derived from them"
workstream: bug-burn-down
area: beebox
filed-by: agent
discovered-by: agent
discovered-in: worktree-vocab-sweep — split out of 2026-08-08-markdown-not-rendering-in-agent-output while sweeping vocabulary issues
priority: normal
resolution: implemented
---

**Closed (implemented, 2026-12-26):** Citations, see-also links and theme source lists show the target card's own title, and the file name until it loads. Text that agents read still uses the file name.

"Wren's" renders as "Wrens" and "Nana Odette's" as "Nana Odettes" in tabs,
menus, and citations. First collected in the onboarding field-test run
(dentist-email activity): a citation read `[→ thread Reminder Wrens check up
Thursday 14 Augu reminder: …]` — apostrophe gone (and that one also truncated
mid-word, "Augu").

The likely mechanism: filenames are slugged without apostrophes
(`Wrens_Checkup.…`), and display titles are then *derived from the filename*
(humanize: underscores to spaces) instead of from stored display text, so the
apostrophe cannot come back. If so, the fix is at the derivation layer — keep
a true `title:` where one exists and only humanize as a fallback — or make the
slugger preserve a marker. Not yet traced to the responsible code; that is the
first step.

This is a slugging/derivation bug, not a vocabulary problem — split out of
[markdown-not-rendering](2026-08-08-markdown-not-rendering-in-agent-output.md)
(which the vocab-sweep workstream is resolving) so it doesn't close with that
issue while unexamined.

## Traced 2026-09-12 — two layers, and the display layer is the fixable one

The mechanism guessed above is right. Both halves confirmed:

**Slugging.** `safeDirectoryName` (`beebox/src/connectors/gmail/mime.ts:36`)
builds a thread's filename with `.replace(/[^\d\sA-Za-z-]/g, "")`, which drops
the apostrophe, then `.slice(0, 40)`, which is the mid-word "14 Augu"
truncation in the same citation. Both are reasonable for a *filename* and are
not worth changing: the card keeps the real text in its `subject:` field.

**Derivation.** The citation chip is `{% source %}`
(`beebox/src/frontend/src/components/Markdown/Source.tsx:67`), whose label comes from
`refLabel` (`beebox/src/frontend/src/lib/ref-label.ts`). It is handed a ref
STRING and nothing else, so it derives the label from the basename —
`_`/`-` to spaces, drop `.<type>.card`. It has no access to the target card, so
the apostrophe cannot come back no matter how the humanizer is written. The same
derivation exists twice more: `displayFromRef`
(`beebox/src/core/markdoc/emit-tags.ts:41`) for backend markdown emission, and
`displayName` (`beebox/src/frontend/src/lib/display-name.ts`), whose docstring
already states the intended rule — "Where a card's frontmatter `title:` is
available it wins over this".

So the fix is not a regex change, which is what makes this bigger than it looks:
the citation renderer needs a way to resolve a ref to its target's stored
display text (`title:`, or `subject:` for an email thread) and fall back to
humanizing only when there is none. That means a lookup the chip does not have
today — the shape of it (batch resolve in the page's data, a tRPC call, or
carrying titles on the refs the body already parsed) is the real decision here,
and it also determines whether the three derivation sites converge on one
helper.

No code changed. Filed traces only, so whoever picks this up starts from the
owners rather than the symptom.

Re-reviewed 2026-10-30: the frontend name derivations now share one helper (cc0214162), but citation labels still come from the filename with no title lookup, and the backend emit-tags copy is separate.

Out of date in the body above: In the 2026-09-12 trace, note that refLabel and displayName now share cardDisplayName (cc0214162), so convergence is half done; displayFromRef in emit-tags.ts remains separate, and the ref-to-title lookup is still the open decision.

## Fixed 2026-12-26

A citation, a "see also" link and a theme's source list now show the target card's own
title, looked up through the same query the tabs use
(`beebox/src/frontend/src/hooks/useRefLabel.ts`). The name made from the filename shows
until the title arrives, and stays when there is none. `displayFromRef` in the backend
still uses the filename; it writes text that agents read.
