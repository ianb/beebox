---
title: "American spelling across the monorepo"
status: implemented
workstream: canvas-brushes
issues: []
---
# American spelling across the monorepo

This plan replaces clearly British spellings with American ones in every
tracked file of the monorepo and adds a commit check that refuses new ones in
added lines. One explicit word map drives the sweep, the inventory and the
check (`bin/lib/british-spellings.ts`).

**Issues addressed:** none. Searched `issues/` (open and closed) for
`british`, `american` (whole word) and `spelling` near color words: no item.

## Design

No design section: the work changes words and identifiers, not what a person
can do. The visible effect is spelling in UI strings, CLI output and
agent-facing docs.

## Smallest fix and budget

**Smallest fix:** a codemod run over canvas-loop docs and facts only, the text
box agents read most (about 147 British words in the built `beebox/box-docs/`,
34 in `canvas-loop-examples.md`). That removes the priming that put "colour"
and "favourite" into a box figure, at about 500 changed lines. It does not
meet the human's "We should fix them everywhere."

**Chosen design:** one word map; a one-time sweep by area; a pre-commit check
on added lines, switched on in the sweep's last commit.

**Purge set** (the human's decisions, 2026-11-29): `-our`, `-re` (centre,
metre, theatre, mitre, fibre), `-ise`/`-yse` verbs and their nouns, grey,
mould, plough, practise (verb), artefact, sceptical, encyclopaedia, enrolment,
fulfils, licence (noun), defence/offence, programme, whilst/amongst.
**Accepted in both spellings, not touched:** the doubled-L family (cancelled,
labelled, modelled, signalled, travelled, levelled, bevelled), catalogue,
analogue, acknowledgement, judgement, dialogue.

**Size.** Purge set: about 3,540 occurrences on about 3,170 lines in about
810 files. A changed line counts twice.

| Figure | Lines touched | Changed lines (add + del) |
|---|---|---|
| Source and tests (TS/TSX/Swift/CSS/WGSL, comments included) | about 1,430 | about 2,860 |
| New code: word map, CLI, tests, hook line | — | about 450 |
| Authored docs (Markdown, facts and audit YAML, catalogs, issues, research) | about 1,620 | about 3,250 |
| Generated (`dev/canvas-loop*.html`, talk `preview.html`, `beebox/docs/doc-graph.{md,html}`) | regenerated | not counted |

**BIG CHANGE: about 6,550 changed lines**, generated output aside. The word
count drives the size. **Approved** (2026-11-29): the human asked to fix
spellings "everywhere", and the coordinator recorded that as approval of this
scope at this size.

**Spread of renamed names** (code and string occurrences outside docs and
generated files): canvas-loop about 690 (mostly local params in test
sketches), beebox about 130, bin, dev, browse, workstreams-app and schedules
under 20 together. The Apple apps have comments only.

## Stated preferences this plan trades against

- The human: "Yes, american everywhere, including throughout the monorepo. We
  should fix them everywhere. We should purge the old spellings, even if it
  means a migration." Later rulings (via coordinator, 2026-11-29):
  acknowledgement and judgement stay; "only purge spellings an American reader
  would see as British"; doubled-L: "Mostly don't bother changing those
  spellings, I don't care about that detail"; grey becomes gray; catalogue and
  analogue stay; box content is not rewritten; no spelling line in the box
  agent guide. The human was told a commit check would refuse new British
  spellings and did not object.
- Root `AGENTS.md`, "Implement and verify": do not weaken lint rules. The check
  adds a rule; it disables none.
- Engineering principle 11, enforcement beats convention
  (`beebox/docs/engineering-principles.md:127`).
- Memory "minimize invented concepts": one word map, one list of kept
  literals, no allowlist file, no new dependency.
- Precedent: the product rename to Bee Box
  (`issues/closed/decisions/2026-08-19-bee-box-rename.md`), which landed a
  sweep plus `bin/retired-product-name-check.ts` in pre-commit.

## What already exists

- **Retired-vocabulary check.** `bin/retired-product-name-check.ts` scans the
  whole tracked tree on every commit (`.husky/pre-commit:57-59`) and
  authorizes by path, class and count. **Not reused**: the cross-model review
  showed a count-per-path allowlist lets a new British word replace an allowed
  one unnoticed, and a moved quote fails a later commit as stale. A literal
  exception list and an added-lines check are smaller and stricter. The new
  check sits beside it in the hook.
