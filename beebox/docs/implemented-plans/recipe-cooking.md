---
title: "Recipe plugin: cook from the card"
status: implemented
workstream: recipe-plugin-cooking
issues:
  - ../../../issues/closed/features/2026-12-21-recipe-plugin-operation-table-and-cooking-mode.md
  - ../../../issues/closed/bugs/2026-12-21-warning-severity-schema-check-blocks-a-box-commit.md
  - ../../../issues/closed/features/2026-12-21-no-unversioned-expiring-per-card-state-for-views.md
---
# Recipe plugin: cook from the card

The recipe plugin shows a recipe and scales it by fixed steps. This plan makes
the card usable while cooking: a table of operations, a "before you start"
line, tap-to-mark progress, scaling from the amount of one ingredient, amounts
rounded for a kitchen, and fractions that can be read from across a counter.
One box built these in its own code in an evening; that code is the reference
for behavior, not the design.

**Issues addressed:** the three in the frontmatter. Related and left open:
`issues/features/2026-12-21-box-cannot-add-a-second-view-for-a-card-type.md`
(verified here, not needed). Searched `issues/` for "recipe", "ephemeral" and
"unversioned": the closed recipe issues on units and yield set rules this plan
keeps (no single-letter units; the yield scales).

## Design

### Situations

- When my hands are wet and the phone is propped at the stove, I want to see
  the next thing to do and what goes in it, so I can look for two seconds and
  go back to the pan.
- When I bought eight pounds of chicken for a three-pound recipe, I want to say
  so, so I can stop doing multiplication on the package.
- When I am about to start, I want to know that the oven and the 9 x 13 pan
  come first, so I do not learn it at step 6.
- When I walk from the stove to the laptop, or ask the box "what's next?", I
  want it to know where I am.
- When I only want to read a recipe and decide on dinner, I do not want a
  cooking tool in the way. Marks from last week are junk.

### Right place, right time

| Situation | Act, show, or quiet | Surface and card | Attention |
|---|---|---|---|
| At the stove | Show | The recipe card, Table or Steps | Waits to be tapped |
| Odd amount of the main ingredient | Show | The scale panel on the card | Waits |
| About to start | Show | One line above both layouts | In view, not an interruption |
| Another device, or chat | Show | The same card; the agent reads the same file | Background |
| Only reading | Quiet | Steps layout, no progress line until the first tap | None |

The box sends no notification and starts nothing.

### Spirit

- **Serves:** "You should be able to see the gears". Progress is a small text
  file a person or agent can read, and a rounded amount says when it is rounded.
- **Risks:** "The best stuff comes from people". Marking a recipe up for the
  table must not rewrite it. Guard: an operation wraps the recipe's own words;
  the only added words are its short label.

### Trust

Shows only. The agent guesses the core ingredients and the loosely rounded
seasonings when it writes the card; both guesses are written on the card,
where the person can see and change them.

### When it goes wrong or does nothing

- A recipe with no operations has no Table switch. Everything else works,
  including progress, one mark per step.
- A malformed operation is a validation error that names the operation and the
  fix. A card that still reaches the view says what is wrong under the table
  and keeps the Steps layout.
- An amount the view cannot read as a number stays as written. When the recipe
  is scaled, and the amount contains a digit, it is marked "not scaled".
- Progress that cannot be saved stays on this screen, and a line says so.
- A listed ingredient that no operation uses is named under the table, and one
  with an `id` is also a validation warning, which does not block a commit. It
  is sometimes a mistake in the recipe and sometimes a garnish.

### Walkthrough

Diana opens Lemon Chicken on the kitchen tablet. The line at the top says
"Before you start: Oven to 425°F · Rimmed sheet pan". She types 5 beside "lb
chicken"; every amount changes, and the paprika reads "1 Tbsp", not "3⅓ tsp".
She switches to Table: the first operation and its two ingredients are
highlighted. She taps "rub"; it grays, the spices are struck through, and
"roast 40 min" lights up. On her phone the same card shows the same marks. In
chat she asks what is next; the agent reads the progress file and answers. The
next evening the card is clean. Nothing was committed.

