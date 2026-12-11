---
title: "Web data sources: examples and layer walk-through"
status: draft
workstream: web-data-sources
issues:
  - ../../../issues/closed/features/2026-12-10-web-page-data-sources.md
---
# Web data sources: examples and layer walk-through

Design notes, written before a plan. No code exists for any of this. The
issue holds the boxholder's direction (2026-12-10): an agent sets a source up
once and declares a schema; the source then produces results with no agent in
the loop; other parts of the box consume them. The design is three layers
that combine as each case needs, and the examples exist to test that the
layers fit together.

This document has four parts: a set of examples, a walk of those examples
across the layers, the places where an example does not fit the model as the
issue states it, and the questions that need the boxholder.

## Terms used here

- **Source**: the declaration. What it reads, the record schema, cadence,
  which session it needs, retention, health. Probably a card.
- **Run**: one execution of a source. It returns one typed result: `ok` with
  records and warnings, or one failure variant (`auth-required`, `blocked`,
  `changed`, `rate-limited`, `unreachable`, `gone`).
- **Record**: one item of a source's data, with an identity. Not a card, not
  in git.
- **Acquisition tools**: what a run uses to get data. Plain fetch, a feed or
  ICS parser, a JSON API, a search engine, a paid per-site service, the
  box's shared browser, extraction code, a small model.
- **Consumers**: a view that reads records, a stream of change events, a
  trigger on a condition, an action the agent calls.

## Examples

People and places are from [example-names.md](../example-names.md). Endpoint
facts marked *probed* answered 200 from a residential IP on 2026-12-10; a
box on the server may be treated worse
([site probe issue](../../../issues/exploration/2026-10-29-shared-browser-site-probe.md)).
Other claims about a site are from general knowledge and are not verified.

Each example ends with **Tests**: what it asks of the model that the others
do not.

### Trivial sources

These must stay close to zero code. If the design makes them long, the
design is wrong.

**1. Blog and podcast feeds.**
Priya reads eight blogs and two podcasts and wants new posts in one reading
list in the box, without an inbox filling up.

- From: RSS or Atom over plain fetch. No login.
- Record: feed item. Identity: the feed's `guid`/`id`, else the canonical
  link. Title, link, published, summary, enclosure.
- Consumed: a reading-list view; a weekly digest.
- History: first seen. Keep 90 days.
- Fails: `unreachable`; `gone` (410, or the feed URL now serves HTML).
  Warns: no new item in three times the usual gap.
- Variants with the same shape: a release feed for software Bram self-hosts
  (`/releases.atom`, *probed*); new papers for a query (arXiv Atom API,
  *probed*).
