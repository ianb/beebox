---
description: "A full web app over the box: dashboard, chat, browsing, questions, history, settings, and per-card views, on desktop and phone."
---
# The web interface

A box is a directory of your data, kept under version control with a full
history of changes (using git); a card is a markdown file with a structured
header; the agent is the coding agent that operates the box. You use the
box through a web application, not by opening files yourself. It runs on
desktop and phone.

**What you see**

- **Dashboard** — what needs your attention, with links to Browse, History, and Storage.
- **Chat** — a conversation with the agent, typed or spoken.
- **Box screen**: the screen for the box as a whole, and the one the iPhone
  app opens on. It has one text box for a thought you have not decided where
  to put (quick chat). The box stores the thought and a routing service picks
  which conversation it belongs in, or a new one. When the choice is clear the
  thought is posted there without a confirmation step, and a posted thought
  cannot be moved. When it is not clear, the thought waits on the screen with
  up to four choices and a discard button. Spoken or typed, you can also name
  the place at the start ("new chat in Garden"). The screen also lists
  thoughts still waiting for you, recently sent ones, recent chats to pick up,
  shortcuts, and your other boxes. It needs an OpenRouter key granted to the
  box, and your message and recent conversation text go to that service (see
  [your data and safety](../10-your-data-and-safety.md)). The box-wide pages
  (Dashboard, Browse, History, Storage) sit in the avatar menu.
- **Browse** — a file-and-card browser over the whole box, with a workspace of tabs so several things stay open at once.
- **Todos**: a todo shows a live checkbox on its card and in lists, so you can tick it where you read it (any member of the box can) or add it to the chat you are typing. A card and a directory each show a one-line count of what is open there. Todos assigned to the agent stay out of your default view, and a daily review the box runs proposes changes to your todos and makes none itself.
- **Web browser**: a menu item, desktop only, that opens one live web
  browser per box in its own tab. The agent drives it for pages that need a
  login or a human check; you open the same browser to log in, click through the
  check, or correct a form while it works, and tell the agent in chat to
  continue. When a step needs you, the agent asks in the chat with a link to
  the browser. The agent does not type your passwords. The agent also opens your box's own pages in this
  browser to check its work: it loads a card or view it just built, clicks
  through it, and takes a picture of the whole card, which also says whether
  the card fit. It acts as the agent, not as you, through a credential that
  lasts an hour, so Settings, pairing, Secrets, and Admin stay out of its
  reach, and it does not touch the tab you have open. The browser presents
  itself to websites as an ordinary Chrome, because sites' human checks fail
  a browser that announces itself as headless, and it plays no sound. See the
  limits below.
- **Questions** — the queue of things the agent is asking you.
- **Landmarks** — a curated map of the box's notable places. Opening a place
  shows a place page: a few lines the agent keeps current on where things stand
  there (which can embed cards), suggested first moves for a chat, the place's
  important cards in tiers, and an "Also here" list of its other recent cards.
  A place can name a **home card**, the board, dashboard, or list you go there
  to use. On a computer, going to the place opens it beside the chat, or full
  screen if you ask for that, unless that chat already has cards arranged.
  A place can also carry one **intention**: a single line saying what the next
  piece of work there is, with the card the work happens in. When it is set,
  going to the place opens that card beside the chat, and the line shows on the
  place page and as a strip above the cards while a chat in the place is open.
  The agent writes it when you leave work unfinished there, and a daily
  procedure reviews each place that changed and rewrites or clears it. The ×
  hides the line on that device until its text changes. In a place with a home
  card, arriving opens the home card instead of the intention's card.
