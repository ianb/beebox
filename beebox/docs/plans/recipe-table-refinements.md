---
title: "Recipe table: ingredient checks, stacked steps, package amounts"
status: active
workstream: recipe-table-refinements
issues: []
---
# Recipe table: ingredient checks, stacked steps, package amounts

Three independent changes to the recipe plugin's view: each ingredient in the
table can be checked off; steps that only continue the step before stack in one
column; an amount that is a common US package says so ("8 Tbsp (1 stick)").
The table and its progress file came from
[recipe-cooking](../implemented-plans/recipe-cooking.md).

**Issues addressed:** none. Searched the queue for "recipe" and "stick butter
package unit". `issues/features/2026-12-21-box-cannot-add-a-second-view-for-a-card-type.md`
is related and stays open.

## Design

### Situations

- When I measure everything before I turn on the stove, I want to tick off each
  thing as it goes in its bowl, so I can see that I have not forgotten the salt.
- When my hands are covered in dough and I finish a step, I want one tap to say
  so, so I can go on without ticking five ingredients I plainly used.
- When a recipe ends "bake, then spread out, then cool", I want to read down a
  list, so it does not look like three separate things happening side by side.
- When the recipe says 8 tablespoons of butter and I have a box of sticks, I
  want to see "1 stick", so I can unwrap one.
- When I never tick ingredients, I want the recipe to work as it did yesterday.

### Right place, right time

| Situation | Act, show, or quiet | Surface and card | Attention |
|---|---|---|---|
| Measuring first | Show | A small check on each ingredient row of the recipe's Table | Waits to be tapped |
| Finishing a step | Act: check its ingredients | The same tap | Silent |
| A run of steps | Show | One column of the Table | In view |
| A package amount | Show | Beside the amount, in Table and Steps | In view, quieter than the amount |
| Not ticking | Quiet | Nothing asks, counts or warns | None |

### Spirit

- **Serves:** "People aren't broken versions of their better selves". An
  unchecked ingredient is only unchecked. Nothing counts it or asks about it.
- **Risks:** "The best stuff comes from people". "(1 stick)" is not the
  recipe's words. Guard: it is drawn small, in parentheses, by the view; the
  card is not changed, and an unrecognized ingredient gets nothing.

### Trust

