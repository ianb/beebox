---
title: "A card that describes a PDF hides the PDF: the document is a small source chip, and the card takes its place"
workstream: unattached
area: beebox
labels: [cards, pdf, navigation]
filed-by: agent
discovered-by: Ian
discovered-in: main session — boxholder looking up historical documents in a production box
---

A box that holds scanned or received documents often has a card per
document: a `record` or a box-local type (a deed, a legal form, a bill). The
card's frontmatter gives the date, the parties, and a description, and its
body often holds a transcription. The PDF itself is one entry in `sources:`
(`ref: /_content/.../X.pdf`).

When the person wants the historical document, they want the PDF. The card
does not show it. The PDF is one small chip in the card header's Sources line
(`beebox/src/frontend/src/components/themes/ThemedFileCard/view/SourcesSection.tsx`),
the same chip as any other source, such as an email thread. Links, search
results, and landmark lists lead to the card, so the card stands in the
document's place, and reaching the PDF needs another, hard-to-see click.

Measured on one production box (read-only, 2026-12-06): about 420 PDFs, and
about 60 cards of record-like types that cite a PDF in `sources:`.
Each PDF can also have its own `pdf` card (extracted text,
[PDF card view](../closed/features/2026-08-23-pdf-and-document-cards-have-no-real-view.md)).
One document is therefore up to three things: the file, its `pdf` card, and
the card that describes it.

## Tensions

- **Which source is the document.** `sources:` mixes the original document
  with evidence about it (an email, a note). The view needs to know which
  entry is the thing the card describes. Options: the first PDF source, a
  marker on the entry (for example `usage: original`), or a new field.
- **Show it, or go to it.** The card view can embed the PDF (the existing
  `PdfFrame`) below or beside the fields. Or links and search results that
  reach such a card can offer the PDF directly, with the card as its details.
- **Three representations of one document.** The describing card, the `pdf`
  card, and the file. Merging, or making one primary and the others reachable
  from it, is part of the wider navigation question.
- **Phone.** An embedded PDF on a small screen. Opening the PDF full screen
  may be better than embedding it.

## Related

- The box-navigation-research workstream (in progress) studies the wider
  question.
- [PDF card page addressing gaps](2026-08-24-pdf-card-page-addressing-gaps.md)
