---
description: "Reads a website on a schedule with no agent running, keeps what it read, and tells you when something you named appears, changes, or comes due."
---
# Website watching

A box is a directory of your data, kept under version control with a full
history of changes (using git); a card is a markdown file with a structured
header; the agent is the coding agent (Claude Code or Codex) that operates the
box. Website watching lets the box follow a page for you. You ask the agent once
("tell me when one of these companies posts a design job", "follow this blog",
"tell me when the class schedule changes"), and from then on the box reads the
site on a schedule by itself.

**What it does for you**

- Reads a site on a cadence you agree to, with no agent running for each read,
  and keeps what it read, including what changed between reads and how long ago
  each thing was last seen. A read where nothing changed makes no model call.
- Tells you when something you named appears, changes, disappears, or comes
  back, through the box's usual notifications. Something counts as gone only
  after two reads miss it. It can instead write a card or a
  calendar entry, or send one roundup instead of one message per change.
- Reminds you ahead of a date on the page ("two days before these are due").
- Follows a blog or news site that publishes a feed with no setup beyond the
  address. For any other site, the agent writes a small reader for it, tests the
  reader against saved copies of the page, and shows you what it read. Before it
  builds anything it tells you what it will read, how often, and what will
  notify you, and waits for a yes.
- Reads pages that fill in their content with scripts, in a second browser kept
  apart from your own: it has none of your logins, you never see it, and it
  does not touch the tab you have open.
- Starts in a trial state. A new watch reads and records, but sends no
  notification, writes no card, and wakes no agent until the agent has tested it,
  told you what it reads, and started it. The first read only records what is
  there; the agent tells you what that is.
- Keeps the readings where a view can show them. A page of a source's records
  is something the agent can build, like any other view
  ([views.md](views.md)).
- Says so when it cannot tell. A site that blocks the box, a page that has
  gone, or a login that expired gets a notice, and a failed read keeps the last
  good readings rather than treating the gap as "everything disappeared". When
  a page no longer looks as the reader expects, the box starts an agent once to
  look at it. A reader can also hold back a read it does not trust (a list that
  suddenly shrank) and ask an agent to look instead of recording it.

**What it needs**

A machine that stays on, because the reads run from the box's schedule
([schedules.md](schedules.md)). The agent's work to set one up uses your
subscription as any request does. Pages built by scripts need a Chrome on the
machine, as the box's own web browser does.

**How it works, briefly**

A **source** is a card that says what to read and what a record looks like. A
schedule card runs the read, a second schedule card (a **watch**) decides when
you hear about it, and the readings sit in files beside the source that git does
not track. Each source states how long a reading is kept after it leaves the
site. Marks you put on a record (seen, dismissed, starred) belong to the record.

**Limits**

- It reads and nothing else: no clicking, typing, scrolling, or buying. A page
  that shows its items only after one of those needs a data address the agent
  can find, and if there is none the box cannot read it.
- Sites that need a login are not supported. The box cannot use the logins held
  by its web browser. What works is a feed or data address that needs no login,
  a token the site issues, an email the site sends, or you reading the page with
  the agent when asked.
- A reading is not a card and is not in search. To keep one, a watch or the
  agent writes a card.
- Pictures can be stored with a record, but the judging model reads text only,
  so "tell me when the picture shows X" is not something it does.
- It was built in December 2026 and has run against stand-in sites the project
  made, with a real agent building from a one-sentence request. It has not run
  on a real site for weeks, and the project's plan still lists work as open: per-person marks
  (two people cannot tick one list separately), pictures in notices, and a
  closing message when a run ends on a date.
- Whether a box's agent can build a reader for a particular site is the agent's
  skill, not a guarantee. A site that changes its markup breaks its reader,
  which the box reports and tries to repair once.

**Go deeper**

[../reference/cards/source.md](../reference/cards/source.md),
[schedules.md](schedules.md),
[notifications.md](notifications.md),
[../uses/reading-and-clipping.md](../uses/reading-and-clipping.md)
