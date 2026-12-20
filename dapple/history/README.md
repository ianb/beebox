# History

Dated records of how dapple got here: founding plans, the reasoning behind
large changes, and guides for migrating old sketches. **These describe the
past.** They are not kept up to date, and a name or a rule in one may have
changed since. What is current is in [docs/](../docs/start.md) (writing a
sketch), [USING.md](../USING.md), [RENDERER.md](https://github.com/ianb/dapple/blob/main/RENDERER.md) (the
renderer's contract) and [AGENTS.md](../AGENTS.md).

The owner asked for this on 13 December 2026: "all historical documents
should be in a directory where even the filename makes it clear they are
historical, not current, documents", and, earlier that day, "generally I do
like to keep persistent (well marked) documents about historical changes
and reasoning."

A file's name starts with the date it was written or last worked on. To
add to the record, write a new dated file rather than revising an old one.

| File | What it records |
| --- | --- |
| [2026-07-library-plan.md](2026-07-library-plan.md) | The founding plan: turning the sandbox into a library. Implemented in July 2026. |
| [2026-11-27-migration-msg-categories.md](2026-11-27-migration-msg-categories.md) | Migrating a sketch to the grouped `Msg` (pointer, key, wheel, pinch). |
| [2026-12-12-svg-plan.md](2026-12-12-svg-plan.md) | The SVG renderer: static export, the live prototype, layers, and the start of coverage. |
| [2026-12-13-regions-plan.md](2026-12-13-regions-plan.md) | Regions in place of tiles, Powderhorn's deeper detail, and the owner's decisions of 13 December. |
| [2026-12-13-vocabulary/](2026-12-13-vocabulary/README.md) | The vocabulary designed on purpose: the owner's boundary decisions, the names chosen and who chose them, and the tests with bare agents (questions and raw answers included). |
| [2026-12-14-design-declared-inputs.md](2026-12-14-design-declared-inputs.md) | Astra's design, for the owner's review, in which a figure declares the inputs it uses (time: none, on request, always; pointer, keys, settings), receives only those, and a host can read the declaration. |
| [2026-12-14-declared-inputs-owner-review.md](2026-12-14-declared-inputs-owner-review.md) | The owner's answers to that design's questions. |
| [2026-12-14-vocabulary-retest/](2026-12-14-vocabulary-retest/README.md) | The names as built, tested again with fresh agents: what holds, and two that do not (`hold`, and `inputs = {}`). |
| [2026-12-13-docs-review/](2026-12-13-docs-review/README.md) | The review of the docs for agents: contents (Astra's 50 findings, kept), reachability, layout, and what changed as a result. The knowledge audit's runs are in [test/docs/knowledge-audit/](https://github.com/ianb/dapple/blob/main/test/docs/knowledge-audit/README.md). |
| [2026-12-14-design-declared-inputs-addendum.md](2026-12-14-design-declared-inputs-addendum.md) | Astra's addendum on the declared wall clock (date, hour, minute, second), after the owner's question. |
| [2026-12-13-migration-svg-vocabulary.md](2026-12-13-migration-svg-vocabulary.md) | Migrating a sketch to SVG names, degrees, path tags and regions, with the reasons. |
| [2026-12-13-migration-group.md](2026-12-13-migration-group.md) | Moving transforms to `v.group` and preserving isolation. |
| [2026-12-14-svg-coverage.md](2026-12-14-svg-coverage.md) | Stage 5 of the SVG plan, CPU export, limits, fixture measurements and renderer choices. |
| [2026-12-14-head-to-head-2.md](2026-12-14-head-to-head-2.md) | The second comparison with D3, p5.js and PixiJS: 48 builds of four pieces, what they cost, how a blind judge ranked them, and where dapple's extra requests go. |
| [2026-12-14-gpu-comparisons.md](2026-12-14-gpu-comparisons.md) | Two checks: old against new GPU captures across the restructuring (68 runs, all identical), and SVG against GPU for 43 moments after stage 5. |
| [2026-12-13-migration-names.md](2026-12-13-migration-names.md) | The breaking renames of 13 December (`DrawTools`, `size`, `symbol`/`use`, `button`, `tick` and the rest), and who chose each. |
| [2026-12-14-migration-figure-directories.md](2026-12-14-migration-figure-directories.md) | Moving a sketch file into a figure directory with `figure.ts` and `dapple.json`. |
| [2026-12-14-migration-runs-and-wake.md](2026-12-14-migration-runs-and-wake.md) | Migrating to declared time, `wake`, and inputs files as sequences. |
| [2026-12-14-migration-accepts.md](2026-12-14-migration-accepts.md) | The `inputs` export renamed to `accepts`, and pointer `"hold"` replaced by separate `"down"` and `"up"`. |
| [2026-12-14-migration-findings.md](2026-12-14-migration-findings.md) | What no error tells a migrating figure (radians, `isolate`, the miter limit, a missing `size`), script and message changes, and transcript differences; from the migration of 33 figures. Also records that the hints for old spellings were purged. |
| [2026-12-14-readme-plan.md](2026-12-14-readme-plan.md) | Drafting notes for the December README, formerly in `facts/README-PLAN.md`. |
| [2026-12-16-codapple-music/](2026-12-16-codapple-music/README.md) | Music authoring, listening, rhythm tracing and an executable score. |
| [2026-12-17-illustration/](2026-12-17-illustration/README.md) | The 2.5D animation brief and code audit, pixel art and generated references, and ideas from Tufte for comparing drawings. |

Two running logs stay at the repository root because they still take
entries: [CHANGELOG.md](../CHANGELOG.md) and
[EXPERIMENTS.md](https://github.com/ianb/dapple/blob/main/EXPERIMENTS.md) (every measured experiment and who
decided what). Keeping them there was Claude's choice, not the owner's.

## Still open from these records

- **SVG visual verification.** Compare the [stage 5 results](2026-12-14-svg-coverage.md)
  with current GPU frames in Chrome, especially additive blending, textured
  strokes and painterly filters. Review the GPU preferences for Looks and
  the Powderhorn atlas after that comparison.
- **Purge the hints for old spellings.** Done on 14 December 2026, after
  the owner said "also the migration has finished and we can do the hint
  purge here". A retired name now fails as any unknown name does. Only
  `history/` and the changelog keep the old words, and
  [the inventory test](https://github.com/ianb/dapple/blob/main/test/migration-hints.test.ts)
  holds an empty inventory.
- **Bee Box and its boxes.** Migrated by 14 December 2026, when the owner
  said "the migration has finished"; what the migration of 33 box figures
  found is in [the findings record](2026-12-14-migration-findings.md).
