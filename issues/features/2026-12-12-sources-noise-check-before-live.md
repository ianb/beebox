---
title: "Sources: check a recipe for false changes before the source is live (compare-only run, fingerprint and clock in fixtures)"
workstream: web-data-sources
area: beebox
needs: [design]
labels: [data-sources]
filed-by: agent
discovered-by: agent
discovered-in: worktree-web-data-sources, feedback from the first box that built sources (2026-12-11)
---

A source that fingerprints a page's text reports a false change when the
text has churn: a comment counter, a rotating photo credit, "3 months ago",
a copyright year. Each false change costs a watch run and can become a
wrong notice. The agent that builds the recipe has no fast way to find the
churn. It can only run the source for real and read the `changed` records,
and churn that moves once a day shows a day later, after the source is
started.

## What is asked

- **A compare-only run.** Read the site now and print which stored records
  would change, with the difference, and store nothing. `bbx source run
  <Name> --dry-run` already reads without storing and prints the changes
  the result would make; check whether it shows the record difference well
  enough for this use, and say so in `beebox/docs/box/sources.md`.
- **Fingerprints in fixture expectations.** `expect.json` checks ids only.
  A case that means "this noise does not change the page's fingerprint"
  cannot say so.
- **A fixed clock in a fixture case.** A recipe that asks a site for
  "events after today" requests a different URL each day, so its recorded
  responses stop matching. A case could state the time the recipe sees.

## Related

- Recipes cannot be typechecked in a box: `beebox/sources` and
  `beebox/schema` give a box no type declarations, so `tsc` reports every
  `ctx` parameter as an implicit `any`.
- A scheduled watch over a `building` source runs its command on every run.
  The guide now tells the command to test `BBX_NOTIFY_DRY_RUN`. Skipping
  the command in that state is the stricter choice, and was not made.
