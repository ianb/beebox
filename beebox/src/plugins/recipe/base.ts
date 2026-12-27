/**
 * Recipe base (the recipe plugin): identity in frontmatter (title,
 * description, sources, tags, hero image), structure in the body via the
 * recipe Markdoc vocabulary (`{% ingredient %}`, `{% step %}`, `{% op %}`, `{% yield %}`,
 * `{% substitution %}`, `{% subrecipe %}`, `{% recipe-section %}`). A box
 * completes it as `cardSchema("recipe", recipe.schemas["recipe"])`.
 */

import { body, LabeledSourcesEntrySchema, type CardSchemaConfig } from "../../exports/cards.js";
import { z } from "../../exports/schema.js";
import { readRecipe } from "./body-model.js";
import { recipeProblems } from "./operations.js";
import { recipeTags } from "./tags.js";

/**
 * A representative image — exactly one of `ref` (into the recipe's attach scope,
 * e.g. `attach/finished.jpg`) or `href` (an external URL).
 */
const RecipeHeroImage = z
  .object({
    ref: z.string().optional(),
    href: z.string().optional(),
  })
  .refine((h) => (h.ref === undefined) !== (h.href === undefined), {
    message: "hero-image needs exactly one of ref / href",
  });

const recipeFields = {
  title: z.string(),
  description: z.string().optional(),
  // Where the recipe came from: a page, a card, or a named cookbook or person.
  sources: z.array(LabeledSourcesEntrySchema).optional(),
  tags: z.array(z.string()).optional(),
  "hero-image": RecipeHeroImage.optional(),
  // The oven and any special or sized pan: what to deal with before step 1.
  "before-you-start": z.array(z.string().min(1)).optional(),
  // Ingredient ids the view offers for "I have 5 lb of this".
  "core-ingredients": z.array(z.string().min(1)).optional(),
  body: body(z.string()),
};

const coreSchema = z.array(z.string()).catch([]);

