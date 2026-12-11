---
title: "Sources behind a login: let a scheduled recipe read pages in the box browser without taking over the person's tab"
workstream: web-data-sources
area: beebox
needs: [design]
labels: [data-sources, shared-browser]
filed-by: agent
discovered-by: agent
discovered-in: worktree-web-data-sources, plan web-data-sources Track F
---

A source recipe can fetch a URL. It cannot yet read a page that needs the
login the box browser holds (a school portal, a library account). The plan
`beebox/docs/plans/web-data-sources.md` gated that route (Track F) on a
measurement, and the measurement failed one of its three criteria.

## What the measurement found

`research/web-data-sources/browser-measurement.md`, 2026-12-10, on a dev
laptop:

- A scheduled command can drive the box browser with no chat session, when
  the box's server is running. One warm read takes about 1.2 seconds, a cold
  one about 4 seconds.
- Each run makes its own tab the active tab for about a second. After it
  closes the tab, the browser activates the newest remaining tab, which is
  not always the tab the person had active.
- Browser commands act on the active tab. A tab label names a tab and does
  not scope later commands to it. Two runs at once read each other's pages,
  and a person who switches tabs during a run can make the run read the
  person's page.
- Nothing tells a scheduled run that a person is using the browser now.

## What is already built

The source side is done and tested with fake recipes: the `session` label,
one notice per login, peers waiting while one source is logged out, the
`account` check, and the `auth-required` failure kind with its reasons.

## What changed on 2026-12-11

Public pages built by scripts no longer wait on this issue: `ctx.render`
reads them in the page reader, a second browser session with its own profile
and socket directory (`beebox/src/core/browser/reader.ts`). The reader holds
no logins, so this issue is now only about sites behind a login. One route to
consider: give the reader a login of its own (the person logs in to the
reader's profile once), which needs no tab-scoped commands.

## What this needs

- Browser commands that name the tab they act on, or a separate browser
  context for scheduled runs.
- Then `ctx.browser.open/text/eval/close` in `beebox/sources`, each on the
  source's own tab; `uses: ["browser"]` on the recipe; `lock-group: browser`
  on the schedule card; a cadence floor of one hour.
- A repeat of the measurement's section 2 with a person's tab active.
- A read-only check that the browser is installed on the production server.

Not in scope: a second login on the same site (the box browser has one
profile).
