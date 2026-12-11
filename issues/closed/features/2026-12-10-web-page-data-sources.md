---
title: "Web data sources: an agent sets up a source once, then it runs without the agent and other parts of the box consume its results"
workstream: web-data-sources
area: beebox
needs: [design]
labels: [data-sources, shared-browser, connectors]
filed-by: agent
discovered-by: Ian
discovered-in: main-checkout conversation, 2026-12-10
resolution: implemented
---

**Closed (implemented, 2026-12-10):** Built on this branch (3eb50c339 and earlier): source card, run contract, record store, feed recipe, bbx source, status/health, guidance, build evals, browser-task removal. Divergence: reading sites behind a login (Track F) not built; filed as 2026-12-10-sources-browser-route.

The boxholder wants data sources built on the web. An agent sets a source up
once: it finds how to get the data from a site and declares a schema for the
results. After that, the source keeps producing results, updated or streamed,
with no agent in the loop. Other parts of the box consume those results.

## Separate pieces, not one mechanism

The design is a set of layers that combine as each case needs:

- **The data source.** Probably a card: what it reads, its schema, its
  cadence, its auth needs, its health. The data it produces is not a card and
  is not committed to git.
- **Acquisition tools** under a source. A plain fetch when the site has a
  feed, JSON or an API. The shared browser through agent-browser when the page
  needs scripts or a login. Extraction code or a small model to read the page.
  A source uses whichever tool works, and the browser is not required.
- **Interaction layers** over a source. A view reads current results. A stream
  of events for new or changed records. Triggers on a condition. Actions that
  the agent calls on the source.

The use cases below test that the pieces fit together.

## Use cases

**Streams:** the source keeps producing new items with no end.

1. **News on a topic.** New articles about a subject from a few sites or
   searches. Items are deduplicated across sites. A digest view or a daily
   summary consumes them.
2. **Video subscriptions.** New uploads from the channels the person follows
   on a video site, read from the subscriptions page behind their login or
   from per-channel feeds. A watch list view consumes them.
3. **New posts in a forum or community.** New threads matching a filter.
   Each new item can be an event, or a daily batch.
4. **New listings for a saved search.** A marketplace, job board or rental
   site. New matches trigger a notification. Listings that disappear are
   marked gone, not deleted.
5. **A class or event schedule on a site with no feed.** A studio's upcoming
   sessions. A calendar view shows them, and new sessions appear there.

**Current state:** the source tracks values that change.

6. **An account page behind a login.** Library checkouts and due dates. A
   reminder fires before a due date.
7. **Price or stock on a product page.** A notification fires when the price
   drops below a threshold or the item comes back in stock.
8. **A usage history** on a utility account. A chart view reads it.

**One-off:** valid, but short-lived.

9. **A tracking or status page** for one package, order or application. Each
   status change is an event. The source ends when the item is done.

## What exists

- **Tricks and scheduled scripts** (`beebox/docs/box/tricks.md`, the
  `scheduled-script` card). A box can already run its own fetch script on a
  cron. Nothing marks its output as a source with a schema.
- **The shared browser** (`bbx browser`). The agent drives it, logins persist,
  and the person can open the same live browser. Nothing runs it on a
  schedule without an agent.
- **Connectors** (`beebox/docs/connectors.md`). Built-in services sync into
  card files on wakeup. A web source could be a generic connector, but
  connectors write cards and this data is not cards.
- **[Box source lists](../../features/2026-10-15-look-here-source-list-structured-feeds.md).**
  For event sources the boxholder decided against a change-detection service:
  each box writes its own scripts, and beebox ships a doc of approaches. A
  helper waits until boxes have written scripts and their repeats show. This
  issue asks for shared layers. The two decisions must be reconciled.
- **[Server IP challenges](../../exploration/2026-10-29-shared-browser-site-probe.md).**
  A headless browser on the server egresses from a datacenter IP that some
  sites block.

## Auth

- **At setup.** The agent may need the person to log in while it builds the
  source, in the shared browser where the person can take over.
- **Over time.** Sessions expire. The source must tell "logged out" apart
  from "no new data" and from "the page changed". It asks the person to log
  in again and stops producing results until they do.
- **Re-auth as a tested path.** Run the source with a fresh or replaced
  session (a different cookie jar) and confirm the output still matches the
  schema. That proves the source survives re-auth before the session actually
  expires.

## Failures are part of the result