- **History** — every change, drawn from git, with diffs and the files touched.
- **Storage** — how much space the box is using and where.
- **Settings**: pairing a phone, connectors, notifications for this browser and this phone, and other account controls.
- **Admin**: host-wide controls, owner only, in six tabs: an overview of each section's state, agents (which agent is running and which extra OpenRouter models a box may run), people (allowed users and invites; the owner makes an invite or password-reset link from a signed-in web browser, not a paired phone), connections, secrets (each key a collapsed row showing what uses it), and the host, which holds notifications (how many phones and browsers the box can reach, a three-day list of what each channel did, the paired phones, and a test send) and encrypted backups of the box (see [backups](../install/backups.md) and [your data and safety](../10-your-data-and-safety.md)).

Each kind of card gets its own display: a recipe with scalable amounts, a
dashboard or a todo list, a document, a spreadsheet, a PDF, a photo, a person,
or a folder. A plain text or code file (`.txt`, `.py`, `.ts`, and the like)
opens on the same card surface. Code is colored by language, in a smaller font
with numbered lines, on a fixed light or dark panel that does not follow the
card theme; a plain text file keeps the card's own paper and type. A code file
over 64 thousand characters shows uncolored, and a very long one unnumbered. A
card shows
its content on the front; turning it over shows its properties, such as the
fields of its type, how it was found, its attachments, and its last change.
Cards can also carry a card theme and a stock: plain, paper, sticky note, or
letter set, so a recipe or a letter looks distinct from a plain note. The
interface as a whole has its own theme, and besides the plain ones there are
about a dozen illustrated ones, light and dark (Night Atlas, Goldfish,
Doodlebit, Tempest, and others), each with its own artwork. The theme also sets the color of selected
text, and each interface theme names the card themes that go with it, so a card
with no theme of its own follows whichever interface theme it is shown under.
A card made from other material (scanned files, web pages, other cards) lists
those sources on one line under its title; tapping one opens it, and "All"
shows each with its note. A focused card (Focus card) gets the whole window:
the top bar and tabs step aside, the message box stays, and a button at the
right returns to the split, with arrows beside it to move between open cards.
A callout from the agent lies over the card there until you dismiss it. A full
screen card also has the select button and a button that shows the top bar. You
can ask the agent to open a card full screen, or use a link that says so, which
is meant for a card you work in like an app; a phone already shows one thing at
a time. A link inside a card opens the target on top of that card, with the first
one shaded behind it, and closing it (or Back) returns you to your place.
Cmd-click, or "Open in its own tab", keeps it as a tab instead. It goes one
level deep: a link inside the card on top opens a tab. Full screen and cards on
top are new (late December 2026).
Turning a card over also offers to copy its original text, or for a photo the
image itself, and to print the card on its own (the printed page ends with the
box and the card's path, and, if you tick a box beside Print, a QR code of the
card's address). Printing from the browser (Cmd or Ctrl with P) while a card
is open beside the chat prints just that card. A document card can mark one region as a composition, the piece of writing you
are making, as distinct from the notes and agent remarks around it. The card
shows that region as its own block with an Edit button and a Copy… button. Edit
opens a text editor on the region only. It saves to disk as you type without
making a commit, folds in changes the agent makes to the region at the same
time, and commits when you press Commit. Inside a composition the text is yours
by default; anything the agent adds there carries a mark that says it is the
agent's. An Accept button (or Ctrl or Cmd with Shift and Enter) turns the
agent's words at your selection into your own. A marks menu in the editor's
header lists every open mark, with actions to remove all notes, keep all
checked words, or accept all the agent's words (with a warning, because that
changes whose words they are); each of those is its own commit. Copy… opens
one panel with every copy choice. The publishing copy sends the agent's words
out as plain text and leaves them marked in the box. If a gap or a note is still
open, the panel instead says what is left and how to clear each one, so nothing
publishes with a hole in it. A "Copy draft with marks" choice in the same panel
gives another reader a copy that labels the agent's words. The button reads
Copied once a copy is made. When the agent thinks a sentence of yours should be
cut or reworded, it can mark the words as a suggested edit instead of changing
them: your words show struck through, the proposed replacement sits beside them,
and a reason shows on hover. In the editor, a ✓ on the mark makes that change
and a ✗ keeps your words. Each edit is decided one at a time; there is no
"apply all". An undecided edit blocks the publishing copy, like an open gap or
note. The Copy panel lists each one with the reason and offers only "Keep as
written" and a link to it; it never applies the agent's words, so publishing
does not nudge you to adopt them. When you ask the agent directly to make a
change, it makes it with no mark. It suits a phrase or a sentence, not a
rewrite of several paragraphs. A long
document, one with four or more headings, gets a
Contents button that lists them and jumps to one. A code block in a card or
chat has a Copy button, which is how a message the agent drafted for you gets
into another app. A search result for a section opens the card at that section. When you have more than fifteen landmarks, the landmark menu
gains a search field and a sort control: by recent chat, recently changed files,
name, or folder. A card can also carry buttons that answer in the chat beside it
([chat.md](chat.md)).

