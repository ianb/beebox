---
title: "Collection views are badly defined — there is no first-class view over a set of cards"
workstream: collection-views
area: beebox
needs: [design]
labels: [views, cards, plugins]
filed-by: agent
discovered-by: Ian
discovered-in: main session — while defining what a plugin may contain
---

Boxholder, listing what a plugin should be able to contribute: *"New view types
of collections (these are badly defined currently, I guess we need an issue for
that)."*

He is right, and the vagueness will be inherited by the plugin design unless it
is settled first — a plugin cannot contribute a kind of thing the system has no
name for.

## What exists today, and why none of it is quite this

Three unrelated mechanisms currently do collection-shaped work:

- **A filesystem directory listing** — `src/frontend/src/renderers/directory.tsx`
  renders whatever is in a directory. Structural, not semantic: it knows about
  paths, not about what the cards mean.
- **Card types that happen to enumerate** — `todo-view`, `nav`,
  `tab-arrangement` each model a collection *as a card*, with their own schema
  and renderer. Every new collection shape therefore costs a card type.
- **Views attached to a card** — a view is `?view=foo` on a card path (the
  standalone card-less view was deliberately removed, letting the `view:` scheme
  die). So a view always hangs off exactly one card.

Nothing here expresses **"a view over a set of cards selected by something"** —
every recipe, this month's memos, everything tagged a certain way. The closest
you can get is to create a card whose *content* is the collection, which means
the selection is authored by hand rather than derived, and it goes stale.

## Why this matters beyond tidiness

- **It is the natural shape for a domain plugin.** A recipes plugin wants a
  recipe *index*; an education plugin wants a course roster. Under the current
  model each has to invent a card type to hold a list, which is why collection
  card types keep accreting.
- **The search index already knows how to select cards** (`bbx search`, Orama).
  A collection view is arguably a saved query plus a rendering, and most of the
  machinery exists.
- **The card-anchored constraint was a deliberate simplification** — views
  attach to cards so that every view has an address and an owner. A collection
  view has to either respect that (hang off an index card) or make a principled
  exception. That choice is the design.

## What the design has to settle

- **What selects the set.** A query, a directory, a card type, a tag, an
  explicit list? Derived selection is what makes it not-stale; explicit lists
  are what make it predictable.
- **Where it lives, given views attach to cards.** Either a collection view is
  a view on an *index card* — preserving the invariant, at the cost of a card
  existing to be pointed at — or collection views are a second kind of thing
  with their own addressing. Do not let this get decided by accident.
- **What a plugin contributes**: the renderer, the selection, or both? A plugin
  shipping "a way to display a set of recipes" is different from one shipping
  "the set of recipes".
- **Whether the existing collection-ish card types collapse into it.**
  `todo-view`, `nav`, and `tab-arrangement` may be three instances of the
  general thing, in which case this is a consolidation rather than an addition —
  and that is the version worth wanting.

## Design direction (boxholder, 2026-08-19)

**Two kinds of query, not one.**

- **Conventional / static** — a shape you don't author: *all `**/*.image.card`,
  anywhere in the box, so long as any exist*. Zero configuration; the collection
  simply exists when the box has content for it, and doesn't when it doesn't.
- **Reified** — a query you create and keep: a union of directories, or
  something fancier, fed into a collection view.

The first covers the common case for free and is the one that makes a card type
feel first-class the moment it appears. The second is the escape hatch for a
collection nobody could have anticipated.

**The view is typed, and the query has to satisfy it.**

