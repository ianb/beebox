<!-- Historical record. Written by Astra 6.3 (gpt-6.3-astra) on 13 December 2026: its report on fixing the findings. Kept verbatim. -->

Round 1 is implemented on `docs-fixes`, based on `edf40d8`. **All 50 contents findings and 11 reachability findings are addressed.** One additional gallery correction is identified and left for review.

No commit, push, GPU process, or site build. No gallery files changed.

## Verification

| Check | Result |
|---|---|
| `pnpm run test:cpu` | 956 passed, 1 expected skip |
| `pnpm typecheck` | Passed |
| `pnpm typecheck:site` | Passed |
| ESLint on 89 touched TypeScript files | Passed |
| Facts tests at threshold `topic` | 19 passed, 1 expected skip |
| Edited facts against produced text | 58/58 verbatim matches |
| Strict TypeScript examples from finding 45 | Passed |
| Package dry run | All 30 docs files, migrations and root guides included |
| `git diff --check` | Passed |

`docs/start.md` is **14,874 characters**, within the 15,000 limit.

## Part A — contents

| # | Status | Change |
|---|---|---|
| 1 | Fixed | Prepare output before validation and import. Setup failures write fresh error transcripts. Added stale-output and unsafe-destination tests. |
| 2 | Fixed | Outlines include winding rules and round-trip coordinate precision. Added regression tests. The changelog claim can stand. |
| 3 | Fixed | Standalone pages default to `dapple-pages/` under the working directory. Bee Box retains its existing destination. |
| 4 | Fixed | React forwards `activity` and tracks identity changes. Audited the other optional exports and tested event delivery. |
| 5 | Fixed | Masks constrain hits by their unpadded geometry. Ordinary zero-opacity groups remain interactive. Added point and grid tests. |
| 6 | Fixed | Corrected `v.clip` options and naming guidance. |
| 7 | Fixed | Corrected self-sizing picture placement and origin JSDoc. |
| 8 | Fixed | Point and spot lights require `at` in TypeScript. Documented numerical limits and added type coverage. |
| 9 | Fixed | Added sibling images to permitted imports and a lint-compatible part-map workflow. |
| 10 | Fixed | Corrected the source fact describing overlay hosts. |
| 11 | Fixed | Documented absolute control placement and panel restoration. |
| 12 | Fixed | Explained eased progress overshoot. |
| 13 | Fixed | Documented `springStep` velocity from `s.v` and the headless timestep. |
| 14 | Fixed | Corrected gradient compatibility, wet-stroke restrictions and obsolete rendering commentary. |
| 15 | Fixed | Corrected layout boxes and column baseline selection. |
| 16 | Fixed | Qualified text fitting, overflow, bounds and halo behavior. |
| 17 | Fixed | Updated browser rendering, raster tiles and SVG descriptions. |
| 18 | Fixed | Distinguished runtime determinism guards, module imports and examples replay checks. |
| 19 | Fixed | Matched switch and parameter-count guidance to enabled lint rules. |
| 20 | Fixed | Included HTML engagement and folded unhandled-input summaries. |
| 21 | Fixed | Undeclared-key warnings now enter the recorder and warning count. Corrected reporting guarantees. |
| 22 | Fixed | Explained how numerical unit changes can escape strict typing. |
| 23 | Fixed | Replaced stale native-select JSDoc with radio-toggle behavior. |
| 24 | Fixed | Corrected the faint-mark warning to `gesture: { faint: true }`. |
| 25 | Fixed | Changed posing amplitudes to −30° and 15°. Completed the angle audit below. |
| 26 | Fixed | Corrected Orbit and Brushes descriptions and added Shader to the catalog. |
| 27 | Fixed | Corrected the package-root description of scripted event types. |
| 28 | Fixed | Documented `u.log`, random overloads and `randomChoice` failure behavior. |
| 29 | Fixed | Added `WGSL_NOISE` and all 21 missing helper type names. |
| 30 | Fixed | Documented `twoBone` results, phase units and emitter population limits. |
| 31 | Fixed | Documented picture keys, dimensions, sizing and paper constraints. |
| 32 | Fixed | Distinguished scripted numeric parameters from browser validation. |
| 33 | Fixed | Documented accepted and reserved keyboard names. |
| 34 | Fixed | Completed React restart dependencies in USING and JSDoc. |
| 35 | Fixed | Documented live SVG selection, supported features and omissions. |
| 36 | Fixed | Added missing CLI defaults, capture semantics, zoom units and part-map limits. |
| 37 | Fixed | Disclosed checkpoint copying of unused sibling images and setup-failure exclusions. |
| 38 | Fixed | Added shader ASCII, length, directive and finite-f32 restrictions. |
| 39 | Fixed | Corrected HTML size units, key and label limits, and button-group constraints. |
| 40 | Fixed | Added sound validation ranges, shared noise identity and precise budget window. |
| 41 | Fixed | Reconciled installed-package CLI instructions. |
| 42 | Fixed | Explained callback re-execution during picture audits. |
| 43 | Fixed | Completed the introductory message union and pointer cancellation guidance. |
| 44 | Fixed | Distinguished headless frame ordering, browser redraws and snapshot events. |
| 45 | Fixed | Corrected all three strict TypeScript excerpts and compiled them with context. |
| 46 | Fixed | Clarified `roundRect`, subpath tapering, `none` and dotting thresholds. |
| 47 | Fixed | Documented suppression, aggregation and diagnostic coverage limits. |
| 48 | Fixed | Moved README drafting instructions into `facts/README-PLAN.md`. |
| 49 | Fixed | Removed instructions to modify the generated animation guide. |
| 50 | Fixed | Replaced declaration-build and checker internals with author-facing contracts. |