## Smallest fix and budget

Smallest fix: copy the box's two files into the plugin. It ships the drift
problem, per-device progress and a regular-expression parser.

Chosen: five tracks. Estimate: source and tests 1,700 changed lines; authored
docs 250; generated 0. The recipe corpus the boxholder asked for on 2026-12-21
adds about 1,000 lines of recipe text used as fixtures. With the corpus this
is a **BIG CHANGE**; without it, it is not. The size comes from the table
layout, the amount arithmetic, and the test recipes. Signature spread:
`makeRecipeComponents` and `RecipeScaleContext` have one source caller
(`view.tsx`) and one test.

## Stated preferences this plan trades against

- The boxholder's decisions, paraphrased from a private note: progress is not
  versioned and is junk in 24 hours; "before you start" names the oven and
  special or sized pans only; scale by core ingredients the agent guesses and
  records; do not round too much, and baking is not rounded, but 3⅓ teaspoons
  is too exact; fractions must read at a glance; the recipe fits one screen as
  far as possible; no progress on single ingredients, only highlighting.
- The boxholder, 2026-12-21, on testing: "it would be very reasonable and
  perhaps wise to get a corpus of recipes to test under this system, to make
  sure we can express the recipes and that they display well etc".
- Principles 1 and 3 (types, parse at the boundary): one function reads the
  body into a typed model, and validation and the view share it.
- Reuse the platform before inventing: `_tmp/` holds progress; no new store.

## What already exists

- **Tags and view.** `src/plugins/recipe/tags.ts` (six tags), `view.tsx`,
  `view/tags.tsx`. Extend.
- **Unversioned, expiring files.** `_tmp/` is ignored by git
  (`src/core/box/structure/core.ts:289`, `_tmp/`), swept after a week
  (`src/core/housekeeping.ts:33`, "anything a week old or more"), writable by a
  view (`src/webapp/routes/api/register/files-write.ts`: the guard refuses only
  non-area paths, `.card` files and dotfiles) and announced to open views (the
  same route emits `file-change`; the watcher's exclusions in
  `src/core/box/file-watcher.ts` `ignored()` do not name `_tmp`). Reuse. This
  answers the "no unversioned state" issue, whose reporter did not know of it.
- **Conflict-aware writes.** `writeFile(path, {expect})` in
  `src/frontend/src/hooks/useViewFileHelpers.ts`. Reuse. The server compares
  the version and then writes, with no lock between (`files-write.ts:98`), so
  two writes within the same few milliseconds can both succeed and one mark is
  lost. Accepted: the cost is a second tap.
- **One view per type.** `src/frontend/src/lib/view-bindings.ts:104`: "The page
  binding rule: the first view by slug that renders the type." The claim is
  true. The plugin owns its view, so a layout switch inside it needs nothing.
- **Yield scaling.** `RecipeYield` in `view/tags.tsx` rewrites a yield that
  opens with its number and otherwise appends "(×2 = 16)". "Makes 8 pounds" is
  the second case. The box's wrapper lost even that. Improve.

## Prior art (external)