> The collection view would need to be typed as to what it could accept (if your
> query gave unrenderable items, that's not very helpful).

This is the load-bearing constraint, and it is what stops the feature becoming
"arbitrary query, arbitrary render, hope for the best". A collection view
declares what it can display; a query that would feed it something else is an
error at authoring time, not a broken page.

**Worth knowing: the vocabulary for this already exists.** Box-local views
already declare `export const rendersCardTypes = ["<type>"]`, and
`useCardViewBinding` (`src/frontend/src/lib/view-bindings.ts`, used from
`FileView.tsx:344-360`) binds them ahead of the built-in renderers — with
`bbx view-lint` enforcing that every view attaches to a type. So single-card
views are already typed and already pluggable. A collection view is plausibly
the same declaration widened from "the type I render" to "the types I accept a
set of", which would make this an extension of a working mechanism rather than
a new one.

**Maybe the view ships its own queries.**

> Maybe the collection view just ships with its own built-in queries.

This is the cheapest coherent version and worth trying first: a collection view
carries the queries it knows how to satisfy, so the type contract is trivially
held (the view wrote the query), and there is no separate query object to
design, address, or store. Authored queries then become a later addition for the
cases the shipped ones miss — rather than the foundation everything else waits
on.

If that holds, the first shippable slice is small: a view that declares the
types it accepts and a built-in convention query, appearing only when the box
has matching cards.

## Eclectic collections: the label is part of the thing (2026-08-19)

> How do I say "here's some images untriaged, here's some other images" and have
> that idea show up in the render? Not necessarily that triage/untriaged is
> something the image collection has any concept of, but bare collections
> aren't that interesting, everything can use a label.

This is the sharpest constraint yet, and it changes the model. A collection is
not a query — it is **(label, query, view)**, and several of them compose on one
surface. The label carries the meaning the query cannot: *untriaged* need not be
a concept the image collection knows about, it is what **this instance** of the
collection is for.

That also means the same query can appear twice with different labels and
different filters, and that is a normal thing to want rather than a degenerate
case.

## Prior art — query-as-link is a real tradition, mostly outside HTML

The boxholder's guess (`<a collection-href="**/*.image.card">`, "an alternate
hypertext from HTML", "Xanadu?") is well-founded. Four strands worth reading:

- **[XLink extended links and linkbases](https://www.w3.org/TR/xlink11/)** — a
  link may connect an *arbitrary number* of resources rather than two, and the
  links can live in a **linkbase** separate from the documents. The conceptual
  move is exactly the one here: a link stops being a pointer at one place and
  becomes a relation over a set.
- **[Microcosm / open hypermedia](https://mprove.de/visionreality/text/2.1.13_microcosm.html)**
  (Southampton, 1990s) — the closest match to the instinct. It has **generic
  links** (a link from a string *wherever it appears*) and **computed links**
  (content-based retrieval), with all link information held in a separate link
  service while documents stay in their native formats. A link that is a query,
  built and shipped thirty years ago. Technical overview (architecture, the
  three link kinds, their own open problems): Davis, Heath, Hill & Wilkins,
  [MICROCOSM: An Open Hypermedia Environment for Information Integration](https://eprints.soton.ac.uk/250713/3/index.html)
  (1992).
- **[TiddlyWiki filters](https://tiddlywiki.com/static/Filters.html) with the
  [list widget](https://tiddlywiki.com/static/ListWidget.html) and
  [transclusion](https://tiddlywiki.com/static/TranscludeWidget.html)** — the
  living, working version of the proposed markup: a filter expression selects
  tiddlers, the list widget renders them, a template controls how each item
  looks. This is very nearly `<a collection-href>` with the render half solved.
- **Obsidian Dataview and Notion linked database views** — the mainstream
  instances. Notion is the direct answer to the labelling question: one page
  holds several *filtered views of the same source*, each with its own title and
  display type, which is precisely "untriaged images, then other images".

Xanadu's contribution is adjacent rather than central — **transclusion**
(content included by reference rather than copied) is about how an item appears
in two places at once, not about selecting a set. Worth knowing, not the model
to copy.

### The particulars, since the shapes matter

**XLink** builds a multi-ended link out of three element roles. Locators name
the endpoints and give each a label; arcs connect labels; the whole thing sits
in one container element:

```xml
<courseload>
  <person xlink:href="students/patjones62.xml" xlink:label="student62" />
  <course xlink:href="courses/cs101.xml"       xlink:label="CS-101"   />
  <go     xlink:from="student62" xlink:to="CS-101" xlink:title="Course enrollment" />
</courseload>
```

`xlink:type` takes `extended` (the container), `locator` (a remote endpoint),
`arc` (a traversal rule), `resource` (a local endpoint), `title`, and `simple`
(the two-ended shorthand HTML's `<a>` falls into). The useful move for us:
**endpoints are labelled, and the relation between them is a separate element**
— when several locators share a label, one arc creates several traversals. That
is a set-valued link built out of naming rather than out of a query, and it is a
different way to reach the same place.

**Microcosm** graded links by *how much of the anchor is bound*:

- **specific** — from an object at a particular point in a particular document
- **local** — from an object at *any* point in a particular document
- **generic** — from an object at any position in *any* document

The generic link is the one to steal: authored once from a string, followable
from every occurrence anywhere, including in documents imported later. That is
a rule rather than a pointer, and it is the same instinct as
`**/*.image.card` matching whatever exists — a link whose extent is determined
at read time rather than write time. Alongside these it had **computed links**
(content-based retrieval). All link information lived in a linkbase separate
from the documents, which stayed in their native formats.

**How it actually expressed a link: not as syntax at all.** From the 1992 report
(Davis, Hall, Heath, Hill, Wilkins — CSTR 92-15, fetched via a browser; the
eprints host blocks plain fetches):

> No mark-up is imposed on the information, so that all data is accessible to,
> and editable by, the application that created it. Instead all information
> concerning links is stored in link databases or **linkbases**.

A link is resolved by **message passing through a filter chain**. A viewer sends
a tagged message ("the user selected this, and chose this action"); the message
passes through a chain of independent filter processes, each of which may block
it, pass it, modify it, or add new messages; whatever survives reaches the **Link
Dispatcher**, which offers the available actions to the user. **Linkbases are
themselves filters in that chain** — a linkbase receiving a follow-link message
looks the source up and returns destination details.

The message format is the part worth stealing:

> we have adopted a **tagged ASCII message format**. Any viewer or filter may
> introduce any tag and data it likes into the message, and any filter will
> respond to the tags it knows and **ignore the rest**.

Extensible by construction, and tolerant by default — a new participant adds
tags without coordinating with anyone. (Transport was DDE on Windows, Apple
events on the Mac, sockets on Unix.)

Three further details that bear directly on this issue:

- **Computed links could be materialized.** They ranged "from simple string
  search techniques through to full information retrieval", and once computed
  you could follow one immediately *or* write it into the linkbase, after which
  it was "subsequently indistinguishable from a manually created link". A query
  that can be frozen into an explicit link — which is exactly the
  conventional-versus-reified pair from the section above, with a documented
  path between them.
- **Several linkbases at once.** A common setup was one author-supplied linkbase
  over a document set plus a personal linkbase per user for their own links and
  annotations, extensible to shared workspaces, with access control left to the
  OS.
- **Link scope was editable as an operation.** They shipped a tool to merge
  linkbases, drop references to deleted files, and *change the scope of links* —
  i.e. promote a specific link to local or generic after the fact.

Still not found, and not guessed at: the on-disk record layout of a linkbase.
The paper specifies the *message* format and the architecture, not the storage
schema.

**Two empirical findings from the same paper, both awkward and both useful:**

- **People navigated by directory anyway.** "Even when using a heavily linked
  set of documents with many buttons, users still tended to use the directory
  structure as a significant method of accessing information." Their response
  was a file browser with user-defined keyword attributes. For a system whose
  substrate *is* a filesystem, that is worth sitting with: the tree is not a
  fallback people abandon once given links.
- **Out-of-band links are invisible, and finding them is the hard part.** With
  no markup there is no bold text to signal that something is live. Their
  working answer to `show-links`: the user selects a region, and the filter
  **splits it into words and word-pairs and fans them out as follow-link
  messages**; the linkbases answer, and every hit appears in the dispatcher
  *alongside the source text that matched*. A search implemented as many small
  queries rather than one.

**Materialization is lossy in one direction.** A computed link written into the
linkbase becomes indistinguishable from an authored one — which also means it
stops tracking its query. Freeze `**/*.image.card` into an explicit set and
images created afterwards do not join it. So conventional and reified are not
merely two authoring conveniences: they differ in whether the collection keeps
answering the question. Any "save this collection" affordance should be honest
about which one it produces, and ideally allow the reverse (loosen a frozen set
back into the rule that made it).

**A framing worth keeping (boxholder): Microcosm has a COME FROM.** The document
never declares itself a link source; a linkbase elsewhere declares "I come from
that string." Control lives at the destination, and a generic link is the
wildcard form — come from any occurrence, in any document, including ones not
yet written.

That is why `show-links` was their hardest UI problem rather than an
afterthought: you cannot read a document and know what is live, so they had to
build a tool that asks *does anyone come from here?* It also names the price
they were paying it for — principle (d), no distinction between readers and
authors. COME FROM is what lets a reader add links to documents they cannot
edit.

Which turns into a decision procedure here. `![...](collection-link)` written in
a card is GOTO: legible on sight, travels with the document, requires write
access to it. An out-of-band collection is COME FROM: works over files nobody
can annotate, survives content it does not own, and is invisible until
something asks.

**The tension worth noticing.** Microcosm put every link out-of-band precisely
so documents stayed untouched and editable by their native applications.
TiddlyWiki and the `![...](collection-link)` idea put them inline. Both are
coherent; they trade differently. Inline is legible in the source and travels
with the document; out-of-band lets the same content carry different link sets
for different readers, and lets links exist over files you cannot annotate —
which for a box would mean collections over cards *and* over ordinary files it
merely holds.

### Link or transclude — the same reference, two verbs

Boxholder's observation: Notion is as much about transclusion as about
collection linking, and if there is a collection link then
`![...](collection-link)` is its transcluded form.

That is a clean way to keep the two apart without inventing a second syntax.
Markdown already distinguishes *refer to* from *embed* by one character, and
readers already know it. A collection reference could inherit exactly that: the
link form navigates to the collection, the embed form renders it inline where
it is written.

It also localizes the label question — an inline collection is written in a
document, so it has somewhere natural to carry its heading, which the
free-standing case does not.

The consistent lesson across all four: **the query, the rendering, and the
labelling are three separate things**, and systems that fuse them get stuck.
TiddlyWiki keeps filter / widget / template apart; Notion keeps source /
view-type / view-title apart.

## Mixed types, and "I can't render this"

> Mixed type content is often interesting and good. A directory is one form of
> it. Maybe every collection view should accept every type, and just try its
> best (with a genuine capability to say "I can't render this", like if there's
> zero images).

This softens the typing constraint from the section above, and the two reconcile
into something better than either: a collection view **accepts anything**,
declares what it renders *well*, degrades per item, and can say honestly that it
has nothing to show.

That is already how single-card rendering works here — renderers register with a
priority and `renderers/builtins.tsx` is the low-priority fallback that shows
raw source for anything unclaimed. So per-item graceful degradation is the
established pattern, not a new mechanism. A collection view refusing the whole
set (zero images for an image-shaped view) is the one genuinely new signal, and
it connects to the "does an empty result hide the view" question below.

Worth noting a directory is the existing proof that mixed-type collections are
useful — it is a collection view that accepts everything and renders each item
by whatever knows how.

## Open questions this raises

- **Where does a conventional collection live in the URL space**, given views
  attach to cards? "All images anywhere" has no card to hang off. This is the
  crux from the section above, and the conventional-query case makes it
  unavoidable rather than theoretical.
- **What is the query language?** `bbx search` already selects cards (Orama,
  full-text plus vector). A glob over card types is a different axis from a
  text query, and "union of directories" is a third. Whether these are one
  language or three matters more for the reified case than the conventional one.
- **Does an empty result hide the view or show an empty state?** The
  "so long as any exist" phrasing suggests hide — which is a real behavioral
  choice, and different from how single-card views work.

Related: [plugins and the medium/content line](../closed/exploration/2026-08-19-plugins-and-the-medium-content-line.md),
which is where this came up and which is blocked on it for the "views" half.

## Read: TiddlyWiki, in full (2026-08-19)

The TiddlyWiki strand above was researched properly against the source —
[`research/tiddlywiki/`](../../research/tiddlywiki/README.md). Four findings
change what this issue should decide.

**A collection is not an object there, and the sugar proves it.** The docs give
the desugaring explicitly: `{{{ [tag[mechanism]]||TemplateTitle }}}` expands to
`<$list filter="[tag[mechanism]]"><$transclude tiddler="TemplateTitle"/></$list>`.
Selection, iteration, and per-item rendering compose; nothing named "collection"
exists anywhere in the system. That is direct support for the cheapest version
already proposed here — a view that ships its own queries — and an argument
against introducing a stored collection object before one ships.

**Per-item type dispatch belongs below the collection.** The list widget knows
nothing about item types. Type dispatch is a separate mechanism (a *cascade*)
reached through the item template. So "accepts everything, degrades per item"
is not a softening of the typing constraint, it is what falls out of keeping
type knowledge in the renderer chain — which is where ours already lives
(`file-type-registry.ts`). The typing that stays useful is the view declaring
what it renders *well*, which is `rendersCardTypes` widened, exactly as guessed
above.

**The conventional/static query already exists there, and the label comes free.**
`$:/core/ui/MoreSideBar/Types` is one nested pair of list widgets: an outer list
over distinct values of the `type` field, a label that is the group key
rendered, an inner list re-querying members of that group. Groups that occur,
exist; no configuration anywhere. Group-by-a-field is a smaller and
better-defined first feature than a query language, and it yields the label as a
by-product. It does not solve the *authored* label ("untriaged") — for that
TiddlyWiki makes you write two sibling list blocks by hand, and nothing in the
system knows they are two views of one source. The `(label, query, view)` triple
in this issue is a stronger claim than TiddlyWiki makes; the gap is real and
ours to fill.

**Neighbor-relative ordering instead of priority numbers.** TiddlyWiki's rule
chains are ordered by per-item `list-before` / `list-after` fields naming a
*neighbor*, over a derived default order. Worth taking for the renderer chain
(where `priority: 50` is currently a guess) and for hand-arranging a
mostly-derived collection without it becoming a hand-authored list.

Two things explicitly do not transfer: a collection there has no address (it is
markup inside whatever tiddler contains it), and nothing can be checked before
it runs. Our card-anchored `?view=foo` invariant is the better choice and should
hold — which leaves the open question above unchanged and unhelped: where a
conventional collection lives in URL space when there is no card to hang it off.

## What a first-time user asked for, unprompted (journey B, 2026-08-24)

The abstraction above has a concrete shape, and a walker who had never seen the
product named it as the top thing they wished they had, after an evening of
cataloguing a drawer into 20 record cards:

> *"A way to see, on one screen, **all my containers and how many things are in
> each** — so I can tell at a glance what I've done and what's left. Right now
> 'what have I actually catalogued?' is a question I have to ask in words."*

Two details worth keeping:

- **They could get the answer** — the agent answers it well in chat. What they
  wanted was to *see* it without asking, and to see progress: done versus left.
- **It is a count over a set**, which is the same missing primitive as
  [counts living in prose](../closed/bugs/2026-08-24-agent-records-counts-in-prose-though-measures-exists.md).
  A collection view that cannot say how many things are in a container is not
  much better than the paragraph.

They also asked what `reviewed` is for — *"whether it does anything, or is just
a label I now feel responsible for maintaining."* A status a collection view
never surfaces is exactly a label the user maintains for nobody.


> Recovered 2026-09-21 from the August 25 journey A report. This is historical
> evidence, not a fresh re-encounter; current status and priority are unchanged.

## Second unprompted request for the same primitive (journey A, 2026-08-25)

A different walk, a different domain, the same missing view. After watching a
reminder mechanism fail and recover, the walker wanted to *verify* what would
happen and found there was nowhere to look:

> "It's told me twice it has set one, in two different mechanisms, and I have
> no page I can look at that says 'on 25 Sept, this will happen'."

The agent answered honestly — dated todos live in the lending doc and surface
on the plate; scheduled nudges are cards in a folder; "there's no single 'my
reminders' page yet" — and offered to build one. The walker named that offer
the most interesting sentence of the evening, and named the missing page their
first ask.

This is the same shape as B's containers-and-counts request: a view over a set
(here: everything that will fire, from two mechanisms, in date order). Two
walks, two domains, both users asked for a collection view within their first
hour. Also note the verification angle: with no such page, a user who just
watched timers misfire has no way to check the system's claims about the
future — trust that a collection view would repair.

## Todo instance landed (2026-09-20)

The first instance is built:
[Todo collection](../../beebox/docs/implemented-plans/todo-collection.md)
implements a staged collection pipeline (`src/core/collection/`), the todo
definition on top of it (`src/core/todo/collection.ts`, `query.ts`), and
consumers (`collections.query` tRPC router, `TodoViewCard`, `bbx query`). It
commits to one instance rather than the general shape this issue asks for:
non-todo collections, Markdown embedding (`![...](collection-link)`),
indexing, and box-authored collections are not built. This issue stays open
for that general design.

## Code survey (2026-09-19)

A survey of the code changes three premises in the sections above.

**A box-local view already receives a set of cards.** `ViewProps.cards`
(`beebox/src/core/views/types.ts:32-35`) is filled by globbing the view's
`dependencies` export (`loadViewCards`, `beebox/src/core/views/cards.ts:60-130`).
"The view ships its own queries" is the shipped mechanism. The card a view
attaches to supplies the address only. Two limits: `dependencies` is a
module-scope constant, so the anchor card cannot scope or label the selection
(`/api/views/:slug/cards` ignores params, `beebox/src/webapp/routes/views.ts:97-104`),
and `ViewProps` has no search, glob, or list call.

**Index cards are already the practice.** `_config/interface/{questions,landmarks,inventory,history}.card`
hold a title and nothing else. Each exists so that a box-wide enumeration has
a card address (`beebox/src/shared/system-card-paths.ts`,
`beebox/src/frontend/src/renderers/system-cards.tsx:47-53`).
`plate.todo-view.card` is `title` plus `glob: "**"`: a stored query, shipped.
An omitted `glob` means "the subtree of this card"
(`beebox/src/webapp/trpc/routers/todos.ts:88-94`).

**The search index is not the selection machinery. Glob is.** Orama filters on
`kind` only. The path filter is a post-hoc `startsWith`. Frontmatter is not
indexed generically (`foldFields`, `beebox/src/core/search/extract/core.ts:218-283`).
There is no sort, no group-by, and no count. Five features select cards with
their own glob resolver: view `dependencies`, `todo-view`, landmark `expand`,
the landmarks list, and `bbx ls`.

**Landmark `expand` is the nearest existing collection.** It has a glob
relative to the landmark directory, an `order` enum, a named `group` with a
total count and a child cap, and per-match label templates
(`beebox/src/schemas/landmark.ts:76-90`, `beebox/src/core/landmark/resolve/core.ts`).
That is (label, query) without a pluggable view.

**This was designed once and parked.**
[`query-cards.md`](../../beebox/docs/unimplemented-plans/query-cards.md)
(2026-07-03) specified a `list` named view with `include` / `exclude` / `type` /
`group-by` params. The boxholder's verdict was "too complex, too contextless".
The recorded diagnosis: each interface-as-cards success is anchored ("the
recipes *here*"), and a standalone query card is a selection with no *here*.
The "reified query" in the design direction above is the same object. A new
design must answer that verdict. The part of the plan that was kept is a tile
registry: an optional per-type `Tile` form for list cells. It was planned in
`docs/landmarks.md` and again in that plan, and it is not built.

**The consolidation claim is mostly false.** The items of `todo-view` are todos
inside cards. The items of `tab-arrangement` are browser tabs in a frozen
snapshot. `nav` is a hand-ordered menu of routes and refs. None of the three
dispatches items to the renderer registry. Only `directory.tsx:103-107` does.
The enumerations that are sets of cards are the questions list, the landmarks
list, the directory listing, `gfolder`, landmark `expand`, and view
`dependencies`.

**A directory is a third possible owner.**
[Directories as viewable things](2026-07-28-directories-as-viewable-things.md)
asks for `?view=` on a directory path. A directory has an address and is a
*here* without a minted card. Positional cards (a bare `<type>.card`, "the
‹type› of this directory", `beebox/src/shared/card-name.ts:1-16`) are the
existing way to give a directory a card.

**Neighbor, not the same mechanism:**
[the chat stack of referenced things](2026-09-18-chat-stack-of-referenced-things.md).
Its set is an explicit list of refs that the agent chooses. It is ephemeral and
has no address. It shares the rendering half, a per-type item preview, which is
the unbuilt tile registry.

## Next-action note (2026-10-06)

Checked as a possible duplicate: it is not. Neighbors are adjacent, not the same scope: the plugins design (blocked on this one), the chat stack of referenced things (an ephemeral list, which this issue already calls a neighbor), and per-link trails. Only the todo instance of a collection landed (2026-09-20); non-todo collections, Markdown embedding, indexing, and box-authored collections remain unbuilt here.

## Re-encounter 2026-10-08 (journey walks)

The missing primitive came up again in three walks. [A-lending](../../beebox/test/user-stories/journeys/A-lending/reports/2026-10-08.md) (row 83): the walker wanted one front door that shows the list; the agent invented a card type and a view to make one (commit `80ee539`), and the landmark card itself shows only its config (row 29). [B](../../beebox/test/user-stories/journeys/B-inventory/reports/2026-10-08.md) (row 88) and [B2](../../beebox/test/user-stories/journeys/B-inventory/reports/2026-10-08-2.md) (row 48): the biggest wish of both walks was one plain page listing all containers ("the menu item Inventory just opens the index. One thing, one name."). Decision needed (B2 R4): both inventory walks put counts as prose on `doc` cards and made no `record` cards. Whether a doc per container is the intended shape, or items should be `record` cards with `quantity`, has not been decided. The earlier mechanism (a type search that finds the Storage `inventory` card) was not seen in B2, but the outcome was the same.

## Re-encounter 2026-10-22 (journey walks)

Two walks of journeys that this issue names produced new data shapes again.

- [A-lending](../../beebox/test/user-stories/journeys/A-lending/reports/2026-10-22.md) (rows 18, 23, 32): one prose `doc` card with sections and no type. The facts are on the front, but the walker said "it's a prose page, not a table, so 'who has what' is read-through, not scannable", and asked for a checkable "returned" state per item and an "unsure" mark visible at a glance. The good table appeared only in chat. On 2026-10-09 the agent built a `loan` type and the facts went behind Properties.
- [B-inventory](../../beebox/test/user-stories/journeys/B-inventory/reports/2026-10-22.md) (rows 9, 30): without asking or telling the person, the agent wrote a box-local `storage` type (one card per container, items in a frontmatter array), then a `stock-list` type and a view that reads every `*.storage.card` through a `dependencies` glob and shows one alphabetical list with a "Do I have…?" filter. The walker: "This is the thing I wanted." On 2026-10-09 it used `record` cards. The view shows that the glob-over-cards primitive works when an agent builds it by hand.

Each run of a journey produces a different shape, and each loses something the person asked for.

## Note 2026-12-17 (Lifestreams review)

The [Lifestreams review](../../research/lifestreams-review.md) reports usage numbers for saved queries used as folders. People opened a few kept views about twice as often as they ran a new search, and their queries averaged 1.4 keywords with no boolean operators in 72% of cases. That supports a view defined by a small filter in a card's frontmatter, as `todo-view` is, over a query language.
