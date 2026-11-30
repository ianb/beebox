---
title: "Image cards: filename.via.channel has no chat value, and a hand-written card with a body fails only at commit"
workstream: canvas-brushes
area: beebox
labels: [production, schemas]
filed-by: agent
discovered-by: agent
discovered-in: production box field report (2026-11-29)
resolution: implemented
---

**Closed (implemented, 2026-11-29):** Fixed in 9d518d970: image schema gains a chat channel and a no-body note.

Two gaps in the image card schema, found when a box agent wrote an image card by hand for a screenshot pasted into chat.

## No `chat` channel

`filename.via.channel` allows `camera-user`, `camera-environment`, `gallery`, `import`, `screenshot`, `download`, `scan`, `generated` (`beebox/src/schemas/image/schema.tsx:24-34`). An image pasted into chat fits none. The agent labeled it `screenshot`, which is wrong for a pasted photo or file. The question is whether a new `chat` value is right or whether pasted images should map onto an existing value; a new value is a schema change and may need a migration note if consumers switch on the enum.

## A body fails late

An image card declares no body. A card with body text fails in `card-io.ts`: `schema "<name>" declares no body, but file has body content` (`beebox/src/core/card-io.ts:347`). `bbx create` would show that rule up front. A hand-written card meets it only through a failed commit. The schema instructions (`schema.tsx:119-146`) do not say that the card takes no body. Fix options: say it in the schema instructions, or check at write time.