- "Cooking for Engineers" tabular recipe notation: the table style
  (evaluated; the layout algorithm is written here from the box's version).
  No external code is copied, so no acknowledgement entry is due.
- Markdoc: nested inline tags with array and object attribute values parse as
  needed. Verified by running `Markdoc.parse` on
  `{% op do="mix" with=["melted", {id: "salt", amount: "1/4"}] %}…{% /op %}`
  inside an inline `step`: attributes arrive as real arrays and objects.

## Ontology

- **ingredient** (exists, `tags.ts`): gains the Markdoc global `id` as its name
  within the card, and `round`.
- **operation**: one act on ingredients or earlier results. Written `{% op %}`,
  inside a step, around the words that describe it. Identified by `id`, or by
  its label when it has none. Not a step: a step is a numbered paragraph and
  may hold several operations or none.
- **input** (`with`): what an operation takes. An ingredient id, another
  operation's id, a **portion** of either (`{id, amount, unit, note}`), or
  `{text, amount, unit}` for something that is not a listed ingredient.
- **before-you-start item**: a line of text in frontmatter.
- **core ingredient**: an ingredient id offered for scaling.
- **mark**: the key of a done operation, step or before-you-start item.
- **cooking file**: the marks and scale for one card, for one day.

## Tracks / scope

### Track 1. A schema warning does not block a commit

`src/core/card-lint/core/lint-cards.ts:318` spreads every issue of a schema's
`validate` into `errors`, whatever its `severity`:
`...(parsed.schema.validate ? parsed.schema.validate({ fields: parsed.fields }) : [])`.
`countTotalErrors` counts them and the commit is refused. Direction: split the
issues by `severity`. The search `severity: "warning"` in `src/schemas` and
`src/plugins` finds one `validate` that returns a warning, `place.tsx:34`,
whose comment says it "lint-warns"; the plugin hits run through `lintCards`,
already a warning path. Fix its test expectation if one pins the error.

### Track 2. Vocabulary

- `{% op do="cream" with=["butter", "sugar"] id="creamed" %}Cream the butter
  and sugar{% /op %}`. `do` is required. No `with` means the operation before
  it. Operations are ordered by position in the body. An input may name a
  later operation, because recipes do ("cover with the meringue", described
  next). An operation may wrap no words, for a sentence that covers two.
- `ingredient` gains `round="loose"` for an amount nobody measures exactly.
- Frontmatter `before-you-start: [text]` and `core-ingredients: [id]`.
- `validate` on the base: duplicate ingredient ids; an operation input that
  names nothing, or that goes round in a circle; a malformed input; an
  operation outside a step; a result used whole twice; an ingredient used
  twice without portions; two operations with one key; a core ingredient that
  is not an ingredient with a single-number amount. An ingredient with an id
  that no operation uses is a warning. These run only when the card has
  operations or core ingredients, so no card that validates today can fail.

**Why operations are in the body.** The box kept the tree in frontmatter, a
second description of the work that nothing ties to the prose. With the
operation around the words, a person who edits the step sees both, the Steps
layout can show the same progress as the table, and a step is done when its
operations are. Cost: the body source is denser.

**Why the fields do not reuse the box's names.** `extendSchema` throws when a
box adds a field the base has (`src/cards/extend-schema.ts`,
`RedeclaredFieldError`). A base that declared `before` or `scale-by` would stop
that box's recipe schema from loading the moment it deployed. The new names
let its cards, schema and view work unchanged until its agent converts them.

- Depends on: the source box's own schema and view still loading on this base.
  Run in a throwaway box with both files and an invented card: it validates
  and renders.

### Track 3. Pure modules

- `body-model.ts`: `readRecipe(body)` → ingredients, operations, steps, yield,
  from `Markdoc.parse`.
- `operations.ts`: `recipeProblems(model, core)` and `layoutTable(model)` →
  a grid of cells. Every operation covers adjacent rows. Separate dishes are
  separate blocks. A portion of a result is a row of its own that waits for
  that result.
- `quantity.ts`: parse, scale, round, units, and "I have N" conversion for
  weight.
- `cooking.ts`: the cooking file's path, parse, expiry, toggle, next.

Rounding, two rules:

1. **Careful, the default.** The nearest kitchen measure: a whole number plus
   ⅛ ¼ ⅓ ½ ⅔ ¾, whole grams and milliliters. Three teaspoons or more become
   tablespoons plus teaspoons; a cup that misses a fraction becomes cups plus
   tablespoons. When that is more than 2% off, it reads "≈" and the exact
   amount follows in small type. Under 10 g or mL the step is 0.1. Two percent
   is less than the error of a measuring cup, so a baking amount is never
   rounded by an amount that matters without saying so.
2. **Loose.** The simplest measure within 15%: 3⅓ tsp is 1 Tbsp.

At 1x every amount is as written. An amount written as plain text inside a step
does not scale; at any other scale that step says so. An `ingredient` tag
around it makes it scale. There is no baking flag: a cake's flour is
careful because nothing marked it loose.

### Track 4. The view

Steps | Table switch in view state (`layout`, also read from `?layout=`);
scale panel; before-you-start line; progress line; table; fractions drawn
large in every recipe tag, before-you-start item and table label. The table
takes the largest text size at which the whole recipe fits the visible area,
from 130% to 85%; when none does, 85%, and it scrolls. Of the 24 corpus
recipes, all fit a 1280 x 800 window and 12 fit a 390 x 844 phone; four more
fit its width.

Progress and scale are read from and written to
`_tmp/cooking/<card path without its leading underscore>.json`:
`{at, done: [mark], scale, by}`. The underscore goes because the API refuses a
path with `_content` below the root (`src/lib/box-namespace-resolve.ts`,
`findReservedNestedSegment`). Marks are
readable text ("cream", "step: Heat the oil"), so an edit to the recipe while
cooking does not move a mark to a different operation. A write asserts the
version it read; on a conflict the view reads again and applies the intended
mark (done or not done, never "flip") to what it found. A file whose `at` is over 24 hours old is ignored, by an open view when the
hour comes and by the agent, whose instructions carry the same rule. The README's
view stub adds `_tmp/cooking/**/*.json` to `dependencies`, which is what
refreshes a second device. With the old stub the view still works and reads the
file on opening.

One engine fix goes with this. `GET /api/files/*` answers 304 when the
timestamp matches to the second even if the ETag differs
(`src/webapp/routes/api/register/files.ts`, `etagMatches || mtimeMatches`), so
a second write in one second is invisible to the other device. When
`If-None-Match` is present it decides alone, as RFC 9110 section 13.1.3 says.

### Track 5. Corpus, instructions, docs

Twenty-four real recipes, free to redistribute (US government, pre-1929 books,
and the NHS under OGL v3.0), chosen for structure: divided ingredients, split sauces,
separated eggs, a side dish, parallel work, amounts only in prose. Agents that
see only the plugin's instructions encode them. What they cannot express or
get wrong changes the vocabulary or the instructions, not only the card. The
encoded recipes become fixtures; a test validates each, checks that its table
tiles without gap or overlap, and scales it. All are looked at in the browser
at phone and laptop width.

All 24 were read against the vocabulary before any code. That reading added
forward references, empty operations, units on portions, and the amount forms
`1½`, `2–3` and `C`. It also set one instruction: an operation is worth a cell
when something joins or the cook waits, so "cover, reduce the heat, simmer 10
minutes" is one cell; otherwise a braise is twelve columns wide.

First implementation chunk: Track 1, then Track 3 with its tests.

## Could this be simpler?

- **Progress in view state, as the box had it.** Fails the two-device and
  "what's next?" situations. The file costs no engine code.
- **One rounding rule.** Fails on 3⅓ teaspoons of paprika or on flour,
  whichever way it is set. The mark on the ingredient is the smallest thing
  that separates them, and the agent already guesses core ingredients the
  same way.
- **Operations in frontmatter.** Simpler to parse; keeps the drift.
- **No table.** It is the feature the boxholder asked for by name.
- Cut: a second-view mechanism, a general per-card store, a baking flag,
  purchase units, count-to-weight conversion.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| A box already declares a new field name | Track 5 check | New names avoid it | Clear: schema load error |
| Two devices tap within a second | `cooking` test; two-device check in the browser | Conflict, read, reapply | Clear |
| Two devices tap within milliseconds | No | Accepted: one mark is lost | Silent, costs a tap |
| The cooking file is malformed (an agent wrote it) | Parse test | Read as empty; the next tap replaces it | Clear: marks are gone |
| Progress write refused (offline, shared page) | View test | Local marks stay; a line says so | Clear |
| An operation's id changes while cooking | Parse test | Its mark is dropped | Clear: shows as not done |
| Scaled amount unreadable | Quantity test | Shown as written, "not scaled" | Clear |
| Table taller than the screen at 85% | Looked at in the corpus | Scrolls | Clear |

No critical gap.

## Agent-flow / user-flow edge cases

Walk, way in: tap an operation → view updates its copy → `writeFile`
(PUT `/api/files/_tmp/cooking/…`, `files-write.ts`) → server emits
`file-change` → other open views refetch `files` (`AgentViewRenderer.tsx`,
`cardsChanged`, matches the glob's static prefix `_tmp/cooking/`) → the file's
`etag` changed → they read it. Way out: "Start over" writes an empty list; a
day passes and the view ignores the file; housekeeping deletes the
`_tmp/cooking` folder when nobody has cooked for a week. A house that cooks
more often keeps some small, ignored files.

- Wrong tag or field: ADDRESSED. `op` outside a card with ingredients fails
  validation by name.
- Reused label: DEFERRED. A new operation with the label of one just removed
  takes its mark. Same words, same act, one tap to undo.
- Stale ref: ADDRESSED. A moved card starts with no progress.
- Two agents on one card: ADDRESSED. Marks are by label, not by position.
- Hand-edit drift: ADDRESSED. The operation surrounds the words edited.
- Fabricated value: ADDRESSED. The instructions keep the recipe's words and
  amounts; a label comes from them.
- Validation error UX: ADDRESSED. Each message names the operation's label
  and the fix.
- Partial migration: ADDRESSED. Old cards have no operations and no Table.
- Stored state that never clears: ADDRESSED. See the way out.

## NOT in scope

- A second view per card type: true limit, not needed here.
- Purchase units, count against weight ("15 drumsticks"): no settled rule.
- Progress on single ingredients: the boxholder does not want it now.
- Fractions in free text outside the recipe tags: the app's Markdown draws it.
- Cooking guidance or a skill: the boxholder declined it on 2026-10-22.
- Converting the source box's cards: its agent does that with the README's
  Migration section after deploy. Its local schema and view keep working
  until then, and are deleted after.

## Design decisions

- A recipe with a table opens on Steps, because reading comes before cooking.
  The boxholder chose this. The switch is one tap and is kept in the address.

## Knowledge audits

One entry, `recipe-operations`: asked to save a recipe, the agent writes
operations, core ingredients and before-you-start from the type's
instructions. One entry, `recipe-cooking-progress`: asked "what's next?", the
agent reads the cooking file.

## What will hold this after it ships

Pure functions hold the decisions: rounding, layout, validation, progress.
Ordinary tests reach them. The corpus test holds expressibility. The README
setup test holds the stubs. No new tier.

## Implementation order

1. Track 1. 2. Track 3 with Track 2's validation, checked on six hand-encoded
corpus recipes. 3. Track 4. 4. The rest of the corpus, encoded by agents from
the instructions, and the changes it forces. 5. README, audits, exhibit.

## Rollout shape

Additive. No card changes shape and no migration runs. Boxes with the old view
stub get everything except live refresh between devices.

## Review record

Codex (gpt-6.2-sol) reviewed this plan on 2026-12-21. Adopted: the legal
progress path, marks as intent, the 304 fix, corpus before vocabulary, portion
units, notices for amounts that do not scale, expiry in an open view. Not
adopted: deferring the table grid and the fit to one screen, which the
boxholder asked for by name; a lock on the write route; a recipe revision in
the progress file; dropping the strike-through on used ingredients, which is
derived from the operation and is what the boxholder has been cooking with.
