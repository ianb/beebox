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
| "Tell me when any of these N places posts X" | **One** source whose recipe reads all N as *targets*; one watch. Not N sources |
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
```

That is the whole setup. Every source states its retention: which records
are kept after they leave the site. There is no default.

| Flag | Card field | Keeps |
|---|---|---|
| `--retain-age 90d` | `retention: { records: { age: 90d } }` | A record for 90 days after it left |
| `--retain-count 100` | `retention: { records: { count: 100 } }` | At most 100 records; those still on the site come first |
| both | `{ age: 90d, count: 100 }` | Whichever keeps fewer |
| `--retain-all` | `retention: { records: all }` | Every record |

A record "left" when it was marked gone, when it scrolled off a `recent`
list, or when its target was taken out of the params. A record still on the
site is never dropped. Pick from what the person will ask later: "what did
that blog post last month say" needs the record kept; a busy feed nobody
looks back on can keep a small count. Check a site for a feed (`<link rel="alternate">` in
the page head, `/feed`, `/rss`, `/atom.xml`) before you write a recipe.

## Before you write a recipe: find the data URL

Most sites publish their data in a form that needs no page scraping. Look
once, by hand, and put the URL you found in the source's `params`:

- A feed (RSS or Atom): use `--recipe feed`.
- WordPress events: `/wp-json/tribe/events/v1/events`.
- Squarespace: add `?format=json` to a collection URL.
- A calendar: an `.ics` link.
- A published Google Sheet: its CSV export URL.
- A page with JSON-LD: a `<script type="application/ld+json">` block.
- A job board or shop: the JSON request the page itself makes.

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
- **Be polite.** One request per URL per run. `ctx.fetch(url, { conditional: true })`
  sends the validators the site gave last time (when it gave any). When the
  answer has `unchanged: true` and that one URL is everything the source
  reads, return `ctx.unchanged()`. In a recipe with several URLs, read each
  one in full (no `conditional`): an unchanged answer has no body, so the
  recipe could not list that target's records.
- A record of something with a date that passes (a class, an event) goes in
  a source with `ends: <date field>`: when it leaves after its date it has
  `ended`, which a watch for disappearances ignores.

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
`ctx.fetch` is answered from `responses.json`, and a URL the case does not
list fails; a request the recipe makes any other way is not intercepted, so
fetch only through `ctx.fetch`. Keep a case for "an item left the list" and
one for "the page changed".

Create the source, test, and run it once:

```bash
bbx source create jobs --recipe postings --schema posting --returns full-set \
  --params-json '{"companies":[…]}' --every 6h --retain-age 90d --body "Marisol's job search."
bbx source test jobs
bbx source run jobs        # the first run is a baseline: no record is announced as new
bbx source status jobs
```

## Watches

A watch is a scheduled script. Use these two commands; do not pipe
`bbx source changes` into a filter, because that keeps no position and loses
or repeats changes.

**When something appears or changes:**

```yaml
# _config/schedules/jobs-design-watch.scheduled-script.card
cron: "15 * * * *"
runs: >-
  bbx source watch jobs --kind added --match title=design --each --or-skip --
  sh -c 'bbx notify "New design role: $BBX_RECORD_TITLE ($BBX_RECORD_COMPANY)" --target chat:new'
```

`watch` remembers the last change this schedule handled. A new watch starts
from the moment its schedule card was created: it does not replay older
changes. `--kind` takes
`added`, `changed`, `gone`, `ended`, `returned` or `status`. `--match text`
or `--match field=text` keeps record changes that contain the text.
`--each` runs the command once per change, with the change as JSON on stdin
and its parts in the environment: `BBX_CHANGE_KIND`; `BBX_CHANGE_ID` (record
changes); `BBX_CHANGE_TARGET` (when the change names a target); and
`BBX_RECORD_<FIELD>` for each top-level text or number field of the record.
Read a true/false or nested field from the JSON on stdin. A command that fails sees the same change on the
next run, so a missed notice is sent later. The command must exit 0 when it
looked and found nothing to do.

**Before a date (a reminder):**

```yaml
cron: "0 8 * * *"
runs: >-
  bbx source due library --field due --within 2d --max-age 2d --or-skip --
  sh -c 'bbx notify "Due $BBX_RECORD_DUE: $BBX_RECORD_TITLE" --target chat:new'
```

`due` reads the stored records, never the site. It runs the command once per
record and date, and skips a record the person dismissed. A date with no
time (`2026-12-10`) counts as that whole day by the box's own calendar. A command that fails is tried
again on the next run while the date is still inside the window. Always give
`--max-age`: when the source has not been read for that long, the watch
says it cannot tell, in place of staying silent.

To write a card from a watch (a todo, a calendar entry), make the command a
trick or a `bbx create` call. Use an agent in a watch only when the decision
needs judgment (`bbx judge`), and never for every run.

## Reading a source yourself

```bash
bbx source list                         # every source and its state
bbx source status jobs                  # what is failing and since when, each target, the last runs
bbx source records jobs                 # the records, after a header line with asOf
bbx source records jobs --at 2026-03-01 # a best-effort view of an earlier time; it says when the change log does not reach back
bbx source changes jobs --after 0       # the change log
bbx source mark jobs acme:1 dismissed   # the person's mark: seen, dismissed or starred
```

In a view, match `_config/sources/*.source.card` and call
`readSourceRecords(card, readFile)` from `beebox/view-widgets`. Hide
`dismissed` records unless the view is about them. Show `asOf` when the
source is failing, so old records are not read as current; for a source with
targets, `targets` gives each target's own `asOf` and failure.

## When a source fails

`bbx source status <Name>` names the failure. A failing source keeps its
last records.

| Failure | Meaning | What happens | What you do |
|---|---|---|---|
| `auth-required` | The site wants a login | The person gets one notice | Nothing to the recipe. The person logs in; the next run resumes |
| `changed` | The page no longer has what the recipe expects | The `source-repair` procedure runs once; another repair needed for the same source within a day sends a notice instead | If asked: repair as that procedure says, as a candidate, with `--dry-run` |
| `blocked` | The site refuses the box | One notice | Tell the person. Do not work around a block |
| `gone` | The page no longer exists | Whole source: one notice, and the source is marked gone. One target: the repair procedure looks for its new address | Ask whether there is a new address |
| `unreachable`, `rate-limited` | The site is down or slowing us | Nothing for a day, then one notice | Usually nothing. For `rate-limited`, lower the cadence |

"It read 17 of 20 companies" means three targets failed. Their postings are
untouched until those companies are read again. They are not gone. Each
failed target gets its own response from the table above.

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
- One source has one recipe and one record schema. To show records of
  different shapes together, use a view over several sources.
- A record the card's `retention` drops is forgotten: if the site lists it
  again, it is announced as new.
- A watch does not write to a site either. Renewing, booking and buying are
  done in the box browser with the person.
- Records are not cards and are not in search. To keep one, write a card
  from a watch or by hand.

## Ending a source

`bbx source stop <Name>` stops it and keeps its records. It disables the
source's schedule and the watch schedules whose command names the source
directly (`bbx source watch <Name>`, `bbx source due <Name>`); disable by
hand a watch that reaches it through a script. A recipe ends its own source
by returning `ctx.ok(records, { finished: { reason: "delivered" } })`: the
source stops being read, and its watches keep running so the last change is
delivered; disable them afterward. To remove a source, `bbx rm` its card,
its schedule card and its watches' cards.
