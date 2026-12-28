---
title: "dapple typecheck and tests fail in the pinned copy inside this repository"
workstream: unattached
area: beebox
labels: [dapple, dev-tooling]
filed-by: agent
discovered-by: agent
discovered-in: worktree-bug-burn-down — during finish verification
---

`/finish` names `pnpm --dir dapple typecheck` and `pnpm --dir dapple test` when
a change reaches `dapple/`. Both fail on 2026-12-26 in the pinned copy.

- Typecheck: `test/headless/gallery-soundtrack.test.ts` imports
  `site/piece-build.js`. `bin/dapple-update` leaves `site/` out of the copy.
  The other five TypeScript projects pass when each is run by itself.
- Tests: 1149 pass, 4 fail, 2 are skipped.
  - `engine.today.test.ts`, "Fence Weaving admits its editing keys": `gallery/`
    is left out of the copy.
  - `gallery-soundtrack.test.ts`: the missing `site/` import.
  - `first-read.test.ts`, "the HTML recipe type-checks and bundles":
    `@webgpu/types` does not resolve.
  - `paper-art.test.ts`: package `tsx` does not resolve from the temporary
    directory the test makes.

The four test files are the same on `main`. The failures are about files and
packages that are not there, not about a change in this repository.

## To do

Decide which dapple checks apply to the copy. Either upstream makes these tests
skip when `site/` and `gallery/` are absent and declares what they need, or the
finish sheet stops naming dapple's own checks and leaves them to upstream.

## Other sightings

An earlier run's watch list, 2026-12-22, had the same failure, and
`bug-burn-down/20261227T035105Z-landed.md` spent a comparison against main to
classify it.
