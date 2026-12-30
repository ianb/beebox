---
read-when: The person asks you to follow, watch, track or keep an eye on something on a website, or to tell them when something there appears or changes ("tell me when…", "follow this blog", "remind me before…"); or you are about to create, change, debug or stop a source card or run `bbx source`.
---

# Sources: reading a website on a schedule

A source reads something on the web on a schedule, with no agent, and keeps
what it read. You set it up once. After that the scheduler runs it, and views,
watches and you read its records.

## The pieces

A request such as "tell me when one of these companies posts a design job"
becomes several pieces. Each answers one question. Build each piece once and
do not merge them.

| Piece | Question it answers | What it is |
|---|---|---|
| **Source** | What do we read, and what does a record look like? | A card, `_config/sources/<Name>.source.card` |
| **Recipe** | How do we get the data from the site? | `feed` (built in), or a trick you write |
| **Schedule** | How often? | A `scheduled-script` card that runs `bbx source run <Name>`; `bbx source create` writes it |
| **Store** | What did it read, and what changed? | Files beside the source card, outside git. You never write them |
| **Watch** | When should the person hear about it, or a card be written? | A second `scheduled-script` card that runs `bbx source watch` or `bbx source due` |
| **View** | Where does the person look at the records? | A view that calls `readSourceRecords` |

A source with no watch and no view is valid: you can still read it with
`bbx source records`. Add a watch only when the person asked to be told.
Add a view only when the person wants to look at a list.

## From the request to the pieces

| The person says | Build |
|---|---|
| "Follow this blog" (it has a feed) | One source with `--recipe feed`. A view if they want a reading list. No watch |
| "Tell me when X appears on this page" | One source; one watch on `added` changes that matches X and notifies |
| "Tell me when X appears on this page", and the page is built by scripts in the browser | The same pieces. The recipe reads the page with `ctx.render` in place of `ctx.fetch` (see "A page built by scripts") |
| "Tell me when any of these N places posts X" | **One** source whose recipe reads all N as *targets*; one watch. Not N sources |
| "Follow these 40 feeds as one list" | **One** source with a recipe that reads each feed as a target (the built-in `feed` reads one URL). Not 40 sources |
| "Tell me when A and B are both true" (two free nights in a row) | One source; a scheduled script that reads `bbx source records <Name> --max-age <d>` and tests the condition across the records. A change watch sees one record at a time |
| "Give me one roundup of what changed" | One source; one watch without `--each`: the command gets every change since its last run as JSON lines on stdin and writes one message. A record with several lines changed several times |
| "Show me X when I ask" | One source. No watch. Answer from `bbx source records` and say how old the reading is |
| "Remind me two days before these are due" | One source that returns the items with their dates; one daily `bbx source due` watch |
| "Tell me when this is back in stock / the price drops" | One source, `returns: full-set`; one watch on `changed`, `added` and `returned` (an item the shop removed and put back has `returned`). For `changed`, the command compares `before` and `after` in the JSON on stdin, so an unrelated edit does not notify again |
| "Track this parcel" | One source that ends itself (`finished`); one watch on the events they named |
| "Put new class dates on my calendar" | One source; one watch whose command writes the calendar card. No agent in the watch |
| "Keep an eye on this until I buy one" | As above, and `bbx source stop <Name>` when they are done |

Before you build, tell the person what you will read, how often, and what
will notify them, and get their yes. A new watch on an existing source needs
the same yes.

The first successful run of a source is a baseline: it stores what is there
and emits no `added` change, so a change watch does not hear about those
records (a `due` watch does act on them). Tell the person yourself what is there now
("12 are open today; here they are"). If the answer they are waiting for is
already there on the first read, tell them then.

## The simple case: a feed

```bash
bbx source create Garden-notes --recipe feed --param url=https://garden.example/feed.xml --every 1h \
  --retain-age 90d --body "Priya follows this blog."
bbx source run Garden-notes     # the baseline
bbx source start Garden-notes   # it works: from now it is live
```

