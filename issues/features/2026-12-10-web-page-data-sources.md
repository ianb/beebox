---
title: "Web page data sources: an agent sets up extraction from a page once, then it runs without the agent and other parts of the box consume the results"
workstream: unattached
area: beebox
needs: [design]
labels: [data-sources, shared-browser, connectors]
filed-by: agent
discovered-by: Ian
discovered-in: main-checkout conversation, 2026-12-10
---

The boxholder wants a data source built on a web page. An agent sets it up
once: it opens the page (likely in the shared browser through agent-browser),
works out how to read the data, and declares a schema for the results. After
that, the source keeps producing results, updated or streamed, with no agent
in the loop. Other parts of the box consume those results.

## Use cases to start from

The design starts from concrete cases. Candidates, to confirm or replace with
the boxholder's own:

1. **A class or event schedule on a site with no feed.** A studio posts its
   upcoming sessions on a page builder with no RSS, ICS or JSON (Wix and most
   ticketing platforms, per the look-here issue below). The source gives a
   list of sessions (title, start, end, price, spots left). A calendar view
   shows them, and a new session appears there without anyone asking.
2. **An account page behind a login.** A library account lists checkouts and
   due dates. The source gives the items and their due dates. A reminder fires
   three days before a due date.
3. **Price or stock on a product page.** The source gives price and
   availability. When the price drops below a threshold or the item comes back
   in stock, the person gets a notification.
4. **A tracking or status page.** A package, an order, an application, a
   permit. The source gives the current status and its history. Each change is
   an event in a chat or on the related card.
5. **A usage history on a utility or service account.** The source gives a
   time series (monthly usage, bills). A chart view reads it.

The cases differ in what consumes the data. In 1 and 5 a view pulls the
current data when it renders. In 2 and 3 a condition on the data triggers an
action. In 4 each change is an event.

## What exists

- **Tricks and scheduled scripts** (`beebox/docs/box/tricks.md`, the
  `scheduled-script` card). A box can already run its own fetch script on a
  cron. An agent writes the script, and nothing marks its output as a source
  with a schema.
- **The shared browser** (`bbx browser`). It is driven by the agent, logins
  persist, and the person can open the same live browser. Nothing runs it on
  a schedule without an agent.
- **Connectors** (`beebox/docs/connectors.md`). Built-in services sync into
  card files on wakeup. A web page source could be a generic connector, or a
  separate mechanism.
- **[Box source lists](2026-10-15-look-here-source-list-structured-feeds.md).**
  For event sources the boxholder decided against a change-detection service:
  each box writes its own scripts, and beebox ships a doc of approaches. A
  helper waits until boxes have written scripts and their repeats show. This
  issue goes further. It asks for a mechanism with a schema and consumers.
  The two decisions must be reconciled.
- **[Server IP challenges](../exploration/2026-10-29-shared-browser-site-probe.md).**
  A headless browser on the server egresses from a datacenter IP that some
  sites block.

## Tensions

- **Consumption model.** Pull (a view reads the latest results), stream (an
  event per new or changed record), triggers (a condition on the data wakes
  an agent or sends a notification). Several cases need more than one. Pull
  needs stored current state. Stream and triggers need a diff between runs.
- **Where results live.** Cards are visible, versioned and searchable, but a
  source that updates often makes many git commits. A data file per source
  keeps history short but is outside the card model.
- **The schema.** It is declared when the agent sets the source up. Consumers
  depend on it, so a change to it is a migration for every consumer.
- **Breakage.** The page changes and the extraction stops matching. The source
  must detect this (empty results, schema violations, a sudden drop in record
  count). Then it wakes an agent to repair the recipe, or tells the person.
  It must never keep producing wrong data quietly.
- **What the recipe is.** Recorded browser steps plus extraction code, or a
  script the agent writes, or a page description that a small model reads on
  each run. A model on each run costs money, but it survives page changes that
  break a selector.
- **The shared browser.** There is one browser per box. A scheduled run uses
  it while the person might. Logins expire, and only the person can renew
  some of them.
- **Cadence and cost.** Per source, with a budget, as scheduled scripts
  already have.
- **Plain HTTP first.** Many pages have a feed or JSON behind them (see the
  look-here issue). The setup step finds those before choosing a browser.