One automatic action: finishing a step checks its ingredients. The boxholder
chose that over a warning ("just always keep it simple when you mark a larger
unit done"). Each check can be undone with one tap.

### When it goes wrong or does nothing

- Wrong tap: tap again. Unmarking a step leaves its ingredients checked.
- An ingredient left unchecked under a finished step stays plain, not crossed out.
- No known package, or an awkward part of one: only the amount shows.

### Walkthrough

Diana opens granola on the kitchen tablet, Table layout. She ticks oats, then
almonds; each is crossed out. She mixes the rest without ticking and taps "stir
together": the box grays and all seven rows are crossed out. The butter reads
"8 Tbsp (1 stick)". The right-hand column reads "coat", an arrow, "bake 2
hours", an arrow, "spread out, cool"; only "coat" is lit when both mixes are
done. She taps it and "bake" lights below it. On her phone the same marks show.
Tomorrow they are gone.

## Smallest fix and budget

Smallest fix: ingredient ids in `done`, CSS on the last three columns, a butter
special case. The first is wrong for divided ingredients (below).

Chosen: three tracks. Estimate: source and tests 600 changed lines, authored
docs 30, generated 0. Call sites: `Cell` has readers in `view/table.tsx` and
`test/plugins/recipe/table-drawing.ts`; `stepMarks` has two callers (`view.tsx`,
`view/tags.tsx`); `Amount` has callers in `view/table.tsx` and `view/tags.tsx`.

## Stated preferences this plan trades against

- The boxholder: "I want the table view to also allow checking off individual
  ingredients, not just whole steps"; "maybe that's an argument to just always
  keep it simple when you mark a larger unit done". This replaces "no progress
  on single ingredients" in the earlier plan.
- The boxholder: "It seems in a case like that the last three items should be
  one column, but styled in a different way that says 'do this, then this, then
  this', like an arrow and a different style border or an angled/arrow border".
- The boxholder: "We should show that equivalency for things that are normally
  in that kind of unit. We can probably make or find a list of these." Their
  example said 8 oz; the recipe has 8 tablespoons, which is one stick (4 oz).
- Minimal concepts: checks live in the progress file that exists.

## What already exists

- **One file, one change.** `cooking.ts` `applyChange` applies an outcome to
  whatever the file holds, and `CookingSync` applies it again after a reported
  conflict. Checks use both. `CookingSync` needs no change. Its known limit
  stays: two writes within milliseconds can lose one.
- **Amounts that compare.** `quantity.ts`, `comparable(amount, unit)` returns
  teaspoons for volume and grams for weight. Reuse for packages.
- **Layout.** `operations.ts`, `layoutTable`: `depth` and `place` recurse over
  whole results. Extend them to runs.
- **Fit.** `view/table.tsx`, `fitTable`, measures the rendered table. It needs
  no change.

## Prior art (external)

- [Land O'Lakes](https://www.landolakes.com/kitchen-reference/measurements-abbreviations/):
  "One full stick of butter equals 1/2 cup, or 8 tablespoons"; 4 oz, 113 g.
- [Red Star](https://redstaryeast.com/yeast-baking-lessons/yeast-conversion-table/):
  "one (1/4oz) package dry yeast, or 2 1/4 teaspoons dry yeast"; 7 g.
- [King Arthur ingredient weights](https://www.kingarthurbaking.com/learn/ingredient-weight-chart):
  cream cheese 1 cup = 8 oz = 227 g; sweetened condensed milk 1/4 cup = 78 g, so
  a 14 oz can is about 1 1/4 cups.
- [Carnation FAQ](https://www.verybestbaking.com/carnation/faq/): "1 ¼ cups of
  Sweetened Condensed Milk in a 14 oz. can", seen in a search result; the page
  refuses automated reading. The King Arthur weight agrees within 2%.
- Gelatin: sources give one envelope as 2 1/4 tsp, 2 1/2 tsp and "1 tablespoon".
  They disagree, so gelatin is left out.

All evaluated only; facts, no code.

## Ontology

- **ingredient row**: an input that is a listed ingredient, whole or a portion,
  or free text ("water"). An ingredient divided between two operations is two
  rows. A portion of an earlier result has a row in the table but is not an
  ingredient: it has no check and follows its operation, as today.
- **check**: whether one ingredient row is ticked. Kept by operation key, then
  by the row's name.
- **run**: an operation and those that only continue it. Not a tag, not on the
  card; the layout finds it.
- **package**: a US retail unit of one ingredient, with its weight and volume.

## Tracks / scope

### Track 1. Ingredient checks

**Where.** The cooking file gains `ingredients: { [operation]: { [row]: boolean } }`,
empty by default. The briefing suggested adding ingredient ids to `done`. That
fails when an ingredient is divided: finishing "brown, in 1 Tbsp of the oil"
would also check "oil (the rest)". Keys made of an ingredient and an operation
in one string can collide with an operation's label. A field of its own cannot,
and `done` keeps its meaning for the progress count and the Steps highlighting.

**Row name.** The ingredient's id or the text; a portion adds its note or amount:
`oil (the rest)`, `oil (1 Tbsp)`. A repeat in one operation gets ` (2)`.

**Meaning.** A row with a value shows it. A row without one follows its
operation: checked when that is done. So a file from before this change, and an
operation the agent marks by adding one name to `done`, look as they do today.

**Marking.** Marking an operation done sets its rows to true. Unmarking it sets
to true only the rows that had no value, so what looked checked stays checked.
Both happen inside `applyChange`, from rows the change carries. A tap on a row
sets that row. The view builds these changes in one place, so Table boxes and
Steps numbers behave the same.

**Drawing.** A row's cell holds a button (`aria-pressed`) that fills the cell,
with ☐ or ✓ as the before-you-start items have. The row is crossed out when its
own check is set. An unchecked row is lit when its operation is ready, else plain. The hint says "Tap an
ingredient or a box when it is done". Row height does not grow to 44 px, because
twelve ingredients then stop fitting a phone; the target is the whole cell width.

**Progress line.** Still counts operations and before-you-start items. "Start
over" shows as soon as anything is marked, so a cook who ticked only ingredients
can clear them.

**Agent.** The "Cooking along" section describes `ingredients`. Marking an
operation done for someone stays one name in `done`.

- Depends on: a file without the new field parses: `z._default`, as `scale` has.
- Depends on: readers of the file. In this repo, `git grep "_tmp/cooking"` finds
  the plugin, its tests, its README and one knowledge audit. The README invites
  boxes to read it from their own views; `done` is unchanged for them.

### Track 2. Runs in one column

**Rule.** An operation continues another when its only input is that operation's
whole result. A run is an operation and everything that continues it in turn. It
stands in the column of its first operation and covers that operation's rows.
So "coat, bake, cool" is one column even though "coat" itself joins two mixes:
the column belongs to the join, and what only follows it goes below it. An
operation that joins several inputs always starts a column.

**A run of two** stacks too. One relation gets one look; a threshold of three
would make "mix, then bake" read differently from recipe to recipe.

**Shape.** `Cell` content `operation` becomes `{ kind: "run"; operations:
{ key, label }[] }`, one entry when nothing continues it. `depth` counts runs.

**Look.** One cell, boxes stacked with equal heights. Between two boxes the edge
is a shallow arrow pointing down across the column, not a straight line. Each
box is its own button with its own state: lit when ready, plain when waiting,
gray when done. Text for screen readers: the run is an ordered list.
The hint adds "then down, where the edge points down" when a table has a run.

**Phone, fit, print.** Fewer columns make the table narrower, so text gets
larger. Boxes in a run keep the 2.75rem touch height, so a long run over few
rows makes them taller; the fit measures that. Baseline measured on 2026-12-26:
of the 24 corpus recipes 12 fit a 390 x 844 phone and 16 a half-width laptop
pane. Done when neither count falls and no recipe that fit stops fitting. Print has no rules of its own for this
table; the arrow is drawn as a line, not a background, so it prints.

### Track 3. Package equivalents

**List** (`view/packages.tsx`), US only:

| Ingredient | Package | Weight | Volume | Shown in |
|---|---|---|---|---|
| butter | stick | 4 oz (113 g) | 1/2 cup | halves |
| dry yeast | packet | 1/4 oz (7 g) | 2 1/4 tsp | wholes |
| cream cheese | block | 8 oz (227 g) | 1 cup | halves |
| sweetened condensed milk | can | 14 oz (397 g) | 1 1/4 cups | wholes |

Left out: gelatin (above), evaporated milk (5 and 12 oz cans), broth and
tomatoes (several can sizes), eggs (already a count).

**Match.** The text up to the first comma or parenthesis must be the package's
name with only known describing words before or after it ("cold unsalted
butter", "active dry yeast"). The id is not used: it is a private name such as
`cake-butter`. An unknown word means no match, so "peanut butter", "butter
beans" and "fresh yeast" get nothing. A form named later in the text, "cream
cheese, whipped", also rules it out. No match when the text already names the package ("butter (1 stick)").

**Amount.** The exact scaled amount, by `comparable`, over the package's weight
or volume. Shown when within 2% of a whole number of packages, or of halves
where the table says so; 2% is the plugin's own limit for "≈" (`NOTICEABLE`).
Ranges, counts and unread amounts show nothing. 2x of 8 Tbsp gives "2 sticks";
0.5x of 2 1/4 tsp yeast gives nothing.

**Inside steps.** `wordsOf` (`view/text.tsx`) cannot read text that `legible` has
already turned into `FractionText`, so it returns nothing for an ingredient tag
inside a step. The "(not scaled)" note is lost there today for the same reason.
Fix `wordsOf`; both then work.

**Place.** `(1 stick)` in small type after the amount, in the table, the
ingredient list and ingredient tags inside steps. In the list it opens the name
column, so the right-aligned amounts stay aligned.

**US only** is accepted: only the boxholder runs Bee Box. A box elsewhere would
need its own list, chosen by a setting that does not exist.

**Agent.** One line in the instructions: the view adds these, so do not write
them in.

First chunk: Track 1.

## Could this be simpler?

- **Bare ingredient ids as marks.** Fails on divided ingredients, which 10
  corpus cards have.
- **Only derive a check from the operation.** Then unmarking a step unchecks its
  ingredients, which the boxholder ruled out.
- **Stack only runs of three.** Two looks for one relation.
- **Butter alone.** Nearly all the value; the other three are data rows with one
  common size each.
- Cut: a progress count of ingredients, emphasis on forgotten ones, per-box
  package lists, a schema field for packages.

## Subplans

None.

## Failure modes

| What can fail | Test exists? | Handling exists? | Clear-or-silent? |
|---|---|---|---|
| Finishing one use of a divided ingredient checks the other | `cooking.test.ts` | Checks are kept by operation | Clear |
| A file from before the change, or written by the agent, shows done boxes over unchecked rows | `cooking.test.ts` | A row without a value follows its operation | Clear |
| A run leaves a hole or overlap in the grid | `operations.test.ts`, corpus | Layout | Clear |
| An operation in a run is dropped, reversed, or takes in a later join | `operations.test.ts` on the shape above with a later join; corpus: every operation once | Layout | Would be silent |
| A wrong package equivalence | `view/packages.test.ts`, by name and amount | Known words only | Silent, so the test names the near misses |
| Text on the arrow edge at small sizes | Looked at in the browser | Padding | Clear |

## Agent-flow / user-flow edge cases

Walk: tap a box → one change with the operation and its rows → `applyChange` →
`CookingSync.change` shows it, then writes the file → other devices reread by
etag. Way out: "Start over" empties `done` and `ingredients`; a day passes and
the file is ignored.

- Wrong tag / field: ADDRESSED. No new tag or field.
- Stale ref: ADDRESSED. Renaming an operation drops its mark and its rows' checks.
- Two agents or devices: ADDRESSED for reported conflicts; the
  millisecond window above is accepted.
- Hand-edit drift: ADDRESSED. Keys come from the card on each render.
- Fabricated value: ADDRESSED. The equivalent is computed, never written.
- Validation error UX: no new validation.
- Partial migration: ADDRESSED. An older file reads as it did.
- Stored state that never clears: ADDRESSED. Same file and lifetime.

## NOT in scope

- Emphasis on earlier unfinished work: the boxholder said maybe later.
- Checks in the Steps layout's ingredient list: they asked for the table.
- Several package sizes for one ingredient, metric packages.

## Open design questions

None.

## Knowledge audits

`recipe-cooking-progress` covers the file; rerun it, because its section of the
instructions changes. No new entry: what the agent does is unchanged.

## What will hold this after it ships

Pure functions: `ingredientRows`, `applyChange`, `layoutTable`, `packageEquivalent`.
Ordinary tests reach all four; the corpus test holds the layout. The look is
checked by eye in the exhibit.

## Implementation order

One commit each: Track 1, Track 2, Track 3, each with its tests and
instructions. Then the exhibit.

## Rollout shape

Additive. No card changes shape; no migration. iOS: `docs/mobile-contract.md`
names no recipe surface, and no route, bridge message or URL parameter changes.

## Review record

Codex (gpt-6.2-sol) reviewed this plan on 2026-12-26. Adopted: a field of its own
for checks, with rows that follow their operation until ticked; no check on
portions of earlier results; evaporated milk cut; forms named after a comma;
the focused run test; per-recipe fit; the `wordsOf` fix. Not adopted: shipping
butter alone.

It reviewed the diff the same day. Fixed: a homemade ingredient is no package;
an empty list is not "All done". Not adopted: stacking only operations written
next to each other, because the table shows what depends on what, not the order
of the text. Accepted: a row unchecked by hand stays unchecked when the agent
later marks its operation; swapping two inputs with the same text swaps their
checks.