A new source is marked `operating: building`. While it is building it runs
and stores records, but nobody is told anything: a failing run sends no
notice and starts no repair, and a watch over it does not run its command.
That is the state to make mistakes in. `bbx source start <Name>` ends it:
failures then get their response, watches send for real, and a watch
passes no change made before the start. A source left building is never
live; `bbx validate` and `bbx source status` say so.

`bbx source run` exits 0 when it stored changes and 75 when the site was read
and nothing changed. 75 is not an error: a schedule records that run as
skipped. A site that could not be read also exits 0, and the printed line says
what failed. 1 or 2 means the source or the command itself is wrong.

That is the whole setup. Other `create` flags: `--cron <expr>` in place
of `--every` (weekdays at 11, daylight hours), with `--timezone <zone>` so those hours
are the person's; `--until <date>` to stop
running after a date; `--ends <field>`, `--schema`, `--returns` (below; `ends` is set on the
card, not in the recipe);
`--on-demand` for a source with no schedule. Every source states its retention: which records
are kept after they leave the site. There is no default.

| Flag | Card field | Keeps |
|---|---|---|
| `--retain-age 90d` | `retention: { records: { age: 90d } }` | A record for 90 days after it left |
| `--retain-count 100` | `retention: { records: { count: 100 } }` | At most 100 records; those still on the site come first |
| both | `{ age: 90d, count: 100 }` | Whichever keeps fewer |
| `--retain-all` | `retention: { records: all }` | Every record |

A record "left" when it was marked gone, when it scrolled off a `recent`
list, or when its target was taken out of the params. A record still on the
site is never dropped. Pick from what the person will ask later.

In a `full-set` source a record is gone after two good reads in a row
without it: sites leave an item out by mistake, and a "canceled" notice
cannot be taken back. Until then it is *missing*: still current in views, and
no change is written. `gone-after: 1` on the card believes the first read (a
thing that sells in an hour, read every ten minutes); `gone-after: 3` is for a
site that keeps dropping and returning items.

Check a site for a feed (`<link rel="alternate">` in
the page head, `/feed`, `/rss`, `/atom.xml`) before you write a recipe.

## Before you write a recipe: find the data URL

Most sites publish their data in a form that needs no page scraping. Look
once, by hand, and put the URL you found in the source's `params`:

- A feed (RSS or Atom): use `--recipe feed`.
- WordPress events: `/wp-json/tribe/events/v1/events`. It returns at most
  50 events a page, and events that start at the same time can change places
  between pages: read every page, and compare the number of distinct event
  ids you got with the answer's `total`. Its `start_date` and `end_date` keep only events
  that lie wholly inside the window, so do not split a read into windows.
- Squarespace: add `?format=json` to a collection URL.
- A calendar: an `.ics` link.
- A published Google Sheet: its CSV export URL.
- A page with JSON-LD: a `<script type="application/ld+json">` block.
- A job board or shop: the JSON request the page itself makes.

### A page built by scripts

Some pages arrive almost empty and fill in their content with scripts: the
`ctx.fetch` text has no items, and the page in a browser does. A source reads
such a page in a browser of its own. In this order:

1. Look for the data URL the page's scripts request (the list above). When
   you find one, `ctx.fetch` it: it is faster and breaks less often.
2. Otherwise read the page after its scripts ran, with `ctx.render`. See what
   it returns first:

   ```bash
   bbx source render https://shop.example/classes --wait-for ".class-card"
   ```

   This saves the page's HTML under `_tmp/sources/` and prints the path, the
   HTTP status and the final URL. Read the file, choose the selectors, and
   write the recipe.

In the recipe, declare the browser and call `ctx.render`:

```ts
defineSource({
  returns: "full-set",
  uses: ["browser"],
  params: z.object({ url: z.string() }),
  async run(ctx) {
    const res = await ctx.render(ctx.params.url, { waitFor: ".class-card" });
    if (!res.ok) return ctx.fail(res.failure);
    // res.text is the page's HTML after its scripts ran; parse it as you would a fetched page.
  },
});
```

