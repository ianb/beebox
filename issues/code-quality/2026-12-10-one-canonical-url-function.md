---
title: "One function makes a canonical URL: strips tracking parameters and fragments, normalizes host and scheme"
workstream: unattached
area: beebox
labels: [hygiene, urls]
filed-by: agent
discovered-by: Ian
discovered-in: main-checkout conversation, 2026-12-10
---

The box stores and compares URLs in several places, and nothing cleans them
the same way. A link saved from a newsletter keeps its `utm_*` parameters. Two
captures of one article with different tracking parameters count as two pages.
The boxholder wants one function that every writer and every comparison uses.

## What exists

- `normalizeUrl` in `beebox/src/core/external/url-check/fetch.ts` is private to
  the link checker. It strips the fragment and trailing punctuation from a
  URL found in text, and nothing else.
- `imageUrlKey` in `beebox/src/frontend/src/lib/image-url-key.ts` keys failed
  image loads.
- Webpage capture (`bbx webpage save`, Clerk), PDF save, and the `url` field of
  webpage cards store the address as given.

## What the function does

- Removes known tracking parameters: `utm_*`, `fbclid`, `gclid`, `mc_cid`,
  `mc_eid`, `igshid`, `ref_src`, `si` (YouTube share links) and similar. The list
  is data, kept in one place.
- Lowercases scheme and host. Drops a default port. Drops an empty query and
  the fragment, unless the fragment is the address (some single-page apps
  route on it).
- Keeps the remaining query parameters in their order. Sorting them changes
  meaning on a few sites.
- Leaves `rel="canonical"` from the page to the callers that fetch the page.
  The function works on the string alone, with no network access.

## Where it applies

- Writers: webpage capture, Clerk, PDF save, and links the agent stores.
- Comparisons: duplicate detection for captures, and the planned
  [web data sources](../closed/features/2026-12-10-web-page-data-sources.md), where news
  items from several sites are deduplicated by URL.
- The link checker's `normalizeUrl` becomes a caller.

## Tensions

- **Stored versus shown.** Store the clean URL, or store the original and
  compare clean ones. Some tracking parameters carry attribution the person
  wants kept, such as a referral code.
- **Existing cards.** Rewriting the `url` of existing cards is a migration.
  Comparing clean URLs alone does not need one.
- **Shared code.** Clerk and the iOS app also save URLs. The function belongs
  in `src/shared/` so the frontend and Clerk can use the same list.
