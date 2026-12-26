---
title: "The public site's dapple reference lacks the brush picture"
workstream: bug-burn-down
area: site
labels: [dapple, docs]
filed-by: agent
discovered-by: agent
discovered-in: dapple-update-dec20 — shipping dapple's brush picture into box-docs
resolution: implemented
---

**Closed (implemented, 2026-12-26):** The export now lists the dapple pictures, and the site points their image and text links at the copy GitHub serves, as it does for promoted docs' images. A missing file fails the build.

The engine docs now carry `dapple-brush-samples.jpg` beside
`dapple-brush-strokes.md`, which shows it
(`beebox/src/core/docs-gen/package-docs/dapple-doc.ts`, `DAPPLE_DOC_IMAGES`).
`beebox/src/scripts/export-box-docs.ts` exports only the Markdown docs, so
the site's `reference/dapple-brush-strokes.md` page has an image link with no
file behind it, and `dapple.md`'s link to the picture counts as an
unresolved link (`site/docs-links.ts`, `rewriteGeneratedLinks`).

Fix: export the pictures (`engineDocImages()`) and have the site build copy
them beside the reference pages, or drop the image links in the site's copy.