- Always pass `waitFor`: without it the read can come back before the
  page's scripts have filled the list in. It is a CSS selector of one item.
  It need not be visible: an item in the HTML counts. The read waits up to 20 seconds
  for it; when it never appears the run fails as `changed`. A recorded
  response in a fixture case is not checked against it. For a list that
  can be empty, wait for the list's container, not for an item.
- The HTML has the page's scripts removed. JSON data blocks
  (`application/json`, `application/ld+json`) are kept; a framework's page
  data in one of them is often easier to read than the markup.
- `ctx.render` runs in the box's *page reader*: a second browser, apart from
  the box browser. It has none of the person's logins, the person
  does not see it, and it does not touch the page they have open. It reads
  and does nothing else: no clicks, no typing, no scrolling. A list that
  loads more on scroll or on a button needs its data URL (step 1).
- It needs the box's server and the reader's browser. When the server is
  not reachable or the reader's browser fails, the trick exits 1 with a
  message that names the reader. No failure kind is recorded, so no site is
  blamed, and the next scheduled run tries again. A failure kind from
  `ctx.render` (`unreachable`, `changed`, `gone`, `blocked`) is always about
  the site.
- One read takes several seconds, and reads run one at a time across the
  box. A recipe may render several targets in one run, one page per target.
  Schedule such a source hourly at most.

## Writing a recipe

A recipe is a trick that calls `defineSource`. It reads the site and returns
one result. It knows nothing about the store.

```ts
// src/tricks/scripts/postings/index.ts
import { defineSource, type RunFailure, type SourceRecord } from "beebox/sources";
import { z } from "beebox/schema";

export const description = "Open job postings for a list of companies";
export const usage = `Run by bbx source run. By hand: bbx trick postings '<params json>'`;

const Postings = z.array(z.object({ id: z.string(), title: z.string() }));

defineSource({
  schema: "posting",        // _config/sources/schemas/posting.schema.json
  returns: "full-set",
  params: z.object({ companies: z.array(z.object({ name: z.string(), url: z.string() })) }),
  async run(ctx) {
    const records: SourceRecord[] = [];
    const targets: Record<string, "ok" | RunFailure> = {};
    for (const company of ctx.params.companies) {
      const res = await ctx.fetch(company.url);
      if (!res.ok) { targets[company.name] = res.failure; continue; }
      // Check the shape before you call the target read: a page that is not the list is `changed` for this target only.
      let parsed;
      try {
        parsed = Postings.safeParse(res.json());
      } catch (_e) {
        parsed = null; // not JSON
      }
      if (parsed === null || !parsed.success) {
        targets[company.name] = { kind: "changed", detail: `${company.name}: the postings URL did not return a list of postings` };
        continue;
      }
      targets[company.name] = "ok";
      for (const p of parsed.data) {
        records.push({ id: `${company.name}:${p.id}`, target: company.name, data: { title: p.title, company: company.name } });
      }
    }
    return ctx.ok(records, { coverage: { targets } });
  },
});
```

Rules for a recipe:

- **Identity comes from the site.** `id` is the site's own id, or the item's
  URL. Never an index in a list, never text a model wrote.
- **Say what the list means.** `returns: "full-set"` means "this is
  everything that exists now": a record that is missing has left the site.
  `returns: "recent"` means "this is a window": a missing record means
  nothing. A feed is `recent`. Open postings, loans and stock are
  `full-set`. Declaring a windowed list as `full-set` marks every item gone
  as it scrolls off; check this first when records vanish.
- **Say what you did not read.** With several targets, report each one in
  `coverage`. A failed target keeps its records untouched; they are not
  marked gone. Never return `coverage: "complete"` (the default) after
  reading only part of a list: read every page.
- **Return a failure, do not throw.** `ctx.fetch` turns the common failures
  into failure kinds; return `ctx.fail(res.failure)`. When a page is a login
  page, return `{ kind: "auth-required", reason: "logged-out", fixableBy: "person" }`.
  When the page no longer has what you expect, return
  `{ kind: "changed", detail: "…" }`. An empty list from a page that parsed
  correctly is `ctx.ok([])`.