export const recipeBase: CardSchemaConfig<string, typeof recipeFields> = {
  brief: "A scalable recipe",
  description: "A recipe with scaling-aware ingredients, steps, and substitutions via the recipe Markdoc tags",
  category: "authored",
  fields: recipeFields,
  markdocTags: recipeTags,
  validate: ({ fields }) => {
    const text = z.string().catch("").parse(fields["body"]);
    return recipeProblems(readRecipe(text), coreSchema.parse(fields["core-ingredients"]))
      .map((problem) => ({ type: "validation", ...problem }));
  },
  instructions: `# Recipe Cards

Recipes live in \`_content/recipes/\`. Organize with subdirectories only if
the user wants that — don't impose a taxonomy.

## Frontmatter

- \`title:\` — required. Recipe name.
- \`description:\` — optional prose.
- \`sources:\` — optional. Where the recipe came from, as a list of entries.
  Each entry has one of \`href\` (an external URL) or \`ref\` (a card, e.g. a
  frozen \`*.webpage.card\`), and optional \`label\` display text. A source
  with nothing to point at (a cookbook, a person) is a \`label\` alone. E.g.
  \`sources: [{label: "The Kitchen"}]\` or
  \`sources: [{href: "<the recipe's URL>", label: "Serious Eats"}]\`.
- \`tags:\` — optional array of strings.
- \`hero-image:\` — optional representative image, as an object with
  exactly one of \`ref\` (into this card's attach scope, e.g.
  \`{ref: "attach/finished.jpg"}\`) or \`href\` (an external URL).
- \`before-you-start:\` — optional list of a few words each: the oven
  temperature, and any special or sized vessel (a 9 x 13 pan, a loaf pan, a
  sheet pan, a Dutch oven). E.g. \`["Oven to 350°F", "9 x 13 pan, oiled"]\`.
  Leave out saucepans, skillets, pots, bowls and ingredients.
- \`core-ingredients:\` — optional list of ingredient ids, e.g.
  \`[chicken]\`: what a person would scale the recipe by because they have a
  certain amount of it, such as the meat, the beans, or the flour of a bread.
  Your best guess, usually one or two, never a seasoning. The view offers "I
  have [5] [lb] chicken". That ingredient's tag needs an \`amount\` that is
  one number.

## Body

Markdoc-annotated markdown. Vocabulary:

- \`{% yield amount="4" %}4 servings{% /yield %}\` — the scaling base.
  \`amount\` is the number the recipe view multiplies against when
  scaling; the body text is human-readable.
- \`{% ingredient amount="2" unit="cups" id="flour" %}all-purpose
  flour{% /ingredient %}\` — inline (within a step's prose) or block
  (typically inside a list item). The view shows the amount, the unit, then
  the text, and scales the amount; do not repeat the amount in the text. It
  adds common US packages by itself, "8 Tbsp (1 stick)" for butter; do not
  write them in.
  Words that tell it apart go inside the tag, because the table shows only the
  tag: \`amount="4" id="whites"\`, then "egg whites".
  - \`amount\` takes \`2\`, \`1/4\`, \`1 1/2\`, \`1½\` or a range \`2-3\`. Write
    "half a teaspoon" as \`1/2\`. Leave it out when there is none ("salt, to
    taste"). A size belongs in the text: \`amount="2" unit="cans"\`, then
    "(15 oz each) kidney beans".
  - \`id\` names it for operations and \`core-ingredients\`.
  - \`round="loose"\` marks an amount nobody measures exactly: dried spices
    and herbs, pepper, garlic, a garnish, oil for the pan. Scaled, it goes to
    the simplest nearby measure (3 1/3 tsp becomes 1 Tbsp). Never on flour,
    leavening, yeast, salt in a dough, gelatin, or eggs; when unsure, leave it
    out.
  - An amount in plain words inside a step does not scale, and the view says
    so. Where a step repeats a total ("the remaining 1 Tbsp oil"), use an
    \`ingredient\` tag there, with no \`id\`. An amount for each piece or
    serving ("2 Tbsp filling per wrapper") must not scale: leave it as words,
    and repeat it in the operation's \`do\`, which is all the table shows.
- \`{% step %}First, do this thing.{% /step %}\` — one step of the
  recipe. Numbered automatically by the recipe view (CSS counter).
- \`{% op do="cream" with=["butter", "sugar"] %}Cream the butter and
  sugar{% /op %}\` — an operation, inside a step. See Operations.
- \`{% substitution for="buttermilk" %}Use milk + 1 tbsp lemon
  juice.{% /substitution %}\` — a substitution. \`for\` names the
  ingredient or step being substituted.
- \`{% subrecipe ref="/_content/recipes/sauces/Marinara.recipe.card" %}
  Make a half batch.{% /subrecipe %}\` — link to a sibling recipe.
  \`ref\` is a card path — see PROVENANCE for ref semantics.
- \`{% recipe-section name="Sauce" %}…{% /recipe-section %}\` — block.
  Groups a sub-recipe within a recipe (e.g. sauce + pasta in one card).
  Optional.

Free-form markdown headings (\`## Notes\`, \`## Equipment\`) work
alongside the tags for sections that don't need structure.

## Operations

Operations let the recipe view draw the recipe as a table: ingredients down
the side, and to their right a box for each thing done to them. A box that only
continues the one before goes below it, not beside it. A person taps each box
as they cook. Write them for any recipe that combines ingredients;
without them it still reads, scales and tracks by step.

Give every ingredient an \`id\` (except grease for the pan), then wrap the
words that describe each operation, inside its step. Do not change the
recipe's words to fit. A whole body:

\`\`\`
{% yield amount="4" %}4 servings{% /yield %}

## Ingredients

- {% ingredient amount="3" unit="lb" id="chicken" %}chicken thighs{% /ingredient %}
- {% ingredient amount="2" unit="Tbsp" id="oil" round="loose" %}olive oil{% /ingredient %}
- {% ingredient amount="1" id="onion" %}onion, chopped{% /ingredient %}
- {% ingredient amount="1" unit="cup" id="stock" %}stock{% /ingredient %}

## Steps

{% step %}{% op do="brown" with=["chicken", {id: "oil", amount: "1", unit: "Tbsp"}] id="browned" %}Brown the chicken in half the oil{% /op %} and set it aside.{% /step %}

{% step %}{% op do="soften 5 min" with=["onion", {id: "oil", note: "the rest"}] id="softened" %}Soften the onion in the remaining oil, 5 minutes.{% /op %}{% /step %}

{% step %}{% op do="simmer 30 min, covered" with=["browned", "softened", "stock"] %}Return the chicken, add the stock, cover, and simmer 30 minutes.{% /op %}{% /step %}
\`\`\`

A list may be grouped with \`{% recipe-section name="Sauce" %}\` around its
items. Prep time, serving size and tips are plain text under \`## Notes\`.

- \`do\` is the box's label, in a few words from the recipe: a verb, plus the
  time or temperature that matters ("bake 25 min at 350°F"). The table does
  not show the clock: a box stands as far left as its ingredients allow. When
  the recipe says when to begin, say it here ("bake fish, when potatoes are
  turned"). Start an optional one with "optional:".
- \`with\` lists what goes in; its order is the order of the rows, so put the
  main thing first:
  - an ingredient's \`id\`;
  - an operation's \`id\` (its \`do\` when it has none): the result of that
    operation. It may come later in the recipe ("cover with the frosting,
    below");
  - part of either, when it is divided: \`{id: "oil", amount: "1", unit:
    "Tbsp"}\` or \`{id: "sauce", note: "half"}\`. Every use of a divided
    thing is written this way, including broth and solids after straining;
  - \`{text: "water", amount: "3", unit: "quarts"}\`, for something the
    ingredient list leaves out. It gets a row too, so skip water that is only
    for soaking or boiling unless its amount matters.
- Without \`with\`, an operation acts on the result of the one before it.
- An operation is worth a box when something joins or the cook waits. Merge
  the rest: "add the stock, cover, simmer 10 minutes" is one box even across
  two steps; wrap the words with the wait. Most recipes have 3 to 8.
- What is served on or over something joins it. A side dish served alongside
  is its own chain that nothing takes.
- Heating the oven or greasing the pan is not an operation; it goes in
  \`before-you-start\`.
- Operations do not nest. One sentence that covers two ("combine each mixture
  in its own bowl"): wrap it as the first and put an empty one beside it,
  \`{% op do="mix beef" with=["beef", "egg"] %}{% /op %}\`.

\`bbx validate\` reports an operation that takes something unknown, a result
used twice, and an ingredient no operation uses. That last one is often a
slip in the recipe: leave the recipe alone and tell the person.

## Cooking along

While someone cooks, the view keeps their progress in
\`_tmp/cooking/content/recipes/<file>.recipe.card.json\` (the card's path
without its first underscore). It is not versioned; ignore one whose \`at\` is
over 24 hours old. \`done\` lists what is finished: an operation's \`id\` or
\`do\`, \`step: <opening words>\` for a step without operations, and
\`before: <item>\`. \`ingredients\` holds what is checked one by one, by
operation: \`{"brown": {"chicken": true}}\`; an ingredient that is not there
follows its operation. \`scale\` multiplies the amounts. To answer "what's
next?", read it with the card. To mark something done for them, add its name
to \`done\` and set \`at\` to now; an open view follows.

## Fidelity

When you structure a recipe from something the user wrote or saved, keep
their measurements and wording exactly as given: \`unit="tbsp"\` and body
text "1 tbsp", never "1 T"; "1/2 cup" stays "1/2 cup", not "½ c".
Abbreviating units silently is a real cooking hazard ("1 T" vs "1 t" is a
3× error), and any silent edit to their quantities undermines trust in the
whole card. Convert or normalize only when asked, and say that you did.

## File naming

\`_content/recipes/Recipe_Name.recipe.card\``,
};
