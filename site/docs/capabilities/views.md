---
description: "Custom, agent-written interfaces (charts, dashboards, structured layouts) for a card type, rendered live over your own data."
---
# Views and dashboards

A box is a directory of your data, kept under version control with a full
history of changes (using git); a card is a markdown file with a structured
header; the agent is the coding agent (Claude Code or Codex) that operates the
box. A view is a page or display the agent writes to give a card type a
richer look than plain markdown, such as a chart, a table, or a form
(technically, a small program the box builds for you).

**What it does for you**

- Gives a card type an interactive layout, a chart, or a structured summary
  instead of raw markdown, wherever that card is opened (its own page, a
  chat embed, or a side panel).
- Lets you ask the agent for a dashboard over a whole set of cards; a
  dashboard is itself a card type with a view that reads a collection.
- Updates live when the underlying files change, so a view is never stale
  against the box.
- Builds figures: small interactive or animated graphics that show one idea,
  such as a diagram you can drag or an experiment you can run. A figure is its
  own card type. Its drawing runs in your browser: a figure with no
  animation draws as plain vector graphics (SVG) that any current browser can
  show, including on phones and tablets, and an animated one draws on the
  graphics chip through WebGPU. A figure that needs effects the vector drawing
  leaves out, such as the bristle brush, switches to the graphics chip. The
  agent can run a figure without a screen and look at the frames before it
  hands the figure over. A figure can show your pictures
  and photos (PNG, JPEG, WebP, or AVIF files), use custom textures and color
  effects such as paper grain, and paint with oil, acrylic, or gouache brushes:
  thick strokes with raised edges that drag color from the paint beneath. A
  figure fills its card's width, up to the window's height, and stays sharp at
  any size. A figure that uses the keyboard shows corner brackets and a hint;
  click or tab to it to use its keys, and Esc leaves, so until then space
  still scrolls the page. A figure such as a map can let you scroll to pan and
  pinch to zoom once you click it, and can show cards with links and buttons
  over the picture. What you do in a figure beside
  the chat is logged, so the agent can see it and can arm a watcher that speaks
  up when you are stuck or done ([chat.md](chat.md)).
- Runs on any card page by its web address, letting you switch between
  different views of the same file.

**What it needs**

Nothing beyond the box itself; the agent writes views in response to what
you ask for.

**How it works, briefly**

A view is a `.tsx` file (built with React and TypeScript, for the curious)
that declares which card types it displays and which files it depends on;
the box builds it automatically and shows the result in your browser. Every
view is attached to a card type, so there is no standalone, card-less view.
The agent writes and edits view code the same way it edits any other file in
the box, then you see the result displayed.

The agent checks a view before handing it over. `bbx view check` renders each
card type the view displays, runs its effects, and prints advice where the
view uses a pattern the box's view guidance forbids. A view can declare named
states for the check to render. The agent can also open
the card in the box's own browser and look at it
([web-interface.md](web-interface.md)).

**Buttons, a second display, and when a view breaks**

A button in a view can do something in the box, such as marking an article as
read. It runs one of the box's own small scripts, one that names that view as
allowed to run it, and only from a press on a signed-in page of the app: it is not
an address other programs can call. If it cannot do the job, the card can say
why. The box keeps a line for each run, and saves nothing to history unless the
script does so itself. On a phone connected over plain HTTP the button is
refused; it needs HTTPS.

You can ask to try a second display for a card. The agent sends a link to it,
and the card keeps its usual display everywhere else until you adopt the new
one.

If a view the agent wrote breaks, the card says what is wrong and still offers the
plain display. The agent can look up errors your views hit in your browsers and
phone, so telling it that something broke is enough to start.

Text from outside (a web page, an email, a message) that a view shows is
display-only unless the view's code declares it the box's own: it cannot act as a
button or open a card, and its pictures appear as links. This is a guard against
outside text posing as part of your box, and it depends on the agent declaring
that correctly; it does not restrain the view's code itself. These are new (late
December 2026).

**Limits**

A view or figure cannot load a script or stylesheet from another website, or
build code from text while it runs: the box's browser policy blocks both (enforced since
23 December 2026). A library it needs is copied into the box beside it. A few
drawing and data-loading features of common libraries fail for this reason.

An animated figure, and one that uses effects the vector drawing leaves out,
needs a browser and device with WebGPU; without it the figure's place says it
cannot draw on this device. A figure with no animation does not. A figure written for an earlier version of
the drawing library shows "This figure is being updated" until the agent
rewrites it; the drawing library changed in November 2026, so older figures
are the likeliest to show that. The key brackets and hint apply to figures
made with that library only; the other figure kinds are not covered yet, and a
figure written before the change that reads keys gets none in a page until the
agent declares which keys it uses. The box's own web browser cannot draw
figures, so the agent checks a figure with its screenless run instead, and that
run stops if the box is short of memory. Views and figures run inside the app's
own page with your signed-in session, and nothing isolates them from the rest
of the box (see [your data and safety](../10-your-data-and-safety.md)).

Views are for presenting data that already exists, not for work that needs
to run separately behind the scenes; that goes through a job or procedure
instead. The documentation does not describe end-user visual editing of a
view; changes go through the agent.

**Go deeper**

[../reference/views.md](../reference/views.md),
[../reference/cards/dashboard.md](../reference/cards/dashboard.md),
[../reference/cards/view.md](../reference/cards/view.md),
[../concepts/cards.md](../concepts/cards.md)