- **Do no work on an unchanged item.** Give each record a `fingerprint` (a
  hash of what the site sent for it). `ctx.known(id)` gives the stored
  fingerprint of an item. When it matches, return `ctx.keep(id)` in place of
  the record (`ctx.keep(id, target)` in a recipe with targets). Call a model
  (to summarize, to classify) only for a new or changed item. A run in which
  nothing changed makes no model call.
- **Do not write to the site.** A recipe reads. If the person wants
  something done on a site (renew a book, book a slot), do it yourself in
  the box browser, with them.
- **Ask for a review when the read cannot be trusted.** The box already
  holds back a target (or a source without targets) that lost more than half
  of its records in one read: it fails as `needs-review`, its stored records
  stand, and an agent looks. Do not write that check yourself. For what only
  the recipe can see (the pages of a list do not add up to the site's own
  total, a field every item had is empty everywhere), return
  `{ kind: "needs-review", detail: "…" }` for the source, or for that target
  in `coverage`, and none of its records. Write the `detail` for the agent who
  will look: what you expected and what you got.
- **Make the schema strict.** List in `required` every field an item always
  has, with `minLength: 1` for text. One item that fails the schema is set
  aside with a warning, and what was stored for it stands; when more than a
  tenth of a target's items fail, the target fails as `changed`.
- **Be polite.** One request per URL per run; `ctx.fetch` itself tries a
  timeout or a 503 again, so do not write a retry. `ctx.fetch(url, { conditional: true })`
  sends the validators the site gave last time (when it gave any). When the
  answer has `unchanged: true` and that one URL is everything the source
  reads, return `ctx.unchanged()`. In a recipe with several URLs, read each
  one in full (no `conditional`): an unchanged answer has no body, so the
  recipe could not list that target's records.
- **`ctx.fetch` names an ordinary browser.** It sends the `User-Agent` of a
  desktop Chrome, which most sites expect. A few hosts refuse a browser's
  name from a program (the connection is reset, or the answer is 403) and
  accept a plain one: for those, pass
  `{ headers: { "User-Agent": "garden-reader/1.0" } }`.
