---
title: "Recipe plugin: operation table, before-you-start, cooking progress, scale by ingredient, rounding"
workstream: recipe-plugin-cooking
area: recipe
needs: [design]
filed-by: agent
discovered-by: Ian
discovered-in: main — promoted from a box agent's system feedback, 2026-12-21
resolution: implemented
---

**Closed (implemented, 2026-12-21):** Operation table, before-you-start, shared progress, scaling by a core ingredient, kitchen rounding, larger fractions and fit to screen are in the recipe plugin (plan: recipe-cooking).

A box extended the recipe plugin in its own code while the boxholder cooked from
it: an extended schema (`extendSchema` on `beebox/plugins/recipe`) and a view
that wraps `beebox/plugins/recipe/view`. The boxholder wants most of it in the
plugin. The box's version works but was built in one evening around the limits
of what a box can extend, so it is a reference for behavior, not a design.

## What the box built

1. **Operation table.** A table in the style of "Cooking for Engineers": one row
   per ingredient, operations as columns to the right, each operation cell
   spanning the rows it acts on (ingredients or earlier results). Reading left
   to right gives the order of work.
   - Ingredient tags carry an `id`. Frontmatter holds an ordered list of
     operations; each has a label, an optional `id`, and an optional list of
     what it takes: ingredient ids, earlier operation ids, a part of a divided
     ingredient, or free text that is not an ingredient. An operation that
     names nothing takes the one before it.
   - Validation rejects unknown ids, a result used twice, an ingredient with an
     id that no operation uses, and duplicate ids. An ingredient with no id is
     listed under the table as not in the steps.
   - Rows are ordered by walking the tree, so each cell covers adjacent rows.
     Separate dishes in one recipe get separate blocks.
2. **Before you start.** A short list shown at the top of both layouts: the
   oven and its temperature, and special or sized vessels (bread pan, 9 x 13
   pan, sheet pan, Dutch oven). Everyday saucepans, bowls and skillets do not
   belong in it. It is one compact line of tickable items.
3. **Cooking progress.** Tapping a before-you-start item or an operation marks
   it done. Done cells gray out and the ingredients they used are struck
   through. The next operations and their ingredient rows are highlighted. A
   summary line shows how many are done and what is next, with a start-over
   control. Progress must not go in version control and is stale within a day.
4. **Scale by one ingredient.** Beside the fixed multipliers, a control "I have
   N unit of ingredient" sets the scale. It offers only the recipe's core
   ingredients, named in a frontmatter list; without the list the view guesses
   the heaviest. Weights convert between lb, oz, g and kg.
5. **Rounding scaled amounts.** At 1x amounts show as written. Scaled amounts
   round to a whole number plus a common fraction; teaspoons roll up to
   tablespoons, and cups that miss a fraction become cups plus tablespoons.
   When the shown amount is more than 5% off, a mark gives the exact amount.
   Recipes tagged as baking use 2% and print the exact amount.
6. **Legible fractions.** Unicode fraction characters are too small to read at
   a glance while cooking. Amounts are drawn as a large numerator over
   denominator. The box did this only for amounts, not the yield line or step
   prose.
7. **Fit to screen.** In full-screen focus the table fills the width, and the
   goal is that the whole recipe fits on one screen without growing taller
   than it. On a phone the text shrinks to no less than 85% before it scrolls
   sideways.

## Tensions to settle in design

- **Two descriptions of the same work.** The operation tree and the `step`
  prose can drift. The plugin has to say which is the source, or how they are
  kept in agreement.
- **Steps and Table are two views of one type.** A box can bind only one view
  to a card type, so the box made the table a layout inside a wrapper. See
  `2026-12-21-box-cannot-add-a-second-view-for-a-card-type.md`.
- **Where progress lives.** View state is not shared between a phone at the
  stove and a laptop, the agent sees taps only while the card is open beside
  chat, and setting view state from a link replaces all of it. An attach file
  gets committed. See
  `2026-12-21-no-unversioned-expiring-per-card-state-for-views.md`.
- **What is safe to round.** Too exact and too rounded both failed in use.
  Seasonings in a braise round freely; leavening and flour in a cake do not. A
  per-ingredient tolerance or a recipe-level baking flag is a start. Rounding
  to a purchase unit (sticks of butter, whole eggs, cans) is the next request.
- **Unit conversion.** Scale-by-ingredient handles weight only. Volume, and a
  count against a weight ("15 drumsticks" against pounds), are missing.
- **Schema checks re-parse the body.** The box's check finds ingredient tags
  with a regular expression because a schema check has no access to the parsed
  ingredient list with ids and amounts.

## Smaller gaps the box reported

- The yield line did not follow the scale in the box's view. Compare
  `../closed/bugs/2026-08-21-recipe-yield-does-not-scale.md` before treating
  this as new.
- Free-text items in the table and amounts written inside step prose do not
  scale.
- One card's steps held leftover `@{...}` markup, which the plugin rendered as
  literal text.
- A schema check reported at warning severity blocked a commit. See
  `../closed/bugs/2026-12-21-warning-severity-schema-check-blocks-a-box-commit.md`.
