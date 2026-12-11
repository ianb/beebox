---
title: "A source can save a picture, but nothing can judge it or send it"
workstream: web-data-sources
area: beebox
needs: [design]
labels: [data-sources, notifications]
filed-by: agent
discovered-by: agent
discovered-in: worktree-web-data-sources, fresh-request audits
---

A recipe can fetch an image and keep it with a record (`res.bytes`,
`ctx.saveFile`). Two things a person then asks for do not exist:

- "Tell me when the picture shows X." `bbx judge` reads text only, so the
  only way to look at the picture is a full agent session per frame.
- "Send me the picture." `bbx notify` carries a title, a body and a target
  inside the box; it cannot attach or show a file.

The request that hit this: watch a nature center's nest camera every half
hour and send the first frame that clearly shows a chick.

To decide: an image input for judgments, and whether a notice can show a
record's file (or only link to it).