- **A model call belongs to one item.** To call a model, the recipe (or a
  watch's command) pipes the item to `bbx judge` with a judgment card. Put
  the call in the recipe when its answer is part of the record (a summary,
  "accepting patients: yes"); put it in a watch when it only decides
  whether to notify. Either way it runs for a new or changed item, never
  for every item on every run.
- A record of something with a date that passes (a class, an event) goes in
  a source with `ends: <date field>`: when it leaves after its date it has
  `ended`, which a watch for disappearances ignores.

What `ctx` gives a recipe:

| | |
|---|---|
| `ctx.params` | The card's `params`, checked against the recipe's schema |
| `ctx.fetch(url, opts)` | The answer: `ok`, `status`, `text`, `bytes`, `json()`, `headers`, `url` (after redirects), `unchanged`, or `failure` |
| `ctx.known(id)`, `ctx.keep(id, target?)` | The stored fingerprint; "seen again, keep what is stored" |
| `ctx.now` | The time of this run, ISO 8601. Use it for "today" (a URL that asks for events after today, an age in days), not `new Date()`: a fixture case states it |
| `ctx.cursor`, `ctx.ok(records, { cursor })` | A short string the recipe hands to its own next run ("filed since 2026-12-01"). Ask for a little more than the cursor says: sites publish late |
| `ctx.render(url, { waitFor?, accept? })` | The page after its scripts ran, in the same shape as a `ctx.fetch` answer (`text` is the HTML). Needs `uses: ["browser"]`. For a page whose content `ctx.fetch` does not return |
| `ctx.saveFile(res.bytes, name)` | Stores a fetched file (an image, a PDF) under the store's `files/` and returns `{ name, hash }`; put that in the record's `files` list, not in `data` |
| `ctx.warn(code, message)` | The read worked but something is off (a field is missing, the site's data is old). Shown by `bbx source status`; nobody is notified |
| `ctx.ok`, `ctx.unchanged`, `ctx.fail` | The result |

A record may carry `at`: the item's own time on the site (published,
updated, measured). The store separately keeps when the box first and last
saw it. "The site has published nothing new for two weeks" is a fact about
`at`, not a failure: warn about it, and to tell the person, use a scheduled
script that reads the newest `at` from `bbx source records`.

Store what the site has; decide what matters in the watch. A recipe that
keeps only the detours on the school route records a detour that moved
away as `gone`, the same as one that was lifted. Keep the record and give
it a field (`on-route: true`) for the watch to match.

When one item on a page is missing and the rest read correctly (one of two
gauges, a price with no stock count), return the records that were read and
`ctx.warn` about the missing one. `changed` is for a page the recipe can no
longer read; it withholds everything. In a `full-set` source a record you
leave out is marked gone, so for an item that is expected but unread this
run, return `ctx.keep(id)`: its stored reading stands, with its old `at`.

A state the page states is a field, not an absence: "closed", "not posted
yet", "sold out" go in the record (`open: false`), so the answer can tell
them from a failed read.

When the recipe's own step fails after a good read (`bbx judge` errored),
return `ctx.keep(id)` for that item and do not use `conditional` on its
URL: a conditional read that succeeded is not read again until the site
changes, so the step would not be retried.

A target with several pages is read whole or not at all: when page 2 of 3
fails, report that target's failure and return none of its records for this
run. A short list reported as `ok` marks the rest gone. Follow the site's
own "next page" or total count; do not fix the number of pages in params.
An API that caps its answer (1,000 rows) is a short list too.

### Reference: the recipe interface

Everything a recipe touches comes from `beebox/sources`. You do not need to
read type files.

```ts
defineSource({
  schema?: string,                  // record schema name, when the card names none
  returns?: "recent" | "full-set",  // when the card names none
  params: ZodSchema,                // checked against the card's params
  run(ctx): Promise<result>,   // ctx.params, ctx.now, ctx.cursor, ctx.fetch, ctx.render, ctx.known, ctx.keep, ctx.saveFile, ctx.warn
});

// A record the recipe returns
{ id: string,            // from the site; at most 512 characters
  data: unknown,         // must match the record schema
  target?: string,       // the part of the site it came from
  at?: string,           // the site's own time for it, ISO 8601
  fingerprint?: string,  // a hash of what the site sent
  files?: FileRef[] }    // from ctx.saveFile
// or "seen again, keep what is stored":  ctx.keep(id, target?)

// ctx.fetch(url, { headers?, conditional?, accept?: number[] })
// ctx.render(url, { waitFor?: string, accept?: number[] })   // needs uses: ["browser"] in defineSource
{ ok: true, status, text, bytes, json(), headers, url, unchanged }
{ ok: false, failure }   // already a failure kind: return ctx.fail(res.failure)
// `accept: [404]` returns that status as ok: true in place of a failure.

// ctx.ok(records, { coverage?, cursor?, account?, finished?: { reason } })
// coverage: "complete" (the default) or { targets: { <name>: "ok" | failure } }
// account: whose login the page showed, checked against the card's `account`

// Failure kinds
{ kind: "auth-required", reason: "logged-out" | "wrong-account" | "second-factor", fixableBy: "person" | "credential" }
{ kind: "blocked" | "changed" | "unreachable" | "gone" | "needs-review", detail: string }
{ kind: "rate-limited", retryAfter?: string }
```

The record schema is a JSON Schema file,
`_config/sources/schemas/<name>.schema.json`. Views pick sources by it.

Create the source (below), then test the recipe against saved responses
before you run it for real:

```
src/tricks/scripts/postings/fixtures/first-read/responses.json   { "<url>": { "body": "…" }, "<url2>": { "status": 500 } }
src/tricks/scripts/postings/fixtures/first-read/expect.json      { "kind": "ok", "ids": ["acme:1"] }
```

`bbx source test <Name>` runs every case of a trick recipe with the source's
params (a built-in recipe has no box fixtures). Each
`ctx.fetch` and each `ctx.render` is answered from `responses.json` (for a
rendered page, record the HTML that `bbx source render` saved, with `file`), and a URL the case does not
list fails; a request the recipe makes any other way is not intercepted, so
fetch only through `ctx.fetch`. A recorded response is `{ status?, headers?,
body }` or `{ file: "page.html" }` (a file in the case directory).
`expect.json` is `{ kind, ids?, known?, cursor?, now?, sameFingerprintsAs? }`:
the result kind, the record ids in the order returned, and what the recipe
is given: its stored ids (`known`: id to fingerprint) and its `cursor`, for
a case about a later run, and `now`, the time it sees as `ctx.now`
(`"2026-03-01T08:00:00Z"`; without it, the box's clock). A recipe that puts today's date in a URL needs
`now`, or its recorded URL matches on one day only. Keep a case for "an
item left the list" and one for "the page changed".

A fingerprint that moves when nothing real changed sends a false change to
every watch. Find what moves on the page (a view counter, a rotating photo
credit, "3 months ago", a copyright year) and leave it out of the
fingerprint. Then prove it with two cases: record the page twice, some
time apart, and give the second case `"sameFingerprintsAs": "<first
case>"`. It fails when a record both cases return has a different
fingerprint. To check against the live site, run `bbx source run <Name>
--dry-run` some hours after a real run: it reads the site afresh,
saves nothing, and prints each difference from the stored records as a
change, with `before` and `after` for a `changed` record. Do both before `bbx source start`.

To typecheck a recipe, run `pnpm exec tsc --noEmit` in the box:
`beebox/sources` and `beebox/schema` carry their types.

Create the source, test, and run it once:

```bash
bbx source create jobs --recipe postings --schema posting --returns full-set \
  --params-json '{"companies":[…]}' --every 6h --retain-age 90d --body "Marisol's job search."
bbx source test jobs
bbx source run jobs        # the first run is a baseline: no record is announced as new
bbx source status jobs
# write and try the watches (below), then:
bbx source start jobs
```

## Watches

A watch is a scheduled script that runs one of the two commands below. Each
keeps its own place in the source's changes, so a second reader (a Sunday
roundup beside daily alerts) is a second watch in a schedule of its own.

**When something appears or changes:**

```yaml
# _config/schedules/jobs-design-watch.scheduled-script.card
cron: "15 * * * *"
runs: >-
  bbx source watch jobs --kind added --match title=design --each --or-skip --
  sh -c 'bbx notify "New design role: $BBX_RECORD_TITLE ($BBX_RECORD_COMPANY)" --target chat:new'
```

`watch` remembers the last change it handled. A new watch starts
from the moment its schedule card was created: it does not replay older
changes. `--kind` takes
`added`, `changed`, `gone`, `ended`, `returned` or `status`. `--match text`
or `--match field=text` keeps record changes that contain the text.
`--each` runs the command once per change, with the change as JSON on stdin
and its parts in the environment: `BBX_CHANGE_KIND`; `BBX_CHANGE_ID` (record
changes); `BBX_CHANGE_TARGET` (when the change names a target); and
`BBX_RECORD_<FIELD>` for each top-level text or number field of the record
(the field name in capitals, other characters as `_`: `filed_date` is
`BBX_RECORD_FILED_DATE`).
Read a true/false or nested field from the JSON on stdin. Each line there
is one change: `{ seq, at, kind, id, target? }` plus `data` (for `added`,
`gone`, `ended`), `before` and `after` (for `changed`), `data` and `before`
(for `returned`), or `status` and `detail` (for `status`). A command that fails sees the same change on the
next run, so a missed notice is sent later. The command must exit 0 when it
looked and found nothing to do.

A watch passes at most 50 changes a run with `--each`, or 500 without
(`--max <n>`). Over that it passes nothing, tells the person once, and stays
on hold: a site that renumbered its items would send a notice for each.
`bbx source status` says HELD. Look at `bbx source changes <Name>`, then edit
the command on the schedule card: a higher `--max` to pass them, or
`--after <position>` (status prints it) to skip them.

**Before a date (a reminder):**

```yaml
cron: "0 8 * * *"
runs: >-
  bbx source due library --field due --within 2d --max-age 2d --or-skip --
  sh -c 'bbx notify "Due $BBX_RECORD_DUE: $BBX_RECORD_TITLE" --target chat:new'
```

`due` reads the stored records, never the site. It runs the command once per
record and date, and skips a record that is missing or that the person dismissed. A date with no
time (`2026-12-10`) counts as that whole day by the box's own calendar. A command that fails is tried
again on the next run while the date is still inside the window. Always give
`--max-age`: when the source has not been read for that long, the watch
says it cannot tell, in place of staying silent.

`--match` tests the record as it is now (`after`, for a change). A record
that stops matching is not passed; to act on that, match more widely and
compare `before` and `after` in the command. For a test `--match` cannot express (Thursday evening, under
1,500), have the recipe put the answer in a field (`weekday`, `evening`)
and match that, or test in the command. A watch passes a change when it
runs, which can be long after the site changed (an outage, a late run).
When only a still-true fact is worth a notice, the command checks first:
`bbx source records <Name> --id "$BBX_CHANGE_ID" --max-age 15m` exits 3
when the last read is older than that, with the reason on stderr and
nothing on stdout.

`bbx notify --target` says where a tap lands in the box (`chat:new`,
`card:<path>`); it does not take a web address. Put an outside link in
`--body`. A watch that runs only when there are changes (`--or-skip`)
cannot say "I could not read the site today": for a roundup that must, add
`--kind status` to the kinds, or check `bbx source records <Name>
--max-age <d>` first.

Try a watch before the source is started:
`bbx source watch <Name> … --dry-run -- <command>` (and the same on `due`)
runs the command for real, with `bbx notify` printing its notice and
sending nothing, and does not move the watch's position. When no change is
waiting it uses the latest matching change, or a stored record as a sample
`added` change. Anything else the command does (writing a card or a
calendar file, starting an agent) still happens. The command's environment
has `BBX_NOTIFY_DRY_RUN=1` for a command that wants to hold those back.

A scheduled watch over a `building` source does not run its command, prints
what it would have received and keeps no position, so a source can stay
`building` for days while its schedules run.

Try a scheduled trick that reads `bbx source records` as
`BBX_NOTIFY_DRY_RUN=1 bbx trick <name>`, and write its schedule card only
when it works. No other variable you set reaches a trick: pass a test mode
as an argument.

The command also gets `BBX_SOURCE_LATEST` (`ok`, or the failure kind of the
source's latest run) and `BBX_SOURCE_AS_OF` (its last good read), so a
roundup can say "I could not read the list today".

To write a card from a watch (a todo, a calendar entry), make the command a
trick or a `bbx create` call. A calendar event is an `.ics` file the script
writes; `box-docs/card-calendar.md`, "Writing an event from a script", says
where, how to change one and how to remove one. Use an agent in a watch only when the decision
needs judgment (`bbx judge`), and never for every run.

## A reader that is not a watch

When something other than a schedule does the work (a publish that lists what
is new since the last one, a card you write when asked), it keeps its own
place:

```bash
bbx source changes jobs --json --after k3f9a2c1:971   # { position, gap, changes }
```

Do the work, then save the new `position` *in what you made* (a field on the
changelog card), in the same commit. If the work fails, nothing is saved and
the next run covers it. Start from the position `bbx source status` prints to
read only what comes next. Copy a position as it is. `gap` says why some
changes may repeat or are lost (pruned, or the store was rebuilt).

## Reading a source yourself

```bash
bbx source list                         # every source and its state
bbx source status jobs                  # what is failing and since when, each target, who reads it and how far, the last runs
bbx source records jobs                 # a header line with asOf, then one JSON line per record: id, data, at, firstSeen, lastSeen, files. Gone records need --include-gone; warnings are in status
bbx source records jobs --at 2026-03-01 # a best-effort view of an earlier time; it says when the change log does not reach back
bbx source changes jobs                 # the change log; the position to save goes to stderr
bbx source mark jobs acme:1 dismissed   # the person's mark: seen, dismissed or starred
```

In a view, match `_config/sources/*.source.card` and call
`readSourceRecords(card, readFile)` from `beebox/view-widgets`. Hide
`dismissed` records unless the view is about them. Marks belong to the
record, not to a person: two people who tick separately need a mark name
each, and there are three names. Show `asOf` when the
source is failing, so old records are not read as current; for a source with
targets, `targets` gives each target's own `asOf` and failure.

## When a source fails

`bbx source status <Name>` names the failure. A failing source keeps its
last records.

| Failure | Meaning | What happens | What you do |
|---|---|---|---|
| `auth-required` | The site wants a login, or refused the token the recipe sent | The person gets one notice | Nothing to the recipe. The person renews the token the recipe uses; the next run resumes. Logging in to the box browser does not help yet (see Limits) |
| `changed` | The page no longer has what the recipe expects | The `source-repair` procedure runs once, for every target that failed in that run. Still failing a day later, or broken again within the day, the person gets a notice | If asked: repair as that procedure says, as a candidate, with `--dry-run` |
| `blocked` | The site refuses the box | One notice | Tell the person. Do not work around a block |
| `needs-review` | A read that cannot be trusted: the recipe said so, or more than half of the records were not in it | As `changed`. `bbx source status` shows the `detail` | Look at the site. When it really shows the short list (the term ended), count it and run `bbx source run <Name> --accept-drop "<target>" --remaining <count>`; you decide this, not the person. Otherwise repair the recipe |
| `gone` | The page no longer exists | Whole source: one notice, and the source is marked gone. One target: the repair procedure looks for its new address | Ask whether there is a new address |
| `unreachable`, `rate-limited` | The site is down or slowing us | Nothing for a day, then one notice | Usually nothing. For `rate-limited`, lower the cadence |

"It read 17 of 20 companies" means three targets failed. Their postings are
untouched, not gone, until those companies are read again.

A target you take out of the params stops being read. Its records are kept
but no longer count as current (views and `due` leave them out);
`bbx source status` says the recipe no longer reads it and since when. The
card's retention then applies to them from that day.

A source's `responses` field replaces a default, per failure kind, with
`notify` (a notice at once) or `none`.

## Limits

- **No browser logins yet.** A recipe fetches URLs. It cannot read a page
  that needs the login the box browser holds, and the `session` and
  `account` fields do not give it one. For a site with a login, say so, and
  offer what works: a feed or data URL that needs no login, a token the
  site issues (a trick secret the recipe sends as a header), an email the
  site sends, or you reading the page in the box browser when asked.
- **A rendered read only reads.** `ctx.render` returns a public page after
  its scripts ran ("A page built by scripts"). It cannot log in, click,
  type or scroll. A page that shows its items only after one of those needs
  its data URL; if there is none, a source cannot read it.
- One source has one recipe, one record schema and one `returns`. Sites
  whose lists mean different things are separate sources.
- **Pictures.** `ctx.saveFile` keeps a fetched image with its record.
  `bbx judge` reads text, not images, and a notice carries text and a
  link, not a file: a watch can link to the record's file (which is
  deleted with its record; copy one that a card keeps), and "tell me
  when the picture shows X" needs you to look at the file yourself.
- `--until` stops the runs and says nothing. For "tell me if it never
  happened", add a one-time schedule at the end date that reads the
  records and the source's status and sends the closing message.
- To show records of
  different shapes together, use a view over several sources.
- A watch does not write to a site either. Renewing, booking and buying are
  done in the box browser with the person.
- Records are not cards and are not in search. To keep one, write a card
  from a watch or by hand.

## Ending a source

`bbx source stop <Name>` stops it and keeps its records;
`bbx source start <Name>` resumes it. Stop disables the
source's schedule and the watch schedules whose command names the source
directly; it leaves a schedule that also reads another source on, where the
commands over this one do nothing. Disable by
hand a watch that reaches it through a script. A recipe ends its own source
by returning `ctx.ok(records, { finished: { reason: "delivered" } })`: the
source stops being read, and its watches keep running so the last change is
delivered; disable them afterward. To remove a source, `bbx rm` its card,
its schedule card and its watches' cards. Once a month the `source-review`
procedure looks at sources that keep failing, went quiet or were never
finished, and asks the person before it slows or stops one.