**On a phone**

A native iPhone companion app is a shell around the same web chat, adding
pairing, recording, and speech input, and a native box screen it opens on. Any phone's browser can also
reach a capture page for voice memos, photos, and scans. See
[phone-capture.md](phone-capture.md). On a wall or kitchen touch screen, the
message box can be stopped from opening the on-screen keyboard by itself; ask the
agent how.

**How it relates to the files**

Every screen is a rendering of cards; nothing in the interface is separate
from the box. The agent can build new views for a richer look, the same
way it edits any other file. See [views.md](views.md).

**Limits**

The navigation bar shows a count of questions waiting for you and of todos
that are due now, each linking to its list. The badge is still a bare number
beside an icon, so it can read as a wrong total; the Todos page's headline
states the number and what it covers ("N now, M later, K for the agent", with
overdue todos called out separately), and todos assigned to the agent are left
out of the badge. Links from
notifications, the dashboard, and file chips open the card beside the chat;
some other links still go through the older Browse address, and following one
still works. A scanned photo's rotation comes from a second check that picks
the upright copy; if that check fails, the first guess is kept and the page is
flagged for review, so a photo can occasionally still come out turned. The
composition editor has had no pass on a phone or in dark mode, and Commit
commits the whole card, so the agent's uncommitted edits outside the composition
go into the same commit, labelled as the person's button press, not as the
agent's work (the project's plan leaves this as the boxholder's open decision). The web browser was built on 2026-10-30 and is only partly proven: its
install on the maintainer's server had not run when it landed, memory during a
real agent turn was not measured, and the log-in-then-agent-continues walk is
only partly exercised. A box has a browser only where a Chrome can be found; the
container image does not bundle one, and the item then says none is installed.
The agent's self-check in that browser (2026-11-08) needs the browser to be
installed, and the project's plan leaves one check on a deployed box behind
Cloudflare as not yet run; an action the agent takes there that saves data is
a real change to the box. The browser is an open-source tool's own dashboard, and its script runs under
the box's address with the reach of the person signed in, so the project pins
and reviews its version; its cookies are stored unencrypted in the box user's
state directory, outside git and backups. The counts in the navigation bar walk
the whole box; on a box of about twenty thousand files, overlapping walks ran
the engine out of memory, and they now run one at a time. Boxes with tens of
thousands of files are not what the project has tuned for, and a filed issue
lists what such a box would need.

**Go deeper**

[views.md](views.md), [chat.md](chat.md), [phone-capture.md](phone-capture.md),
[../reference/interface-cards.md](../reference/interface-cards.md),
[../reference/views.md](../reference/views.md),
[../reference/cards/dashboard.md](../reference/cards/dashboard.md),
[../reference/cards/browse.md](../reference/cards/browse.md),
[../reference/cards/landmarks.md](../reference/cards/landmarks.md),
[../reference/cards/history.md](../reference/cards/history.md),
[../reference/cards/questions.md](../reference/cards/questions.md),
[../concepts/landmarks.md](../concepts/landmarks.md)
