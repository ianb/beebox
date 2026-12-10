# HTML over the canvas: popups and buttons
<!-- Produced from dapple/facts/html-layer.yaml at threshold topic; edit the base, not this file. -->

Covers `v.popup`, `v.buttons`; `html` messages; `#msg:` links.

`draw` can return two kinds of HTML node beside its drawing: a popup card
of Markdown anchored to a point, and a group of real buttons. They sit
over the canvas in a page, where their text can be selected and followed
and a screen reader names their buttons. Anything around the figure (a
title, a key, a legend, page controls) belongs to the page, which drives
the figure through its `setParam` and `trigger`.

## Popups

`v.popup(key, { x, y }, markdown, { side?, maxWidth?, close? })` opens a
card on `side` of the point (`"top"` by default, or `"bottom"`, `"left"`,
`"right"`); a card that does not fit there flips to the other side, then
shifts to stay inside the figure, and scrolls inside itself when taller
than the figure. `maxWidth` is in logical pixels (default 280). `close:
true` adds a close button; Esc inside the card closes it too, and so
does Esc over the engaged figure (see [Engaging](#engaging)). The `at`
scopes around the node move its point, so a card drawn inside a camera's
`v.at` follows a pan and zoom; they do not resize it. The card hides
while its point is off the canvas. Draw the popup on the frames it is
open, from the model: which card is open is model state.

## Buttons

`v.buttons(key, { x, y, corner?, direction? }, items)` puts a group of
buttons with its `corner` (`"top-left"` by default) on the point, in a
`"row"` (default) or `"column"`. Each item is `{ key, label, pressed?,
disabled? }`: `pressed` (true or false) makes it a toggle, shown pressed
or not; a `disabled` one takes no press. The group's text scales with the
figure, as a `v.control` input's does.

## Engaging

In a figure that takes keys or the wheel, a press on its buttons, a card
or a card's link engages the figure as a press on the canvas does, and
still acts: a button sends its `press`. A click on a card's words gives
focus back to the canvas. Tab, Enter and Space on a button engage nothing
and leave focus on it. While the figure is engaged, Esc closes the
topmost card that has `close` (the one drawn last, of those that show),
sending its `close` as its close button does, and the figure stays
engaged; Esc in a card closes that card. With no such card open, Esc
leaves. A held Esc acts once. Esc never reaches `update` as a key.

## Keys

Every node and every button item has a `key`, unique among the frame's
HTML nodes: it names the node in messages, and its element (with its
focus, scroll and selection) stays while the key is drawn. An HTML node
may not be in a picture body or mask artwork, nor returned twice in one
frame; a frame holds at most 64 HTML elements and 64 KB of popup
Markdown.

## Messages

A person's action arrives in `update` as an `html` message:
`{ type: "html", event: "press", key }` for a button (the item's key),
`{ type: "html", event: "link", key, msg }` for a `#msg:` link in a
popup (`msg` is the text after `#msg:`), and `{ type: "html", event:
"close", key }` for a popup's close, by its button or by Esc. Events
files and browser recordings write the same shape with `frame`:
`{ "frame": 30, "type": "html", "event": "link", "key": "card-library", "msg": "park" }`.
A line whose key the frame before did not draw is folded anyway (a
recording made while paused can open a card and follow its link at one
frame) and the transcript notes what that frame drew.

## Markdown

dapple reads popup Markdown itself (CommonMark with tables,
strikethrough and task lists) and builds the card without the page's
help. Raw HTML shows as text. A link is either `http:`/`https:`, which
opens in a new tab, or a link to `#msg:name`, which sends `{ type:
"html", event: "link", msg: "name" }`; any other link is its words. An
image must name one of the sketch's `images`; any other shows its alt
text. A headless run warns once about each of these. Write `#msg:` with
no space after the colon: `[park](#msg: park)` is not a link.

`v.escapeMarkdown(text)` gives outside text (a place's name from map
data, a person's note) as Markdown that shows it as written, on one
line: each ASCII punctuation mark gets a backslash, each run of spaces,
tabs and line breaks becomes one space, and no space of any kind (a
no-break space too) is kept at either end.
Put the result in a paragraph, a heading, a list item, a table cell,
`**…**` or a link's words (`` `### ${v.escapeMarkdown(name)}` ``), not in
a code span or a link's address. Text of only spaces gives `""`: leave
the `**…**` out then, as `****` alone on a line is a rule.

## Headless

A headless run draws each node as a labelled box at an estimated size,
placed as a page would place it, and writes under each captured frame a
block with each node's point, side and box, every line of a popup's
text, each link with its target, and each button with `pressed` and
`disabled`. Read the block for a card's words; the box only estimates
its size.

## Theme

Theme the cards and buttons with CSS variables: `--dapple-card-paper`,
`--dapple-card-ink`, `--dapple-card-link`, `--dapple-card-border`,
`--dapple-card-shadow`, `--dapple-card-radius`, `--dapple-card-font`,
`--dapple-button-paper`, `--dapple-button-ink`, `--dapple-button-pressed`.

Example: [`town-map`](../src/examples/town-map-tea.ts) — a town map
that pans and zooms, whose landmarks open Markdown cards with a link and
a `#msg:` link to the next landmark, and zoom buttons with a toggle.