- **Staged snapshot.** `.husky/pre-commit:26-49` runs checks against a
  snapshot index (`GIT_INDEX_FILE`), so `git diff --cached` in the snapshot
  tree reads exactly the commit's added lines. Read.
- **No spell checker or spelling guidance exists.** Searched tracked `*.json`,
  `*.ts`, `*.yaml` for `cspell|spellcheck|typos` (only unrelated names) and the
  guidance files (root and `beebox/` `AGENTS.md`, `beebox/code-style.md`,
  `beebox/docs/README.md`, `issues/AGENTS.md`, `canvas-loop/AGENTS.md`,
  `beebox/src/core/agent-guide/guide.md`) for `american|british|spelling`: no
  hit.
- **No persisted or wire name in the purge set,** except one dev record (the
  audit history below). The only persisted British name the inventory found,
  canvas-loop's pointer-up `cancelled` (`canvas-loop/src/core/tea.ts:172`), is
  doubled-L and stays. So no box migration.
- **Audit history keyed by id.** `beebox/src/dev/lib/context-history.ts:100`
  appends measurements under the exact audit id, and
  `writeRunOutputs` (`beebox/src/dev/knowledge-audit.ts:92`) loads prior rows by id before
  appending. The audit `card-symbol-colours` has rows under that key in
  `beebox/src/dev/context-history.yaml:9260`.
- **Sketch parameters bind by name.** The paint example declares a param
  `colour` (`canvas-loop/src/examples/paint-tea.ts:12`) and its replay names it
  (`paint-tea-events.json:2,6,11`); replay looks the name up exactly
  (`canvas-loop/src/headless/tea-events.ts:59`), and figure embeds bind params
  by identical name (`beebox/src/schemas/figure.ts:173`). The example is
  repo-owned; no box imports it (searched the test1 clone: no reference).
- **Negative fixtures use British keys on purpose.** `canvas-loop/test/gpu/dev-loop/cases.ts:141-145`
  feeds a misspelt style key `colour` and expects `/"colour"/`;
  `canvas-loop/test/headless/tea-runtime.shaders.gpu.test.ts:25-29` feeds a
  shader that reads `px.colour` and expects `.*colour`. Both stay as kept
  literals.
- **canvas-loop color parsing goes through the canvas.**
  `canvas-loop/src/scene/colors.ts:224-236` sets `ctx.fillStyle` and reads it
  back, so CSS `grey`/`lightgrey` keep parsing after authored examples say
  gray; no test feeds `grey` to the parser (searched string literals).
- **Produced canvas-loop docs.** `canvas-loop/facts/PRODUCE.md:3-6`: docs are
  produced from the facts base; step 6 (`PRODUCE.md:45-46`) runs
  `facts.test.ts` and `facts-coverage.test.ts`; step 7 is a model fidelity
  pass for wording edits.
- **Box-facing docs.** The packaged `node_modules/beebox/box-docs/` is
  installed by `ensureEngineDocs` (`beebox/src/core/box/guidance-surfaces.ts:114`);
  box-compiled docs by `generateDocs` (line 115). Both are built from the
  engine, so a deployed engine carries the new spelling. No template-managed
  box file contains a purge-set word.
- **Links.** `beebox/src/dev/doc-check/link-repair.ts:129` skips anchor-only
  targets and does not validate fragments, so changed headings need their own
  check (Track 3).

## Prior art (external)

- Merriam-Webster primary forms decide each target. Evaluated-only; the word
  map is the record. https://www.merriam-webster.com/
