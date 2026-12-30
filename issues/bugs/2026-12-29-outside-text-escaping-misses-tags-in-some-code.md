---
title: "Escaping of saved outside text misses tags in quoted fences and false code spans"
workstream: unattached
area: beebox
labels: [security, markdoc]
filed-by: agent
discovered-by: agent
discovered-in: worktree-app-cards — making view Markdown untrusted by default
---

`neutralizeIngestedMarkdown` (`beebox/src/shared/markdoc-config/ingest.ts`)
escapes HTML and box tags in text a connector saves: a clipped page, a PDF's
text, shared text. It reads the text line by line, so it takes some text for
code that the Markdown parser does not. A tag there stays live in the stored
card. Checked 2026-12-29 by parsing the escaped output:

- A fence inside a blockquote (`> ` before each line), and a fence indented
  four spaces in a list. The escaping copies the tag unchanged, and Markdoc
  runs tags inside fences.
- One backtick in a paragraph and another in a later paragraph. The escaping
  sees one code span across both; the parser ends a span at the blank line, so
  HTML and tags between the two are live.

A page written for this can put a box tag, or allow-listed HTML such as an
image that loads from the sender, into a saved card. A `button` tag would act
only when pressed, and only where the body's renderer lets buttons send.

View `Markdown` without `trusted` is not affected: it also renders with no box
tags known (`restrictToText`, `Markdown/body.tsx`).

Possible fix: decide what is code from the parser's own tokens, or end a code
span at a blank line and track fences inside quotes and lists. Stored cards
keep what was saved before the fix.