- **Tests:** the whole source is a card with one URL. No schema is written,
  no code is written, defaults cover identity and cadence. (Retention is
  stated on the card: see the plan's implementation record.)

**2. Weather alerts for the home zone.**
The Marlowes in Greenhollow want a frost warning before the seedlings stay
out overnight, and a hard-freeze warning in time to drip the taps.

- From: a keyless JSON API (`api.weather.gov/alerts/active?zone=…`,
  *probed*). No login.
- Record: alert. Identity: the alert id. Event, severity, onset, ends,
  headline.
- Consumed: a trigger when an alert of a listed kind appears; a banner in a
  home view while one is active.
- History: runs. Past alerts for a year.
- Fails: `unreachable`, `rate-limited`.
- **Tests:** the normal result is an empty list, so `ok` with zero records
  must look nothing like a failure. The run returns the full set of active
  alerts, so an alert that is missing has ended. An upgraded alert (watch to
  warning) is a change to a record, not a new record.

**3. Building permits near home.**
Noor in Rivermouth wants to know when a permit is filed on her block, before
the scaffolding goes up.

- From: the city's open-data JSON API with a location filter and a
  "since" date (one Socrata-style city dataset *probed*). No login.
- Record: permit. Identity: permit number. Address, type, description,
  status, dates.
- Consumed: a stream; each new permit goes to the agent, which writes one
  plain sentence and notifies. A map or list view.
- History: a permit's status over time.
- Fails: `gone` (the city replaced the dataset), `changed` (columns renamed).
  Warns: the dataset has not been updated upstream in two weeks.
- **Tests:** a run keeps a cursor ("since") between runs. "The upstream data
  is stale" is different from "the source is failing": the two timestamps in
  [connectors.md](../connectors.md#freshness-metadata) (`last_sync`,
  `data_through`).

### Streams that are hard to follow by hand

**4. Job postings across company career pages.**
Marisol is looking for work. She has 20 companies in mind and wants each new
design role the day it posts, not the week she remembers to check.

- From: per-platform public JSON. Greenhouse
  (`boards-api.greenhouse.io/v1/boards/<company>/jobs`, *probed*) and Lever
  (`api.lever.co/v0/postings/<company>?mode=json`, *probed*) cover many
  companies; a few need a rendered page. No login.
- Record: posting. Identity: platform plus posting id. Title, team,
  location, URL, posted date.
- Consumed: a stream filtered by title and location, to a notification; a
  view of open roles with the date each was first seen; an action "get this
  posting in full" when the agent helps write a letter.
- History: when a role opened, closed, and reopened.
- Fails: `gone` for one company that moved platform. Warns: partial (3 of 20
  companies failed); one company's count fell to zero.
- **Tests:** one source, many targets, health per target. The platform is
  detected once and the data URL is stored, as the
  [source-list decision](../../../issues/features/2026-10-15-look-here-source-list-structured-feeds.md)
  describes. The target list changes as she adds and drops companies.

**5. Saved-search listings across marketplaces.**
Tomas wants a used cargo bike under 1,500 within 40 km. Good listings sell
within hours.

- From: three sites. One has a JSON search endpoint, one needs a rendered
  page, one needs a login. The server IP may be challenged.
- Record: listing. Identity: site plus listing id. Title, price, place,
  photos, URL, posted date.
- Consumed: a trigger on each new match, to an immediate notification; a
  view of current matches; an action "refresh now".
- History: price drops on one listing; when a listing went away, kept.
- Fails: `blocked`, `auth-required` (one site), `changed`. Warns: partial
  (page 2 of 3 failed), count drop.
- **Tests:** a partial run must not mark the missing records gone. The same
  bike posted on two sites is two records; joining them is a fuzzy match.
  `blocked` may be permanent from the server IP.

**6. School portal: announcements and assignments.**
Priya and Tomas have Juni and Wren at two schools. A permission slip due
Friday is three clicks deep in a parent portal.

- From: the parent portal behind a login (rendered page, or the portal's own
  JSON requests with the session cookie). The district calendar is a public
  ICS file.
- Records: announcement (id, date, title, body, attachments); assignment
  (id, child, class, title, due, status, grade).
- Consumed: new announcements wake an agent with the batch, and the agent
  makes todos with due dates; a trigger when an assignment becomes
  "missing"; a view per child.
- History: when a grade changed; when "missing" was set and cleared.
- Fails: `auth-required` (the session lasts about a month). Warns: session
  expires soon; an attachment failed to download.
- **Tests:** one login serves two record types and two children. The
  judgment ("does this need action?") is in the consumer, an agent; the
  source stores what the portal said. Records carry files.

**7. Civic watch on a topic.**
Noor follows zoning around Rivermouth harbor: council agendas (a page of
PDFs, no feed), the local paper (RSS), a neighborhood forum (rendered), and
a weekly web search.

- From: fetch, feed, the shared browser, and a search engine (Exa, per the
  [web search survey](../../../research/web-search-fetch/README.md)). No
  login.
- Record: document. Identity: canonical URL
  ([one canonical URL function](../../../issues/code-quality/2026-12-10-one-canonical-url-function.md)).
  Title, date, origin, extracted text.
- Consumed: a daily digest written by an agent that filters for relevance;
  a trigger on an exact phrase (her street name).
- History: an agenda replaced after it was posted.
- Fails: `changed`, `unreachable`. Warns: count drop; a PDF with no
  extractable text.
- **Tests:** four sources feed one topic. Merging and deduplicating them is
  a step between sources and consumers. Search is an acquisition tool with
  low precision. Records are documents with text extracted from files.

**8. Video subscriptions.**
Tomas and Wren follow 40 channels and want a watch list without the site's
home page.

- From: one Atom feed per channel
  (`youtube.com/feeds/videos.xml?channel_id=…`, *probed*), or the
  subscriptions page in the logged-in shared browser.
- Record: video. Identity: video id. Channel, title, published, duration,
  thumbnail, URL.
- Consumed: a watch-list view where each video can be marked watched or
  dismissed; a weekly digest of long videos.
- History: first seen. Keep 60 days.
- Fails: feed route: `gone` for a deleted channel. Login route:
  `auth-required`, `blocked`. Warns: partial; duration missing from the feed.
- **Tests:** two acquisition routes produce the same schema for the same
  consumers, and the route can be swapped without touching a consumer. The
  person's marks (watched, dismissed) are state about a record that the
  source did not produce. The list of channels is itself read from the site.

**9. Venues that post events only on a social site.**
Lena follows five small venues in Stonebridge whose shows appear only as
image posts.

- From: a paid per-site data service, or the logged-in shared browser. A
  small model reads each caption and returns event fields, or "not an event".
- Record: event. Identity: the post id (not the extracted fields). Venue,
  title, start, end, price, URL, confidence, the source text.
- Consumed: a calendar view shared with example 10; a notification for
  chosen venues.
- History: a post edited or a show canceled.
- Fails: `blocked`, `auth-required`, `rate-limited` (the service's quota).
  Warns: many low-confidence extractions; the month's model budget is nearly
  spent.
- **Tests:** a model runs inside acquisition on every new post, with a cost
  per run and output that can differ between runs. Two sources (this and
  example 10) share one "event" schema and one view. A paid service is an
  acquisition tool that needs a granted secret.

### Current state

**10. Studio class schedule and open spots.**
Priya takes wheel classes at a Stonebridge studio. Thursday evening fills
first, and she wants the spot when someone cancels.

- From: the booking widget on the studio's site: a rendered page, or the
  JSON the widget itself requests. No login to read the schedule.
- Record: session. Identity: the widget's session id. Class, teacher, start,
  end, capacity, spots left.
- Consumed: a calendar view; a trigger when spots left goes from 0 to more
  than 0 on a matching session; a trigger on a new matching session.
- History: how fast a class fills.
- Fails: `changed`, `blocked`. Warns: count drop.
- **Tests:** the run returns upcoming sessions only. A session that leaves
  the list because it happened is not canceled; one that leaves before its
  start time is. The trigger is on a field crossing a value. Booking the
  spot is a write to the site.

**11. Library accounts.**
The Marlowes have two library cards (Priya's and Juni's). Holds expire five
days after they arrive, and fines start the day after a due date.

- From: the catalog's account pages behind a login (card number and PIN).
- Records: checkout (item id, title, due, renewals left); hold (id, title,
  status, position, pick up by).
- Consumed: a trigger two days before a due date; a trigger when a hold
  becomes ready; a view; an action "renew this".
- History: everything the family borrowed and when it went back. The person
  wants this list.
- Fails: `auth-required` that a stored PIN can fix with no person;
  `changed`. Warns: session expires soon.
- **Tests:** one recipe, two accounts. A trigger that fires on the clock
  between runs, from a date in a record. A record that goes away is a good
  outcome (returned). Re-login without a person. Renewal is a write.

**12. Price and stock watchlist.**
Mateo watches twelve things across shops: a stand mixer he will buy under
300, and a bike part that is sold out.

- From: product pages. Many carry JSON-LD `Product`/`Offer` data readable
  with plain fetch; others need a rendered page.
- Record: product at a shop. Identity: canonical URL. Name, price,
  currency, availability.
- Consumed: a threshold trigger and a back-in-stock trigger; a price chart;
  an action "add this page".
- History: the full price series, kept without limit. The history is the
  product.
- Fails: `blocked`, `changed`, `gone` (delisted). Warns: price moved more
  than half in one run (a different variant or currency was read);
  availability unreadable.
- **Tests:** a chart reads the change history of one field. A trigger must
  say when it cannot see ("no reading for 3 days"), not stay silent. A
  generic JSON-LD reader covers many shops with no code per shop.

**13. Reservation availability.**
The Marlowes want any two consecutive nights at Larkspur Vale campground in
July. Cancellations appear and are taken within minutes.

- From: the reservation site's availability JSON (one public example
  *probed*: recreation.gov's monthly availability endpoint), or a rendered
  page.
- Record: site-night. Identity: site plus date. Status.
- Consumed: a trigger on a condition across records (the same site free on
  two consecutive nights), to an urgent notification with the booking link.
- History: little. The runs matter.
- Fails: `rate-limited`, `blocked`. Warns: slow runs.
- **Tests:** a five-minute cadence for three weeks, then the source ends.
  The condition is over a set of records. After an outage, an opening seen
  an hour late is worth nothing and must not notify as if fresh.

**14. Utility usage and bills.**
Odette's electricity account, kept in the `ledger` box: daily use, and a
bill each month.

- From: the utility account behind a login; usage as a file export where
  the utility offers one; bills as PDFs.
- Records: usage-day (meter plus date; kWh, cost, estimated flag); bill
  (id, period, amount, due date, PDF).
- Consumed: a chart view; a trigger when a bill is more than 1.5 times the
  same month last year; each bill PDF saved as a card in the box; a reminder
  before the due date.
- History: all of it. The first run reads 24 months back.
- Fails: `auth-required`, sometimes with a second factor; `changed`. Warns:
  an estimated reading later revised.
- **Tests:** a record's own date is not the date the source saw it. The
  first run is a backfill and must not fire 700 "new record" events. A
  record is promoted to a card. Late corrections.

**15. Bank and card transactions.**
Tomas keeps the household budget in the `ledger` box and wants the week's
transactions without typing them.

- From: the bank's site behind a login that asks for a second factor each
  session. The shared browser, with the person present at login.
- Record: transaction. Identity: the bank's id where shown, else a hash of
  date, amount, description and position. Posted date, amount, merchant,
  pending flag.
- Consumed: a view; the agent categorizes; a trigger on a charge above an
  amount or a new recurring merchant.
- History: all, permanent.
- Fails: `auth-required` whenever the session ends, which is hours.
- **Tests:** the boundary case. The source cannot run unattended. It still
  has value as "log in, and the box takes it from there". Weak identity.
  The store holds sensitive data. Automated access may break the bank's
  terms.

### Short-lived

**16. A tracker for one thing.**
Priya ordered a kiln shelf. Mateo has a visa application. Each has a status
page.

- From: a carrier or agency status page, as JSON or rendered.
- Record: one status record, plus a log of scan events.
- Consumed: each change is a notification; a strip in a home view.
- History: the event log, until the item is done.
- Fails: `gone` (the number expired), `changed`, `blocked`. Warns: no
  update in five days.
- **Tests:** the agent creates the source from a shipping email, with the
  tracking number as a parameter. The source ends in success ("delivered"),
  which is not `gone`. Many of these come and go.

**17. One page, watched for one change.**
Juni's district posts closures as a banner on its home page at 5:30 am. A
clinic's page says whether it accepts new patients.

- From: fetch or a rendered page. Extraction is one region's text, or a
  small model answering one question about the page.
- Record: one record: the text, or the answer.
- Consumed: a trigger on change, to a notification.
- Fails: `changed`, which here is hard to tell from the content changing.
- **Tests:** the case nearest the change-detection service the boxholder
  rejected on 2026-10-15. With a one-field schema, a redesign and a real
  change look the same.

### Added after the cross-model round

Three shapes from the reviewer's example set that the seventeen above did
not cover (see [Cross-model round](#cross-model-round)).

**18. Work shifts against family pickups.**
Tomas's employer publishes next week's roster in a staff portal and revises
it. At lunch he wants to know which school pickups a revised shift has made
impossible.

- From: the employer's roster page behind an employee login, in the shared
  browser.
- Record: shift. Identity: account plus the roster's shift id. Start, end,
  site, published or draft.
- Consumed: a stream of revisions; a household view that sets shifts beside
  pickups and shows the old and new times.
- History: the published revisions that explain a conflict.
- Fails: `auth-required`, `blocked`, `changed`. Warns: one of two weeks
  loaded.
- **Tests:** a login as the wrong person returns well-formed rows that must
  not enter Tomas's history. A consumer joins source records with the box's
  own cards.

**19. A bike dock at both ends of the ride.**
As Noor leaves work she wants to see a rentable bike near her and a free
dock near home.

- From: the bike-share system's public GBFS `station_status.json` (a
  published standard; not probed). No login.
- Record: station. Identity: system plus station id. Bikes, free docks,
  the station's own report time.
- Consumed: a view, at the moment she opens it.
- History: a short series.
- Fails: `unreachable`, `changed`. Warns: one station's report is old
  inside a fresh download.
- **Tests:** nothing needs a schedule; the read happens when the view
  opens. A fresh zero is data. Freshness is per record, not per run.

**20. Recall notices for things the household owns.**
Bram is fitting a secondhand high chair and wants to know when a recall
newly includes its model, even when the notice is years old.

- From: a public recalls JSON API (the US consumer product regulator
  documents one; not probed). No login.
- Record: recall. Identity: recall id. Product, models, remedy, modified
  date, notice URL.
- Consumed: a stream of new and amended notices, compared with the model
  numbers on the box's own cards for things the household owns. An uncertain
  match goes to an agent or the person.
- History: the old and new model lists of an amended notice.
- Fails: `unreachable`, `changed`. Warns: models given only in prose.
- **Tests:** the valuable event is a change to an old record, not a new
  record. The match is against box cards, in the consumer.

A fourth trivial variant, also from the reviewer: a table published as a
Google Sheet, read as CSV (`/export?format=csv`), such as a farm share's
weekly contents. Same size as the feed.

### Coverage

| # | Example | Route | Login | Run returns | Consumers |
|---|---|---|---|---|---|
| 1 | Feeds | feed | no | recent items | view, digest |
| 2 | Weather alerts | JSON API | no | full set | trigger, view |
| 3 | Permits | JSON API, cursor | no | new since cursor | stream to agent |
| 4 | Job postings | JSON APIs, many targets | no | full set per target | stream, view, action |
| 5 | Listings | API, browser | one site | full set, paged | trigger, view, action |
| 6 | School portal | browser or session JSON | yes | both kinds | agent batch, trigger, view |
| 7 | Civic watch | fetch, feed, browser, search | no | recent items | digest, trigger |
| 8 | Video subscriptions | feeds or browser | optional | recent items | view with marks |
| 9 | Venue posts | paid service or browser, model | maybe | recent items | calendar view, trigger |
| 10 | Class schedule | browser or widget JSON | no | upcoming set | calendar view, trigger |
| 11 | Library | browser | yes, PIN | full set | clock trigger, view, write action |
| 12 | Price and stock | fetch JSON-LD, browser | no | one record per target | trigger, chart |
| 13 | Reservations | JSON API | no | full set | set trigger |
| 14 | Utility | browser, file export | yes | recent items, backfill | chart, trigger, card |
| 15 | Bank | browser | yes, each time | recent items | view, agent |
| 16 | Tracker | JSON or browser | no | one record plus log | trigger |
| 17 | Page watch | fetch or browser | no | one record | trigger |
| 18 | Work shifts | browser | yes | full set, two weeks | stream, view joined with cards |
| 19 | Bike docks | JSON API | no | full set, on demand | view |
| 20 | Recalls | JSON API | no | recent and amended | stream matched with cards |

Dropped or folded from the issue's nine: "news on a topic" became civic
watch (7), which has a reason to exist that a news reader does not cover.
"New posts in a forum" is folded into 7 as one of its origins. The other
seven remain, with a named person and a harder version of each.

## Walking examples across the layers

Each walk names what is in the acquisition layer, what crosses into the
source layer, and what consumers read. A hop that needs something the
issue's model does not name is marked **strain** and numbered in the next
section.

### Walk A: a blog feed (example 1)

1. Priya says "follow this blog" and gives the address. The agent finds the
   feed link in the page and writes a source card with the feed URL.
2. Acquisition: fetch with a conditional request; the built-in feed parser.
   No box code.
3. The run returns `ok` with the items in the feed. The schema is the
   built-in feed-item schema.
4. Source layer: the store compares the items to what it holds by `guid`.
   On the first run it records them all and emits nothing (**strain 1**,
   baseline). Later it emits "added" for each new item.
5. Consumers: the reading-list view asks for records from all sources with
   the feed-item schema (**strain 2**, views bind to a schema), newest
   first. The weekly digest reads the stream from its own position.
6. An item that leaves the feed because the feed holds only ten items is
   not gone (**strain 3**, what a missing record means).

The trivial case holds if three things default: the schema (from the feed
type), identity, and "a missing item means nothing".

### Walk B: job postings (example 4)

1. Marisol lists companies. For each, the agent detects the platform and
   stores the data URL.
2. Acquisition: a box-written script. For each target it fetches JSON and
   maps it to the posting schema. One adapter per platform, two for most
   targets.
3. The run returns `ok` with all open postings, and a warning "partial: 3
   of 20 targets failed" (**strain 4**, targets). Each failed target has
   its own failure variant inside the warning.
4. Source layer: for the 17 targets that answered, a posting that is
   missing is closed. For the 3 that failed, nothing is marked. The store
   needs to know which records each target was responsible for.
5. Consumers: the stream reader filters "title contains design" and
   notifies. The view shows open roles. The action "get posting" fetches
   one posting's full text on demand; it is a call to acquisition that does
   not go through the schedule or the store (**strain 9**, actions that
   fetch).
6. A company moves platform. Its target returns `gone` on every run. Run
   history shows the target failing since a date; after a set number of
   failures the source asks the agent to repair that target (**strain 10**).

### Walk C: the school portal (example 6)

1. Setup: the agent opens the portal in the shared browser and asks Priya
   to log in there. The agent explores, finds that the portal's pages load
   announcements and assignments from JSON requests, and writes the
   extraction.
2. Acquisition: the shared browser with the portal session, or plain fetch
   carrying that session's cookies. One login, two record types, two
   children.
3. **Strain 5**, the session. The login belongs to the portal, not to
   either source. If announcements and assignments are two sources, both
   depend on one session; when it expires, the person should be asked once.
4. The run returns announcements (recent items) and assignments (the full
   current set). Under one source with one "missing means" rule this does
   not fit; it is two sources, or one source with two record sets.
5. Source layer: stores both. Attachments are files and need a place
   (**strain 8**).
6. Consumers: new announcements go to an agent as a batch with the question
   "does any of this need a person to act?". The agent writes todos. The
   trigger on "status became missing" reads the change events of
   assignments.
7. The session expires. Every run returns `auth-required`, fixable by the
   person. The views show "as of the 3rd; logged out since". The person is
   told once, with a link that opens the shared browser at the login page.
   After login, the next run succeeds and the stream continues from where
   it stopped, including what was posted in between.
8. The re-auth test from the issue: run the recipe with an empty cookie jar
   and check the variant is `auth-required` (not `changed`, not an empty
   `ok`); then with a fresh login and check the records match the schema.

### Walk D: library due dates (example 11)

1. Setup as in walk C, once per card. The recipe is the same for Priya's
   card and Juni's (**strain 6**, one recipe and several instances).
2. Acquisition: the browser with each card's session. The PIN is a stored
   credential, so on `auth-required` the source logs in again by itself and
   retries once before it reports a failure.
3. The run returns the full set of checkouts and holds.
4. Source layer: a checkout that is missing was returned. The store keeps
   it with the date it went away. The borrowing history is a query over
   those kept records.
5. The due-date trigger: "two days before `due`". No run produces a change
   at that moment. The trigger is evaluated on the clock against stored
   records (**strain 7**, triggers on time and on state).
6. The trigger's data may be old. If the last good run was four days ago,
   a due date may have changed through a renewal on the library's site. The
   trigger fires with the age of its data ("due Thursday, as of 4 days
   ago; the source is logged out").
7. The action "renew this" changes the person's account. It needs the
   browser, a session, and a decision about who may call it (**strain 9**).

### Walk E: reservation availability (example 13)

1. Tomas says "two nights in July at Larkspur Vale". The agent finds the
   availability request and writes a source with an end date.
2. Acquisition: plain fetch of one JSON URL every five minutes. Politeness
   and the site's limits bound the cadence, not the box's budget.
3. The run returns the full set of site-nights.
4. Source layer: a change log that is large and worth little. Retention is
   days.
5. The trigger reads the current set, not one event: "some site is free on
   two consecutive nights" (**strain 7**). It fires on the change from
   false to true and not again while it stays true.
6. The server restarts and misses an hour. On the next run the condition is
   evaluated on current state, so a stale opening that is gone does not
   notify. A consumer that reads the event stream would see old events; the
   events carry the time seen so a consumer can drop late ones.
7. The source ends on its end date, or when the person says they booked.
   The card remains as a record of what ran (**strain 6**, lifecycle).

### Walk F: a package tracker (example 16)

1. A shipping email arrives through the Gmail connector. The agent that
   handles it creates a tracker from a recipe the box already has for that
   carrier, with the tracking number as a parameter (**strain 6**).
2. Acquisition: fetch or the browser, by carrier.
3. The run returns one status record and the scan events so far.
4. Consumers: each new scan event notifies, or only the ones the person
   cares about ("out for delivery").
5. The status becomes "delivered". The recipe reports that the source is
   finished. This is a result the union in the issue does not have: it is
   not a failure and it is not `gone` (**strain 6**).

## Where the examples strain the model

Numbered in the order the walks met them. The three with the largest
consequences are 3 (what a missing record means), 7 (triggers, the clock
and stale data) and 5 (sessions). The reviewer's independent answer named
strain 3 as the single most important change to the issue's model.

**1. The first run, and every re-run after a repair, is a baseline.**
(Examples 1, 4, 5, 7, 8, 14.) A first run finds records that are new to the
box and old in the world. If each is an "added" event, a new source floods
its consumers. The same happens after an agent repairs a recipe and
identities shift, and after a schema change. The source layer needs a
"baseline" run kind: store the records, emit no events. Backfill (example
14) is the same thing.

**2. Schemas are shared, and views bind to a schema.**
(Examples 1, 8, 9, 10.) One reading list reads every feed. One calendar
view reads the studio and the venues. If each source declares its own
private schema, each view is written per source. A small set of built-in
schemas (feed item, event, product offer, document) covers the trivial
sources with no declaration, and a view asks for "all records of schema X".
This also decides how example 10's sessions relate to the box's existing
calendar (`.ics` files from the calendar connector): question 5.

**3. What a missing record means must be declared.**
(All.) Three cases appear:

- *Full set*: the run returns everything that exists now. Missing means
  gone (alerts, postings, listings, checkouts).
- *Recent items*: the run returns a window. Missing means nothing (feeds,
  announcements, transactions).
- *Upcoming set*: full set, but records also leave by passing their own
  date (class sessions, site-nights).

A partial full-set run (a page failed, a target failed) must not mark
records gone. This is the largest silent-failure risk in the design: a
broken page 2 that "sells" half the listings. So `partial` cannot be only
a free-text warning. The run result states which part of the set it covers.
The issue says "a warning does not stop consumers". That holds for added
records and is wrong for gone records: a partial run may add what it saw
and must leave what it did not see alone.

A related fact from examples 3 and 19: a run can succeed and the data can
still be old, because the site's own data is old. The store keeps three
times apart: when the source last ran, when it last accepted records, and
the site's own time for the data where it gives one.

**4. Many targets under one source.**
(Examples 4, 5, 8, 12, and 1 if all feeds are one source.) Twenty companies,
forty channels, twelve product pages. The choices are one source per target
(40 cards, 40 health records, one schema declared 40 times) or one source
with a list of targets, a result per target, and health per target. The
examples favor targets inside a source: the person thinks "my job search",
not "the Greenhouse board of company 7". Then the failure union applies per
target, and the source-level result is a summary.

**5. The session is its own thing.**
(Examples 5, 6, 8, 11, 14, 15.) A login belongs to a site and an account. It
is shared by sources (announcements and assignments), duplicated across
accounts (two library cards), and has its own health (valid, expires soon,
expired) and its own fix (the person in the shared browser, or a stored
credential). When it fails the person is asked once per session, not once
per source. The re-auth test is a test of a recipe against a session. The
issue puts auth inside the source; the examples say it sits beside it, in
the acquisition layer, referred to by name.

Two additions from the reviewer, both checked:

- *The wrong account.* A login as Priya gives valid rows to a recipe bound
  to Tomas (example 18), and to a library source bound to Juni's card. A
  recipe for a login site returns a marker of whose account it read, and
  the source refuses a run whose marker differs. The re-auth test includes
  "logged in as someone else".
- *The cookie-jar swap is not available today.* The issue proposes testing
  re-auth by replacing the session. The box browser has one fixed profile
  and refuses `--profile`, `--session` and `--state`
  (`src/core/browser/exec-args.ts`, `REFUSED_FLAGS`). Testing re-auth needs
  either a second, isolated browser context for tests, or sessions that are
  not the one shared profile. This also bounds "two library cards": one
  profile holds one login per site.

**6. One recipe, several instances; and instances end.**
(Examples 11, 12, 13, 16.) Two library cards, a tracker per parcel. The
recipe (how to read this site) is separate from the instance (which
account, which tracking number, since when, until when). An instance has a
lifecycle the failure union does not cover: active, waiting for login,
finished (delivered, end date reached, the person said stop), and `gone`.
"Finished" is a result a run can return. Short-lived instances created by
the agent raise whether each is a card (question 2: a card).

**7. Triggers read state and the clock, and must know how old their data is.**
(Examples 10, 11, 12, 13, 14.) The issue describes triggers as conditions on
a diff between runs. Three examples need more:

- a time relative to a field in a record (due date minus two days);
- a condition over a set of records (two consecutive free nights);
- fire on the change from false to true, and not again while it holds.

Every trigger also gets the age and health of the data. A trigger has three
outcomes: fire, do not fire, and "cannot tell". Repeated "cannot tell" is
itself told to the person. This is the issue's "a stock alert must not go
quiet" stated as a rule for the trigger interface.

"Cannot tell" has three causes that need separate tests: runs that fail,
runs that succeed on stale data, and no run at all (the scheduler stopped).
The third produces no failure event, so something outside the run compares
"last run" with "expected next run".

**8. Records carry files.**
(Examples 6, 7, 14.) Attachments, agenda PDFs, bills. The record store needs
a place for files and a link from the record. A consumer may promote a
record to a card (a bill PDF saved to the `ledger` box, an event added to
the calendar). Promotion is a kind of consumer the issue does not list. It
is where data that is "not a card" becomes one, by choice, one record at a
time.

**9. Actions are three kinds with different risk.**
(Examples 4, 5, 11, 12.)

- *Read the store*: query, get one, changes since, status, history. Every
  source has these with no code.
- *Fetch on demand*: refresh now, get one item in full, search the site
  with a parameter. These call acquisition outside the schedule. A source
  can declare them.
- *Write to the site*: renew, book, join a waitlist. These change the
  person's account.

The issue's examples of actions are the first two kinds. The third is a
different trust decision (question 4: by convention, a source does not).

The first two kinds answer differently when the site is down. A read of the
store succeeds and reports the data's age and the latest run's status. A
refresh returns that run's failure. If every action returned the latest
failure, the history would be unreachable when the person most needs it.

**10. Repair is a consumer of health.**
(Examples 4, 5, 6, 10.) `changed` means the recipe no longer fits the site.
The issue asks whether a failure wakes an agent. The examples suggest a
check that makes agent repair safe to automate: the repaired recipe must
reproduce records the store already holds and that are still on the page.
A recipe that returns none of the known records is not accepted without the
person.

**11. Merging sources is a step of its own.**
(Examples 5, 7.) "The same bike on two sites" and "the same story in two
papers" need a join across sources, sometimes fuzzy. It reads sources and
produces a stream, so it sits between the two upper layers. The smallest
form is a view or digest that reads several sources and deduplicates by
canonical URL at read time, with no stored merged stream. Fuzzy matching
belongs to an agent consumer.

**12. A model inside acquisition.**
(Examples 9, 17.) "No agent in the loop" still allows a small model call per
new item, with a budget. Two rules keep it contained: identity comes from
the site (post id, URL), never from the model's output; and the model's
judgment about relevance stays in consumers, so the store holds what the
site said.

**13. Marks by the person on records.**
(Examples 1, 5, 8.) Watched, dismissed, starred. This state is about a
record and is not from the site. It has to survive record changes and
schema changes, and it belongs with the box's own data, which argues for
git. Open question 6.

**14. Some sources need the person each time.**
(Example 15, sometimes 14.) A second factor per session makes "runs with no
person" false. The model still helps: the person logs in, and the run,
the schema, the history and the consumers do the rest. This case should be
named ("attended source") so its health does not read as permanently
broken.

**15. Cadence has a floor and a ceiling that are not about cost.**
(Example 13 at five minutes; example 3 where daily is plenty.) Per-site
politeness, the site's rate limit, and one shared browser per box set the
bounds. Browser-route sources queue for the browser; fetch-route sources do
not.

**16. A source with no schedule.**
(Example 19; "refresh now" in 5.) The bike-dock view needs the data when it
opens and at no other time. A scheduled run every minute all day wastes
requests. Cadence is one of: on a schedule, on demand with a maximum age,
or both. On-demand reads still pass through the run result and the store.

### What fits without strain

- The run result as a typed union. Every example uses it, and no example
  needs a failure variant the issue lacks. The additions are on the `ok`
  side: coverage (strain 3), per-target results (strain 4), "finished"
  (strain 6).
- Acquisition tools as a mixed set. Six different routes appear, and
  example 8 swaps one for another under the same schema.
- History kept by the source. Examples 11, 12 and 14 want the history as
  the product; 13 wants almost none. Per-source retention covers both.
- The view showing the last good records with the current failure.

## A piece list after the walk

A restatement of the three layers with the pieces the examples added. This
is a proposal for discussion, not a plan.

**Acquisition**

- Tools: fetch (conditional, polite, canonical URLs), feed and ICS and
  JSON-LD parsers, search, paid per-site services, the shared browser, a
  small-model extractor.
- Sessions: named, per site and account. A browser profile or cookie jar,
  or a stored credential. Health and a fix path of their own.
- Recipes: box-written code that uses the tools and returns a run result.
  Built-in recipes for feed, ICS and JSON-LD need no box code.

**Source**

- The declaration: recipe, parameters, targets, session, schema (by name or
  inline), what a missing record means, cadence, retention, end condition.
- The store: current records, the change log, the run log, files.
- Health: derived from the run log, per target and per source.

**Consumption**

- Read: query current and past records. Views and the agent use it.
- Stream: change events and status events, each reader with its own
  position.
- Triggers: on an event, on state, on the clock; each with data age.
- Actions: read, fetch on demand, write.
- Promotion: a record becomes a card.
- Repair: an agent woken by health.

What crosses each boundary:

- Acquisition to source: one run result. Records as plain data that match
  the schema, with identities; coverage; warnings; a cursor for the next
  run. A recipe knows nothing about the store or the consumers.
- Source to consumers: records, events, and status, each with the time
  seen and the source's health. A consumer knows nothing about how the data
  was fetched.

### The trivial case under this list

A feed is a card with a type and a URL:

```yaml
---
type: source
feed: https://blog.example/feed.xml
---
```

Schema, identity, "missing means nothing" and hourly cadence are defaults
of the feed recipe; retention is stated on the card. Nothing else is written. An ICS
URL and a page with JSON-LD products are the same size.

The next step up is one function in the box (example 2):

```ts
export const schema = "alert";            // a built-in or box schema, by name
export const returns = "full-set";
export async function run(ctx: SourceContext): Promise<RunResult> {
  const res = await ctx.fetch(`https://api.weather.gov/alerts/active?zone=${ctx.params.zone}`);
  if (!res.ok) return ctx.failureFrom(res);  // maps status codes to variants
  const data = await res.json();
  return ctx.ok(data.features.map((f) => ({ id: f.id, event: f.properties.event /* … */ })));
}
```

The sketch shows the intended size, not an interface. `ctx.failureFrom`
stands for the rule that the common failures (timeouts, 404, 429, a login
redirect) are classified by the tools, so a recipe handles only what is
particular to its site.

## What the box already has

Facts from the code on this branch (2026-12-10). Each bears on how much of
the piece list is new.

- **A scheduler that runs a command with no agent.** A `scheduled-script`
  card (`src/schemas/scheduled-script/schema.tsx`) has `cron`/`at`/`rrule`,
  `until`, `budget`, `timeout`, `lock-group`, and `runs:` (a shell command)
  or `notify:`. The scheduler pass runs every 60 seconds. Each script has a
  state file with last result, consecutive failures and an alert latch; exit
  75 means "nothing to do" and exit 3 "inconclusive"; a run can carry 4 KB
  to the next run. Health statuses exist (`ok`, `waiting`, `inconclusive`,
  `failing`, `overdue`, `blocked`), and the dashboard shows them. A source
  run can be a scheduled script. `overdue` is the "no run at all" check of
  strain 7. `until` is the end date of example 13. `lock-group` can queue
  browser-route sources.
- **A watch idiom for cards.** Scheduled scripts already document
  `bbx changes … --or-skip | bbx judge … --or-skip && bbx notify`: read
  what changed since the last run, ask the small judge model, notify. A
  source trigger can be the same pipeline with "changes in a source" as its
  first step. It runs on a cron, so clock triggers need nothing new.
- **Notifications.** `bbx notify` takes a title, body, target, loudness and
  a tag that replaces an earlier notice with the same tag. A notice can
  open a new chat with a card as context.
- **Activity triggers** ([triggers.md](../box/triggers.md)) are armed per
  chat, expire, and tick only while a tab is open. They do not fit a
  durable source trigger as they are.
- **The shared browser** is one agent-browser session and one profile per
  box, outside git. A scheduled `runs:` command receives the box's agent
  token, so it appears able to call `bbx browser`; this was not exercised.
  There is no arbitration between the agent and the person, by the
  boxholder's decision ([shared-browser plan](shared-browser.md), "Two
  actors at once"). A scheduled run adds a third actor. Whether the browser
  is installed on the production server was not established.
- **Stores outside git.** `.beebox/` holds SQLite databases opened through
  `src/core/sqlite.ts` (`events.db`, `usage.db`) and JSON state. Encrypted
  backups ([backups.md](../backups.md)) take the box tree and durable
  `.beebox/` state and exclude `events.db`, `usage.db`, search indexes and
  `_tmp`. So the issue's "backups cover only files and git" is too strong:
  a record store placed in the box tree outside the excluded names is
  backed up with no new work. The browser profile is not backed up, so
  after a restore every login source returns `auth-required`. No box-move
  command was found other than backup and restore.
- **Views** receive cards and files matched by globs, with `readFile` over
  the box's underscore directories. They have no data API beyond that and
  no chart or calendar component. A view that reads records needs a new
  prop, or the store must be files a view can already read.
- **Connector health** (`src/connector-activity/verdict.ts`) already has
  "quiet" and "failing" episodes with one notice per episode. It is the
  nearest existing shape for source health.
- **The `browser-task` card** (`src/schemas/browser-task.ts`) is the
  nearest prior art. It holds a prompt, a start URL, a watermark, a rescan
  interval, a run history, and a JSON Schema for one record; batches arrive
  in an inbox, are validated against the schema, and a procedure turns them
  into cards. Its runner is an agent in the person's own Chrome, on the
  person's machine. It differs from a source in three ways: an agent runs
  every time, the records become cards, and it runs from a residential IP
  with the person's real logins. The third is an acquisition route a source
  lacks. It predates the shared browser, and neither design mentions the
  other.

## Reconciling with the 2026-10-15 decision

The earlier decision: no change-detection service; each box writes its own
scripts; beebox ships a doc of approaches; "maybe there should be a helper,
but I'm unclear we know what it should do now".

The two fit if the line is drawn here:

- **The box still writes the fetching.** A recipe is box code, as a trick
  is. Beebox does not ship a generic page watcher that guesses what
  changed. Example 17 is the nearest case, and there the box still declares
  the region and what it means.
- **What beebox ships is what every such script would repeat.** The run
  result type, the store that turns runs into records and events and
  history, sessions, and the consumers. The examples show these repeats
  without waiting for boxes to write them: identity and diffing, "missing
  means gone" with partial runs, the baseline, typed failures, health.
- **The doc of approaches is still needed** and becomes the guide for
  writing recipes: the data-URL patterns per platform, detecting a platform
  once, Exa for discovery, the browser route.

The reviewer disputes the second point (see
[Cross-model round](#cross-model-round)): December sets a common contract,
and shipping a shared store and diff ahead of repeated box scripts is the
helper October deferred. Its minimal version is a box-written trick on the
existing scheduler that returns the typed result and keeps a gitignored
history one view can read. The counter-argument: the diff with "missing
means gone" under partial runs is where the silent failures are, by the
reviewer's own ranking, and that is the part each box would write again.
The boxholder decided for a store (question 1).

The unverified part: whether boxes have written source scripts since
October, and what those scripts repeat. That evidence would test the list
above against real use. It is in private boxes and was not read for this
document.

## Decisions and open questions

Numbers are stable; other sections refer to them. Decisions are the
boxholder's, 2026-12-10, quoted where the wording matters.

1. **Decided: beebox ships a store.** "I assumed a store. I assumed
   there'd be kind of like a canonical idea of where data goes." The form
   can differ by source: "one JSON-L or individual JSON files or a directory
   that includes images". So there is one canonical place per source, and
   the layout inside it varies with the data. This points at files in a
   directory, which a view can already read, over a database. No example has priority: the design covers all of them, and
   the work proceeds through them in stages (see "Worked and withheld
   examples").
2. **Decided, loosely: every source is a card.** "I guess so... I don't
   have a better idea than that." Short-lived trackers are cards until a
   better shape shows.
3. **Open: where the store directory is.** It must be outside git, inside
   what backups take, and readable by views. A gitignored directory in the
   box tree meets all three if views can read gitignored files (not
   checked). Sensitive sources make retention a privacy question.
4. **Decided: a source does not write to a site, by convention.** No hard
   enforcement. Renewing a book or booking a class stays something the
   agent does in the browser with the person, outside the source.
5. **Decided, as a lean: events go into the calendar by a programmatic
   step.** The boxholder's intuition: a fully programmatic trigger can
   write a calendar entry directly. So promotion (strain 8) is a trigger
   with no agent: on a new or changed event record, write or update the
   calendar entry; on a canceled one, mark it. The calendar stays the one
   place a person looks for events.
6. **Decided: the person's marks on records are a first-class concept.**
   "Promote to a first class concept so it doesn't keep getting
   reinvented." Watched, dismissed, starred are one shared mechanism keyed
   by record identity, not a field each view invents. Where the marks are
   stored is still open ("a bunch of things seem valid").
7. **Decided: a broken source is a trigger input, and the usual response
   wakes an agent.** The agent may fix the recipe, or find it cannot and
   tell the person. Some failures need no agent: `auth-required` sends a
   notice to log in again. So status events feed the same trigger
   mechanism as record events, with a default response per failure
   variant that a source can replace.
8. **Open: are source triggers the existing triggers?** Activity triggers
   ([triggers.md](../box/triggers.md)) are per chat and expire. The lean is
   neither: a source trigger is a scheduled script that reads the source's
   changes and calls `bbx notify`, the watch idiom the box already
   documents for cards.
9. **Decided: sources that need the person at every run are out of
   scope.** Example 15 (bank) is dropped for now: "too hard to deal with".
10. **Decided: local tools only for now.** No paid per-site service and
    no other outside fetching service; "a different thing to think about
    later". A site that blocks the server returns `blocked` and stays
    that way. Example 9's paid route is out; its logged-in browser route
    remains.
11. **Open, to be measured: scheduled runs in the shared browser.** The
    boxholder: tabs are one option; several browsers "can bog down the
    machine"; "we should see what the limits are." Next step is a
    measurement, not a decision: memory and time for a scheduled run in a
    second tab of the one box browser, with and without a person's tab
    active, and whether the two interfere (focus, navigation, downloads).
12. **Decided: `browser-task` is removed as part of this work.** "It was
    kind of an unsuccessful experiment." The plan includes its removal and
    what happens to existing `browser-task` cards. Its one route a source
    lacks, the person's own Chrome on a home network, goes with it unless
    question 10 brings it back.
13. **Decided: a model call per run is acceptable, and never unconditional.**
    "There should be a no op that does not cause a model run... There
    should be change detection or something before that happens. But you
    could totally have a model run to summarize items." The rule: a run
    first decides by fixed code whether anything is new or changed; a run
    with no change makes no model call. A model then reads only the new or
    changed items. For example 17 this means the page's text is hashed
    first, and the model answers its question only when the hash differs.

## Worked and withheld examples

The boxholder's method (2026-12-10): withhold several examples at each
level; design and build against the rest; then check how well the withheld
ones are supported, as a test.

| Level | Worked | Withheld |
|---|---|---|
| Trivial | 1 feeds, 2 weather alerts | 3 permits, the CSV table |
| Streams | 4 job postings, 6 school portal | 5 listings, 7 civic watch, 8 video subscriptions, 18 work shifts, 20 recalls |
| Current state | 11 library, 12 price and stock | 10 class schedule, 13 reservations, 14 utility, 19 bike docks |
| Short-lived | 16 tracker | 17 page watch |

Out for now: 15 (bank), and the paid route of 9. Example 9 by its browser
route is withheld.

The worked set was chosen to touch each piece once: no code (1), one
function (2), targets (4), a login with two record types (6), instances and
a clock trigger (11), history as the product (12), a source that finishes
(16). The withheld set then tests what was not designed for directly: a
cursor (3), paged partial runs (5), merging (7), a route swap and marks
(8), the wrong account (18), amended old records (20), promotion to the
calendar (10), a fast cadence with an end (13), backfill (14), and
read-on-demand (19).

A limit on this test: this document was written with all twenty examples
in view, so the piece list already reflects the withheld ones. The test
has force at the plan and build stages, where the withheld examples must
not shape interfaces or fixtures until the worked ones run. A withheld
example passes if it needs only a recipe and declarations, and fails if it
needs a change to the store, the run result or a consumer.

## Cross-model round

Codex `gpt-6.2-astra` answered a blind brief (the issue and the related
docs, without this document) with its own example set, five layer walks and
a ranked critique. Adjudicated:

**Agreed, reached independently.** Its single most important change is
strain 3: a run must state what it covered, and absence means something
only inside that coverage. It also arrived at lifecycle apart from the run
result (strain 6), the clock and stale data for triggers (strain 7), and
grouping across publishers kept in the consumer and reversible (strain 11).

**Adopted from it.**

- The wrong-account case, and the fact that the box browser refuses a
  profile swap, both in strain 5. Checked against `exec-args.ts`.
- "No run at all" as a third cause of a silent trigger (strain 7).
- Read actions answer from the store while the site is down (strain 9).
- The issue's backup statement is too strong (checked against
  `backups.md`; see "What the box already has").
- Examples 18, 19 and 20, and the CSV variant. Example 19 added strain 16.
- Per-source ceremony for the trivial case: generic failures are tested
  once in the shared code; a feed source carries no fixtures for login.

**Disputed.**

- It would cut video subscriptions, topic news, forum threads and
  price/stock as design cases, on the ground that one feed covers "a new
  item arrived". Kept here: video subscriptions test the route swap and the
  person's marks, and price/stock tests history as the product and the
  silent trigger. The boxholder named both.
- It would ship no shared store or diff yet. See question 1, decided for a store; this
  document leans the other way and gives the reason there.

**Left as risks, not designed here.** A crash after a record is accepted
and before its notice is delivered (each stream reader needs a saved
position and events need stable ids, so redelivery can be dropped); the
default retention of private records such as meter and patron history; and
who in a shared box may read a private source's records.
