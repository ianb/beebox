---
title: "A card's own date, and one view ordered by it"
workstream: unattached
needs: [design]
area: beebox
labels: [views, cards]
filed-by: agent
discovered-by: Ian
discovered-in: main session — reviewing the 1996 Lifestreams paper
---

Every time-ordered view in a box orders by commit time: the History page, the
dashboard's recent activity, and the place menu's recent files
(`beebox/src/core/landmark/file-activity.ts`). Commit time is when the box
filed or changed a card. It is not when the content happened. A letter from
1998 that is scanned today appears as a document of today, and nothing can show
"what is in this box from March".

The dates exist, but each card type keeps its own: `via.at` on audio, EXIF
`date` on images, `dates[]` with a kind on records, `received` on email,
`created` on todos. The fields shared by every card type include no date
(`GLOBAL_CARD_FIELDS` in `beebox/src/cards/schema.ts`).

## What to explore

- One resolver that answers "when is this card" from the type's own field, with
  commit time of the first version as the last fallback. No new frontmatter
  field unless the resolver proves insufficient.
- One view that orders cards by that answer, across landmarks. Whether it is a
  query-as-card like `todo-view`, a mode of History, or a section of the
  proposed [today view](../features/2026-05-11-today-view.md).
- Whether the same view is the place for items that fit no folder; see
  [captures that fit no place](../decisions/2026-10-17-captures-that-fit-no-place.md).
- Records carry several dates with kinds (written, purchased). The resolver
  needs a rule for which one orders the card.

Evidence that the date is the retrieval key worth having, and the full
comparison: [Lifestreams review](../../research/lifestreams-review.md).
