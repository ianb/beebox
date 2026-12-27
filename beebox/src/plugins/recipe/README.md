# Recipe

## What it is

The recipe plugin is for recipes a box can scale. It ships one card base and
one view:

- `recipe`: a recipe card. Identity is in the frontmatter (`title`,
  `description`, `sources`, `tags`, `hero-image`, `before-you-start`,
  `core-ingredients`); structure is in the body, written with seven Markdoc
  tags: `yield`, `ingredient`, `step`, `op`, `substitution`, `subrecipe` and
  `recipe-section`.
- The `recipe` view, in two layouts. **Steps** is the recipe as written.
  **Table**, offered when the recipe has operations (`op` tags), has a row for
  each ingredient and a box for each thing done to them, sized to fit the
  screen. Steps that only continue the one before are stacked in its column.
- In both: scaling by a fixed step or from the amount of a core ingredient on
  hand, amounts rounded to what a kitchen can measure, and progress. Tapping a
  box or a step number marks it done, with its ingredients, and what comes next
  is highlighted. In the table an ingredient can also be checked by itself.
  Every open copy of the card shows the same marks. They are gone the next
  day and are never committed.
- A `recipe` card template for `bbx create`, seeded with a yield, one
  ingredient and one step.

Nothing here runs until a box activates the plugin and writes the stubs below.
A box without them has no `recipe` type; recipe cards in such a box are
reported by the `plugin-type-unprovided` health check.

## Setup

Three steps, all box files. Commit them.

1. Activate the plugin in `_config/box.json`:

`<box>/_config/box.json`:

```json
{
  "plugins": ["recipe"]
}
```

Keep the box's other settings; add the `plugins` key beside them.

2. Write the schema stub. It completes the plugin's base with the default
type name and re-exports the card template.

`<box>/src/schemas/recipe.ts`:

```ts
import { cardSchema } from "beebox/cards";
import recipe from "beebox/plugins/recipe";
export { template } from "beebox/plugins/recipe";
export default cardSchema("recipe", recipe.schemas["recipe"]);
```

To add a field, wrap the base with `extendSchema` from `beebox/cards`:
`cardSchema("recipe", extendSchema(recipe.schemas["recipe"], { fields: { rating: z.number().optional() } }))`,
with `z` from `beebox/schema`. A field the base already declares is an error.

3. Write the view stub. The view finds the card it renders by `params.path`
among the cards its `dependencies` globs select, so the first glob is
required. The second lets an open recipe follow progress marked on another
device or by the agent.

`<box>/src/views/recipe.tsx`:

```tsx
export { default } from "beebox/plugins/recipe/view";
export const rendersCardTypes = ["recipe"];
export const dependencies = ["**/*.recipe.card", "_tmp/cooking/**/*.json"];
```

The test `test/plugins/recipe/plugin.setup.test.ts` writes these exact
files into a temp box and validates a recipe card that uses every tag, so this
section is what loads.

## Conventions

- The seven tags are valid only in a recipe body. Elsewhere they render as
  authored text, and `bbx validate` warns `Undefined tag`.
- A tag's `amount` takes `1/4`, `1 1/2`, `1½` or a range like `2-3`. Keep the
  author's units and wording; the view scales only `amount`, and marks what it
  could not scale.
- A scaled amount goes to the nearest kitchen measure, with the exact amount
  beside it when that is more than 2% off. `round="loose"` on an ingredient
  lets it go to the simplest measure within 15%.
- An amount that is a common US package says so, "8 Tbsp (1 stick)": butter, dry
  yeast, cream cheese and sweetened condensed milk. The list is `view/packages.tsx`.
- Progress is `_tmp/cooking/<card path without its first underscore>.json`:
  `{at, done, ingredients, scale, by}`. A file whose `at` is over 24 hours old is ignored.
  A box that draws its own recipe view can read and write the same file.
- The view's CSS classes start with `bbx-recipe-`.
- Extend the base with `extendSchema` from `beebox/cards`, not by copying it.

## Migration

### Operations, progress and the table

Existing recipe cards keep working unchanged. To get the new parts:

1. Update the view stub's `dependencies` (Setup, step 3).
2. Add `op` tags, `before-you-start` and `core-ingredients` to the recipes
   people cook from, following the type's instructions. A recipe without them
   still scales and tracks by step.

A box that built its own operation table or cooking view in `src/` can move to
this one:

1. Convert each card: move every operation out of the box's own field into an
   `op` tag around the words that describe it, in its step. Rename the box's
   own before-you-start and scaling fields to `before-you-start` and
   `core-ingredients`.
2. Replace the box's schema and view with the stubs (Setup),
   keeping any field the plugin does not cover in an `extendSchema`.
3. Run `bbx validate`, and open one recipe in each layout.

Until then the box's own schema and view keep working beside the plugin, with
one exception: a box schema that itself declares `before-you-start` or
`core-ingredients` fails to load, because the plugin declares them now. Remove
those two from the box's schema.

### From an engine where `recipe` was built in

For a box created on an engine where `recipe` was built in:

1. List the plugin in `_config/box.json` and write the two stubs (Setup).
2. Run `bbx validate`.

No card changes: the body vocabulary and the frontmatter are the same.
`plugin-type-unprovided` in the health report is the prompt until the stubs
exist.

## Uninstall

Remove `recipe` from `plugins` in `_config/box.json` and commit. The stubs
stay as box code and keep compiling, so existing cards still validate. To
remove the type as well, delete the stubs; recipe cards then show as unknown
types in `bbx validate` until they are moved or deleted.

Tell the person what stays: their recipe cards are untouched; the scaling view
is gone if the view stub is deleted.
