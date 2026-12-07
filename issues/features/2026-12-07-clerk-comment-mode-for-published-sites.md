---
title: "Clerk comment mode: comment on any web page, with screenshots, routed into the box"
workstream: unattached
area: beebox-clerk
needs: [design]
labels: [clerk, comments, publishing]
filed-by: agent
discovered-by: Ian
discovered-in: main-checkout conversation, 2026-12-07
---

The boxholder builds a site inside a box and publishes it
(https://mnclaymakers.com/ is a current example). When they read the live
site, they want to comment on it quickly and have each comment reach the box,
where the agent can act on it. Today the only path is to describe the problem
in chat by hand.

## What exists

- **Clerk Comment.** Captures the page into a `webpage` card and attaches a
  `commentary` card (`beebox/box-docs/card-commentary.md`). It is a capture
  flow: the comments belong to a frozen copy of the page. It does not target
  the box's own source for a published page.
- **In-app comments.** A selection in a rendered card becomes
  `<user-selection ref|href="…" pos="…">` in the chat message, and commentary
  anchors use `{% source pos="…" version="…" %}`. The app knows the card and
  position because its own pages carry that metadata.
- **Send to box** (`beebox-clerk/src/ui/popup-app/send-section.tsx`): a note
  and the page URL into chat.

## Idea

A comment mode in Clerk that works on any page:

- Select text or point at an element, write a remark, repeat. The same
  anchor-then-remark format as commentary, extended for the general web:
  URL, selector or text quote, and nearby heading.
- **Screenshot option.** A region or full-view capture attached to a comment,
  with the same metadata as the comment.
- **Routing.** Probably into a chat, as one message per batch of comments, so
  the agent can reply and fix. Possibly also kept as a commentary card.
- **Page-declared metadata.** A documented way for a page to say what it is,
  for example meta tags or `data-` attributes naming the box, the source card
  for the page, and the source card for a section. A box that publishes a site
  adds these to its output (`beebox/box-docs/publishing.md`), so a comment on
  the live page resolves to the card that produced it. Pages without the
  metadata still work with URL and text anchors.

## Tensions

- **Which box.** Clerk sends to the active box. A published page could name
  its box, but a public page that names a box URL tells every reader where
  the box lives. The metadata may need to be opaque (a site id the box knows)
  or added only when the box serves the page to its owner.
- **Chat or card.** A chat message gets an answer at once. A commentary card
  keeps the comments next to the thing they discuss. Both is possible, but
  that is two records of one comment.
- **Anchors on a live page.** The page can change after the comment. A text
  quote plus the source card's version is sturdier than a CSS selector.
- **Screenshots.** Image size and how many per message. The screenshot shows
  what the boxholder saw, which matters when the render differs from the
  source.
- **Overlap with Comment.** One mode or two. Comment-on-capture and
  comment-to-route might become one action whose destination depends on
  whether the page is the box's own.

Related: [host real websites from a box](2026-10-20-host-real-websites-from-a-box.md),
[Clerk send sorted like quick chat](2026-10-15-clerk-send-to-box-sorted-like-quick-chat.md),
[modify this view from the context menu](2026-10-08-modify-this-view-from-the-context-menu.md).

## Direction (2026-12-07, boxholder)

- **Routing by landmark.** A landmark can claim URLs: "send comments on URLs
  like X to me." A comment on a matching page goes into that landmark's chat
  automatically. This extends triage, which already sorts incoming items to
  the right place.
- **No pointers back to the box.** Published identifiers do not name the box.
  Page metadata is mostly anchors, so a comment is not left without context.
  Its exact shape needs design.
- **Separate from Comment.** Clerk's existing Comment ingests material to work
  with in the box. Comment mode is feedback on a public site. The two flows
  stay distinct, and the UI must make the difference clear.