- Names fixed by others, kept: Web Audio `AnalyserNode`/`createAnalyser`
  (https://www.w3.org/TR/webaudio/#AnalyserNode), CSS named colors `grey` and
  variants (https://www.w3.org/TR/css-color-4/#named-colors), MITRE,
  Theatre.js. Evaluated-only. Nothing adopted; no ACKNOWLEDGEMENTS.md entry.

## Ontology

- **British form**: a lowercase key of `BRITISH_TO_AMERICAN` in
  `bin/lib/british-spellings.ts`. Observed forms only, compounds included
  (`watercolour`, `recolours`, `parameterised`). A form not listed is never
  touched.
- **Subword**: a run of letters split at a non-letter, a lower-to-upper
  camelCase step, or an acronym-to-word step (`CSSColour` is `CSS` + `Colour`).
  A form matches one whole subword.
- **Kept literal**: an exact string with a reason (`KEPT_LITERALS`); the
  matcher masks each occurrence. URLs and long encoded runs (base64) are masked
  the same way.
- **Exempt path** (`EXEMPT_PATHS`): the word map, its test, this plan.
- **Generated artifact**: a tracked file built from other tracked files
  (`GENERATED` in `bin/american-spelling.ts`); never rewritten, regenerated.

## Tracks / scope

### Track 1 — Word map, matcher, CLI

- **What.** `bin/lib/british-spellings.ts` (map, kept literals, exempt paths,
  `findBritish`, `americanize`), `bin/american-spelling.ts` (`apply`,
  `inventory`, `check`), `bin/british-spellings.test.ts`, the root script
  `pnpm american-spelling`.
- **Why.** One map for sweep, inventory and check means the final
  verification measures exactly what the sweep changed.
- **Direction.** Case kept for lower, Title and UPPER; any other mixed case is
  reported, not rewritten. The writer touches only tracked regular files
  (`lstat`, no symlinks) that decode as strict UTF-8, have no NUL byte, are
  not LFS pointers, not `filter=lfs` or `-text` in `.gitattributes`, not
  lockfiles, not exempt and not generated.
- **Vocabulary lock-ins.** Script `american-spelling`; the three modes.
- **Depends on.** The `-ise` forms came from tokens whose `-ize` form is in
  `/usr/share/dict/web2`, plus forms missing from it (`rasterise`, `memoise`,
  `customise`, `parameterise`, `posterise`); compounds from a substring scan of
  every tracked token. Run (`scratch/spelling/forms.txt`, 177 forms seen,
  American look-alikes such as `analyses`, `programmer`, `fulfill` excluded by
  hand).
- **First implementation chunk.** The three files and the script; tests cover
  camel/snake/kebab/dotted/acronym boundaries, the three cases and mixed-case
  reporting, compounds, American words that must not change (`compromise`,
  `otherwise`, `analyses`, `analysis`, `programmer`, doubled-L), kept literals,
  URLs, base64, and idempotence (a second pass makes zero edits).

### Track 2 — Sweep by area

- **What.** `pnpm american-spelling apply <area>`, one commit per area:
  (1) canvas-loop; (2) beebox; (3) ios-app and mac-app (comments only);
  (4) bin, workstreams-app, browse, schedules, dev, site, personal-vibe-check,
  `.claude`, root files; (5) issues and research. Then regenerate every
  generated artifact after the last source edit.
- **Why.** Each area has its own checks; a failure points at one commit.
- **Direction.**
  - canvas-loop: the paint example's `colour` param and its replay events
    change together; replay verified through the normal entry point (`pnpm cli
    run src/examples/paint-tea.ts`). Facts and produced docs get the same map,
    so each produced passage stays the fact's text with the same substitutions
    (`PRODUCE.md` step 5); step 6's tests run; step 7's model fidelity pass is
    replaced by a mechanical check: applying the map to the pre-sweep produced
    docs gives the post-sweep docs. Then rebuild `dev/canvas-loop.html` and
    `dev/canvas-loop-examples.html`.
  - beebox: `git mv beebox/src/shared/css-colour.ts beebox/src/shared/css-color.ts`;
    the map rewrites its 3 importers (`beebox/src/core/card-lint/core/symbol.ts`,
    `beebox/src/frontend/src/components/ui/CardMark.tsx`,
    `beebox/test/shared/card-symbol.test.ts`). The audit id
    `card-symbol-colours` becomes `card-symbol-colors` in
    `knowledge-audits.yaml`, `ledger.yaml`, `guide.md` and every
    `context-history.yaml` row in the same commit; verify the row count under
    the new key equals the old count and the old key is gone.
  - Changed headings: list every Markdown heading whose slug changed and every
    moved path, and confirm no live link still names the old slug or path
    (kept literals aside).
- **Vocabulary lock-ins.** `css-color.ts`, `isCssColor`, `CSS_COLOR_FORMS`;
  audit id `card-symbol-colors`; rule id `about-cards.symbol-colors`; canvas-loop
  facts ids `color-variation-*`, `color-tips-wash`, `effects-blur-color`;
  paint param `color`.
- **Depends on.**
  - The audit id appears in four files: `git grep -n -E
    "symbol-colours|card-symbol-colours"` returned `guide.md:262`,
    `ledger.yaml:346,351`, `context-history.yaml:9260`,
    `knowledge-audits.yaml:8546`. Run.
  - `css-colour` importers: `git grep -l css-colour -- ':!*.md'` returned the
    three files above. Run.
  - Kept literals found by a review of blockquotes, quotation marks and
    backticked path-like tokens across the hits: listed in `KEPT_LITERALS`.
- **First implementation chunk.** canvas-loop pass with `pnpm typecheck`,
  `pnpm lint`, `pnpm test` (GPU through its script) and the replay check.

### Track 3 — Check on

- **What.** `.husky/pre-commit` runs `pnpm --silent american-spelling check`
  next to the retired-name check; root `AGENTS.md` gets one guidance line.
- **Why.** Agents primed by British text regrow it (principle 11).
- **Direction.** The check reads `git diff --cached -U0` in the snapshot and
  prints `path:line: colour → color` per hit in an added line, then exits 1.
  It ignores lines a commit keeps or removes, so an old worktree is not
  blocked by text it did not add. In a conflicted merge (MERGE_HEAD present) it checks only lines
  new against every parent, so text inherited from either side does not block
  a resolution; a clean `git merge` runs no pre-commit hook and checks
  nothing, as the other staged-content guards (`bin/docs/commit-guards.md`).
  A branch that predates the purge can therefore bring British text in when it
  lands; `pnpm american-spelling inventory` finds it. The diff runs with fixed
  prefixes, `-c core.quotePath=false`, `-M` and `--diff-filter=ACMRT`, and its
  file headers are read only between hunks, so user diff settings and a
  content line starting `++` do not change what is checked.
- **Depends on.** The sweep landed in the same branch first; `pnpm
  american-spelling inventory` reports zero hits.
- **First implementation chunk.** The hook line and the guidance line, last
  commit of the branch.

## Could this be simpler?

The simplest version: a one-time sweep with no check. The human was told a
commit check would refuse new British spellings and did not object, and
without one the next agent primed by British text regrows it. The check here
is the smallest one: added lines only, one map, a literal list.

A second simpler version: borrow the retired-name checker's path/count
allowlist. It authorizes by count per file, so a new British word can replace
an allowed one unnoticed; a literal list cannot be satisfied that way.

Not built: a shared check engine, a report-only phase, an allowlist file, a
box migration, a commit-message check, a spell-checker dependency.

## Subplans

None. No data changes shape, and the word list is decided.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Matcher rewrites an American look-alike (`compromise`, `analyses`) | yes, `bin/british-spellings.test.ts` | map lists observed forms only | clear |
| Case slip (`Colour` → `color`) | yes | case rule; mixed case reported | clear |
| Rewrite inside a URL, base64 or kept literal | yes | masked spans | clear |
| Writer edits a binary, symlink, LFS pointer or lockfile | no | file filter in `writableFiles`/`readText` | silent if wrong; verified by pixel/binary goldens staying byte-identical and `git diff --stat` showing text files only |
| Negative fixture made valid by the rewrite | existing canvas-loop tests | kept literals | clear (test fails) |
| Paint replay param name and declaration diverge | replay run | renamed together | clear (replay error) |
| Old worktree appends history under `card-symbol-colours` after merge | no | none | silent: a second history under the old key. Accepted as rare: one audit, run by hand; the new key carries all rows |
| Changed heading leaves a link to the old slug | no tool | Track 2 heading list and grep | clear once checked |
| Generated artifact edited by hand and then regenerated | n/a | generated files excluded, regenerated last | clear |
| Check blocks a legitimate new British proper noun | n/a | add a kept literal with a reason | clear |

## Agent-flow / user-flow edge cases

**Walk 1: a box agent writes a figure after deploy (the trigger).**
1. The agent opens the packaged `node_modules/beebox/box-docs/canvas-loop-*.md`
   (`guidance-surfaces.ts:114`), built from `canvas-loop/docs`.
2. The docs and examples say color, center, gray; the guide says "a symbol's
   colors" (`guide.md:265`).
3. Nothing in the box enforces spelling (human ruling). Way out: the figure is
   deleted like any card; nothing new is stored.

**Walk 2: a developer agent adds "colour" after Track 3.**
1. `git commit` runs `.husky/pre-commit`; `american-spelling check` prints
   `path:line: colour → color` and exits 1.
2. The agent fixes the word, or adds a kept literal with a reason in
   `bin/lib/british-spellings.ts`. Way out: the commit lands.

**Walk 3: a developer writes "cancelled".** The map has no doubled-L form; the
commit passes.

- Wrong tag / wrong field — not reachable: no field is added.
- Stale ref — ADDRESSED: each renamed id changes with every reader in one
  commit (Track 2); the old-worktree history append is an accepted risk.
- Two agents touching the same card — not reachable: no card is written.
- Hand-edit drift — ADDRESSED: Walk 2.
- Fabricated free-form value — not reachable.
- Validation error UX — ADDRESSED: the check prints path, line, word and
  replacement, plus one line naming the map.
- Partial migration / transition state — ADDRESSED: each area commit compiles
  on its own; the check turns on after the sweep.
- Stored state that never clears — none; kept literals are code.

## NOT in scope

- The doubled-L family, catalogue, analogue, acknowledgement, judgement,
  dialogue, analyses (human rulings; analyses is the American plural noun).
  So canvas-loop's pointer-up `cancelled`, ACKNOWLEDGEMENTS.md, and issue and
  plan filenames tied to commit trailers keep their names.
- Git history, commit messages, box git history: immutable.
- Box-authored content: not rewritten (human ruling).
- A spelling line in the box agent guide: no (human ruling).
- Commit-message spelling: not checked.
- `pnpm-lock.yaml`, `node_modules`, gitignored `beebox/box-docs/`.
- `private-issues/`: scanned, 0 hits.
- The four `BRUSHES.md#colour-*` fact provenance anchors: they name headings
  of the retired file as of commit 10381688e.

## Open design questions

None. The human settled the word list, box content, the box guide, the size
and the check.

## Knowledge audits

No new agent-facing concept. The renamed audit `card-symbol-colors` keeps its
history; it is not re-run for this change, because its prompt and expectations
change spelling only.

## What will hold this after it ships

- The pre-commit check on added lines.
- `bin/british-spellings.test.ts` for the matcher's boundaries, cases,
  look-alikes, masks and idempotence.
- `pnpm american-spelling inventory` as the whole-tree audit, run before
  landing after merging main.

## Implementation order

1. Track 1 with this plan.
2. Track 2 area commits (canvas-loop, beebox, Apple comments, tooling and
   small packages, issues and research).
3. Regenerate the dev bundles, the talk preview and the doc graphs.
4. Track 3: hook line and `AGENTS.md` line.
5. Cross-model review of the branch diff.

## Rollout shape

- Per area: canvas-loop `pnpm typecheck && pnpm lint && pnpm test`; beebox
  `pnpm typecheck`, `pnpm lint`, `pnpm layout-check`, `pnpm doc-check`,
  change-selected tests; root `pnpm typecheck`, `pnpm lint:bin`, `pnpm test`;
  iOS/mac comment-only changes need no build.
- Final: `pnpm american-spelling inventory` reports zero hits; a headless
  canvas-loop map frame (`pnpm cli run ../scratch/map/street-tea.ts --frames 3
  --seed 42`) is byte-identical to the pre-sweep frames; pixel and binary
  goldens are unchanged (`git diff --stat` lists text files only).
- No data changes shape, so there is no migration.
- **Implementation record (2026-11-29).** Commits by area: tooling with this
  plan, canvas-loop, beebox, Apple comments, tooling and small packages,
  issues and research, then the doc graphs, hook and guidance line. The sweep
  and its tests turned up kept literals the inventory had not listed: the
  text-parity labels frozen in `canvas-loop/test/fixtures/scene-parity/`
  (a renamed label changed measured widths), the broken-shader fixture
  `px.colour`, the exact image prompt `dev/devprocess-talk/figures/tps.prompt.txt`,
  and agent-zero file and tool names in research. The full list with reasons
  is `KEPT_LITERALS`. The final inventory reports 0 hits; the map frame and
  the paint example's replay frames are byte-identical; no binary file
  changed. Two workstreams-app tests fail for reasons outside this change (a
  passed expiry date in `test/router/core/backend-entry.test.ts`, and the
  sandbox's TMPDIR in `test/router/core.test.ts`).
- The branch lands as one piece on the boxholder's word.
