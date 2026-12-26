---
title: "dapple's file layout is checked nowhere since it became its own repository"
workstream: bug-burn-down
area: dapple
labels: [dapple]
filed-by: agent
discovered-by: agent
discovered-in: worktree-dapple-migration — pinning the December 2026 dapple
resolution: superseded
---

**Closed (superseded, 2026-12-26):** Moved to the dapple repository: https://github.com/ianb/dapple/issues/10

Bee Box's layout check (`pnpm --dir beebox layout-check`) used to cover `dapple/` when dapple was developed in this repository. dapple moved to its own repository, which does not run the check. Between 12 and 14 December 2026 the copy gained 41 findings: 11 unit-directory, 17 test-naming, 9 repeated-name, 3 support-placement, 1 no-index. They blocked the pin, because the copy cannot be edited here.

The boxholder chose on 14 December to stop checking the pinned copy: the default run skips it (`PINNED_COPIES` in `beebox/src/dev/layout/check/cli/main.ts`); naming `dapple` as a root still checks it.

The tension: the rules were written for this codebase's agents, and dapple's agents no longer meet them. Either dapple adopts a layout check of its own (the checker lives in `beebox/src/dev/layout/` and is not a package), or its layout is left to its own conventions and the 41 findings are not defects.