## Part B — reachability

| # | Status | Change |
|---|---|---|
| 1 | Fixed | Ship `migrations/`. Maintainer-only references identify repository files. |
| 2 | Fixed | Migration diagnostics resolve against the actual package root. |
| 3 | Fixed | README and USING describe `pnpm dapple` and the installed docs location. |
| 4 | Fixed | All 29 topic files open with index and contract links. Updated PRODUCE and tests. |
| 5 | Fixed | Added requested index routing words, reconciled perf summaries and corrected the character limit. |
| 6 | Fixed | CLI overview, requested command and flag help, warning families and closing warning count point to documentation. Added section-reference checks. |
| 7 | Fixed | Added search guidance and `.rgignore`. Verified ordinary searches and facts tests independently. |
| 8 | Fixed | Added topic `@see` references and converted export headers to JSDoc. |
| 9 | Fixed | Examples table covers all 20 registered sketches. Extended link and package-inclusion checks. |
| 10 | Fixed | Removed drafting comments from README. The site uses its own page source. |
| 11 | Fixed | Site build now writes `/docs/` Markdown guides and `/llms.txt`, with front-page links and CPU-only publication tests. |

The contract loop and 12,000 versus 15,000 drift are also corrected. Layout and naming remain unchanged.

## Decisions and angle audit

**Hit behavior.** I kept zero-opacity groups usable as invisible buttons. Empty masks and zero-opacity mask groups block hits. Mask coverage uses geometry, so transparent paint, soft fades, erasure and effects can still differ from visible pixels. Pixel pictures retain rectangular hit areas. These limits are documented.

**Degrees migration.** The additional search found two missed conversions.

- `src/examples/creature-tea.ts:61` — fixed the degree heading passed into `Math.cos`. Its horizontal walks retain their original facing.
- `gallery/busy-square/house-tea.ts:1435` — left unchanged. The same mistake reverses facing on three of the four distinct stair direction/slope combinations in a CPU calculation. **Owner decision:** whether to accept this visible gallery correction.

The small angles in `test/core/rig.test.ts:52–63` are intentional interpolation tests. The scalar pose tests and Robot Drawing Table’s local trigonometry did not reveal another confirmed conversion error.

No gallery pixels were intentionally changed or rendered.

## Claude’s remaining verification

Run serially under the machine GPU lock:

```sh
pnpm run examples:check
pnpm test
sh src/headless/with-gpu.sh pnpm site --out <fresh-directory>
```

Inspect the rendered mask and hit overlays, winding-rule and subpixel outline cases, example frames, and GPU warning regressions. Check the built site's front-page links and fetchable Markdown and `llms.txt`.

The facts received a mechanical verbatim comparison. Claude should also complete the independent fresh-model fidelity pass specified in `facts/PRODUCE.md`.

Everything remains uncommitted in the worktree.