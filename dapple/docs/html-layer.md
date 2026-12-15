[Figure index](start.md#index) · [Figure contract](start.md#the-contract)

# HTML over the canvas: popups and buttons
<!-- Produced from dapple/facts/html-layer.yaml at threshold topic; edit the base, not this file. -->

Covers `d.popup`, `d.buttons`; `html` messages; `#msg:` links.

`draw` can return two kinds of HTML node beside its drawing: a popup card
of Markdown anchored to a point, and a group of real buttons. They sit
over the canvas in a page, where their text can be selected and followed
and a screen reader names their buttons. Anything around the figure (a
title, a key, a legend, page controls) belongs to the page, which drives
the figure through its `setParam` and `press`.

## Popups

`d.popup(key, { x, y }, markdown, { side?, maxWidth?, close? })` opens a
card on `side` of the point (`"top"` by default, or `"bottom"`, `"left"`,
`"right"`); a card that does not fit there flips to the other side, then
shifts to stay inside the figure, and scrolls inside itself when taller
than the figure. `maxWidth` is in logical pixels (default 280). `close:
true` adds a close button; Esc inside the card closes it too, and so
does Esc over the engaged figure (see [Engaging](#engaging)). The group
transforms around the node move its point, so a card drawn inside a camera's
`d.group` follows a pan and zoom without resizing. The card hides
while its point is off the canvas. Draw the popup on the ticks it is
open, from the model: which card is open is model state.

## Buttons

`d.buttons(key, { x, y, corner?, direction? }, items)` puts a group of
buttons with its `corner` (`"top-left"` by default) on the point, in a
`"row"` (default) or `"column"`. Each item is `{ key, label, pressed?,
disabled? }`: `pressed` (true or false) makes it a toggle, shown pressed
or not; a `disabled` one takes no press. The group's text scales with the
figure, as a `d.control` input's does.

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

Every node and every button item has a `key`, unique among the drawing's
HTML nodes: it names the node in messages, and its element (with its
focus, scroll and selection) stays while the key is drawn. An HTML node
may not be in a symbol body or mask artwork, nor returned twice in one
draw. A draw holds at most 64 HTML elements and 65,536 UTF-16 code units of popup
Markdown. In the same units keys must have length 1–64 and button labels
1–80. Each button group needs at least one item.

## Messages

A person's action arrives in `update` as an `html` message:
`{ type: "html", event: "press", key }` for a button (the item's key),
`{ type: "html", event: "link", key, msg }` for a `#msg:` link in a
popup (`msg` is the text after `#msg:`), and `{ type: "html", event:
"close", key }` for a popup's close, by its button or by Esc.

In a sequence, including an untimed browser recording, omit `tick`.
For example, `{ "type": "html", "event": "link", "key": "card-market", "msg": "boathouse" }`
follows a link in the market card. If the previous drawing lacks the
requested link, enabled button or closable popup, the sequence fails.

On a timeline, as in a timed browser recording, add `"tick": 30`
to send the message at tick 30. If the target is missing, the transcript
notes what the previous drawing contained and `update` still receives the
message. A paused recording can open a card and follow its link at one tick.

## Markdown

dapple reads popup Markdown itself (CommonMark with tables,
strikethrough and task lists) and builds the card without the page's
help. Raw HTML shows as text. A link is either `http:`/`https:`, which
opens in a new tab, or a link to `#msg:name`, which sends `{ type:
"html", event: "link", msg: "name" }`; any other link is its words. An
image must name one of the figure's `images`; any other shows its alt
text. A headless run warns once about each of these. Write `#msg:` with
no space after the colon: `[park](#msg: park)` is not a link.

`d.escapeMarkdown(text)` gives outside text (a place's name from map
data, a person's note) as Markdown that shows it as written, on one
line: each ASCII punctuation mark gets a backslash, each run of spaces,
tabs and line breaks becomes one space, and no space of any kind (a
no-break space too) is kept at either end.
Put the result in a paragraph, a heading, a list item, a table cell,
`**…**` or a link's words (`` `### ${d.escapeMarkdown(name)}` ``), not in
a code span or a link's address. Text of only spaces gives `""`: leave
the `**…**` out then, as `****` alone on a line is a rule.

## Headless

A headless run draws each node as a labelled box at an estimated size,
placed as a page would place it, and writes under each snapshot a
block with each node's point, side and box, every line of a popup's
text, each link with its target, and each button with `pressed` and
`disabled`. Read the block for a card's words; the box only estimates
its size.

## Theme

Theme the cards and buttons with CSS variables: `--dapple-card-paper`,
`--dapple-card-ink`, `--dapple-card-link`, `--dapple-card-border`,
`--dapple-card-shadow`, `--dapple-card-radius`, `--dapple-card-font`,
`--dapple-button-paper`, `--dapple-button-ink`, `--dapple-button-pressed`.

Example: [`town-map`](../src/examples/town-map/figure.ts) — a town map
that pans and zooms, whose landmarks open Markdown cards with a link and
a `#msg:` link to the next landmark, and zoom buttons with a toggle.