Login is the most common failure, but not the only one. Each run returns a
typed result, and a failure is one of its variants. It is never an empty
list. A sketch of the union (boxholder direction, 2026-12-10):

- `ok`: records, with zero or more warnings (below).
- `auth-required`: logged out or the session expired. It names who can fix
  it (the person, or a stored credential).
- `blocked`: a captcha, a bot challenge, or the server IP refused.
- `changed`: the page loaded but extraction did not match, or the records
  failed the schema.
- `rate-limited`: with a time to retry after.
- `unreachable`: DNS, timeout, or a server error. It is retried with a bound.
- `gone`: the page or account no longer exists (404/410). Terminal.

**Unhealthy but not broken.** An `ok` result can carry warnings: the run
produced records the consumers use, and something looks wrong. Examples:

- partial: one page of several failed;
- the record count dropped sharply from the last run;
- a field that is usually filled is empty in most records;
- the session expires soon;
- the run was slow, or needed retries.

A warning does not stop consumers. It shows where the source's health shows,
and repeated warnings may escalate to a failure. Possibly this is the same
warning shape the box already uses elsewhere (a schedule's health, `bbx
validate` warnings), not a new one.

The feed carries these variants alongside the records:

- **A view** shows the last good records with the current failure ("as of
  Tuesday; logged out since then").
- **A trigger** does not read a failure as "nothing new". A stock alert must
  not go quiet because the session expired.
- **A stream** has status events as well as record events, so a consumer
  sees when the source stopped and why.
- **The agent** gets the same variant from an action call and can act on it.

Each variant needs a test, as re-auth does: a fixture page or a recorded
response for each failure, checked against the expected variant.

## History

The data is not in git, so the source keeps its own history. Git gives cards
this for free: what changed, when, and the state at any past time. A source
has to provide the same directly.

- **Records over time.** When a record first appeared, when it changed, and
  when it went away (a listing removed, an item returned). A price history or
  a usage chart is this history.
- **Runs over time.** Each run's result variant, warnings, record count and
  duration. This is the source's health record: "logged out since Tuesday",
  "count halved on the 3rd".
- **Past state.** What the source held at a given time, to answer "what did
  this page say last week" and to compare before and after a change.
- **Diffs.** Streams and triggers read the change between runs. The same diff,
  kept, is the record history.
- **Retention.** Per source. A news stream keeps recent items and drops old
  ones. A usage history keeps everything. Run history may be shorter than
  record history.
- **Backup and moves.** Box backups and moving a box must include this store,
  and today they cover what is in the box's files and git.
- **Schema changes.** Old records were written under the old schema. History
  is migrated with the schema, or kept with a schema version per record.

## Interaction with the agent

How much can the agent use a source imperatively? MCP's shape fits: a source
exposes named actions with input and output schemas ("refresh now", "search
the source", "get one item", "list what changed since a time"). MCP itself
is probably not the transport. The idea is that a source can be called, not
only read.

## Tensions

- **Pull, stream or trigger.** Most cases need more than one. Pull needs
  stored current state. Stream and triggers need a diff between runs and an
  identity for each record.
- **Where data lives.** Not cards and not git. Then it needs its own store
  (see History), and a way for search and views to read it.
- **The schema.** Consumers depend on it, so a change to it is a migration
  for every consumer.
- **Warning or failure.** Some page changes still produce records that pass
  the schema but are wrong or few. A sudden drop in record count is a warning,
  not proof of a `changed` failure. What escalates a warning to a failure
  (repeats, a threshold, an agent's judgment), and whether a failure wakes an
  agent to repair the source or only tells the person.
- **Recipe cost.** Fixed extraction code is cheap and breaks when the page
  changes. A small model on each run costs money and survives more changes.
- **The shared browser.** There is one per box. A scheduled run competes
  with the person's use of it.
- **Cadence and cost.** Per source, with a budget, as scheduled scripts
  already have.

## Design notes

[Examples and layer walk-through](../../../beebox/docs/plans/web-data-sources-design.md)
(2026-12-10, draft): twenty examples, six walks across the layers, the
places the examples strain this model, what the box already has, and the
open questions. Three findings change statements above:

- "A warning does not stop consumers" is wrong for records that go
  missing. A run states what it covered, and a record is gone only inside
  that coverage.
- The cookie-jar swap for the re-auth test is not available: the box
  browser has one fixed profile and refuses a profile or state override.
- Backups already take durable `.beebox/` state and the box tree, so the
  store's location decides whether it is backed up.
