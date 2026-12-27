// # Recipe plugin: the recipe view
//
// `src/plugins/recipe/view.tsx` is the view a box gives its `recipe` cards. A stub
// at `src/views/recipe.tsx` re-exports it as the default and declares the view
// metadata (`rendersCardTypes`, a `dependencies` glob selecting recipe cards). The
// host sets `params.path` to the card being displayed; the view finds it in
// `cards` and renders its body through the `Markdown` widget with the recipe's
// scoped tags and components.
//
// This renders the built plugin view the way `bbx view check` does after its
// compile step: `dist/plugins/recipe/view.js` is built by the real plugin build
// step, imported through the package `exports` map, given the cards the real
// loader selects, and rendered to a string inside `NodeViewHostProvider`. The
// bundle carries its own Markdoc copy; a `Tag` it builds still renders in the
// host because Markdoc identifies tags by a string check, so the assertions below
// fail if any tag's content is missing.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, not } from "@ianbicking/tap-check/check";
import { makeTmpBox, type TmpBox } from "../../helpers/test-helpers.js";
import { buildPluginBundlesIntoDist } from "../../helpers/plugin-bundles.js";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { buildProps } from "../../../src/cli/commands/view/render-one.js";
import { loadViewCards } from "../../../src/core/views/cards.js";

await buildPluginBundlesIntoDist();
const view = await import("beebox/plugins/recipe/view");
const { NodeViewHostProvider } = await import("beebox/view-widgets");

// A box activates the plugin by naming it in `_config/box.json` and writing the
// stubs its README lists: the schema stub makes `recipe` a card type the loader
// recognizes; the view stub is the view under test.
const SCHEMA_STUB = `import { cardSchema } from "beebox/cards";
import recipe from "beebox/plugins/recipe";
export default cardSchema("recipe", recipe.schemas["recipe"]);
`;
async function activateRecipe(box: TmpBox) {
  await box.write("_config/box.json", JSON.stringify({ plugins: ["recipe"] }, null, 2) + "\n");
  await mkdir(join(box.root, "src", "schemas"), { recursive: true });
  await writeFile(join(box.root, "src", "schemas", "recipe.ts"), SCHEMA_STUB);
}

/** What `bbx view check` does after compiling: props from the real card loader, rendered in the node view host. */
async function renderRecipe(box: TmpBox, params: Record<string, string>) {
  const { cards, files } = await loadViewCards(box.root, ["**/*.recipe.card", "_tmp/cooking/**/*.json"]);
  const props = buildProps({ cards, files, params, boxSlug: "test" });
  return renderToString(createElement(NodeViewHostProvider, { boxSlug: "test", children: createElement(view.default, props) }));
}

const CARD_PATH = "_content/recipes/Dinner.recipe.card";
const DINNER = `---
title: Dinner
description: A weeknight pasta.
sources:
  - { label: The Kitchen }
tags: [pasta]
---
{% yield amount="4" %}4 servings{% /yield %}

- {% ingredient amount="2" unit="cups" %}flour{% /ingredient %}

{% recipe-section name="Sauce" %}
{% subrecipe ref="/_content/recipes/Marinara.recipe.card" %}Make a half batch.{% /subrecipe %}
{% /recipe-section %}

{% step %}Mix the {% ingredient amount="1" unit="tsp" %}salt{% /ingredient %} in.{% /step %}

{% substitution for="flour" %}Use whole wheat.{% /substitution %}
`;

// ## A recipe renders with every tag resolved
//
// `params.path` names the card, and the view finds it in `cards`. The yield text,
// an ingredient amount with its unit, the step text, the substitution, the section
// name and the subrecipe's link target all reach the page, and no raw `{%` is
// left:
void test("params.path names the card, and the view finds it in cards.", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ deps: true, git: true });
  await activateRecipe(box);
  await box.write(CARD_PATH, DINNER);
  await box.write("_content/recipes/Marinara.recipe.card", "---\ntitle: Marinara\n---\n{% yield amount=\"2\" %}2 cups{% /yield %}\n");

  const html = await renderRecipe(box, { path: CARD_PATH });
  const text = html.replace(/<!-- -->/g, "").replace(/<[^>]+>/g, "");
  // The page is generated HTML, so each check keeps the one fragment it names.
  t.check(text, any(String).includes("4 servings"));
  t.check(text, any(String).includes("2 cups"));
  t.check(text, any(String).includes("1 tsp"));
  t.check(text, any(String).includes("in."));
  t.check(text, any(String).includes("Use whole wheat."));
  t.check(text, any(String).includes("Sauce"));
  t.check(text, any(String).includes("Marinara"));
  t.check(html, any(String).includes("Marinara.recipe.card"));
  t.check(html, not(any(String).includes("{%")));

  // ## Without a matching card the view says so

  const bare = await renderRecipe(box, {});
  t.check(bare, any(String).includes("This recipe card is not available."));
});

// ## The Source line links each source where it lives
//
// An in-box ref renders as a `CardLink` to the file's page (in the app the
// view host resolves a relative or `attach/` ref against the recipe card; this
// Node render has no base, so the refs here are box-absolute). A web ref or
// `href` opens a new tab; a label-only source is text. A note follows its
// source in parentheses.
void test("The Source line links in-box refs into the app and shows notes", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ deps: true, git: true });
  await activateRecipe(box);
  await box.write("_content/recipes/Soup.recipe.card", `---
title: Soup
sources:
  - { ref: /_content/recipes/scans/soup-page.jpg, note: Handwritten copy }
  - { ref: /_content/recipes/Granny.recipe.card, label: Granny's version }
  - { ref: "https://example.org/soup" }
  - { href: "https://example.org/stock", label: Stock }
  - { label: A neighbor }
---
Simmer.
`);
  const html = await renderRecipe(box, { path: "_content/recipes/Soup.recipe.card" });
  const line = /<p class="text-sm text-card-soft mb-4">(.*?)<\/p>/.exec(html.replace(/<!-- -->/g, ""))?.[1];
  t.check(line, [
    'Source: <span><a href="/test/views/_content/recipes/scans/soup-page.jpg" class="bbx-theme-link">soup page</a> (Handwritten copy)</span>',
    '<span>, <a href="/test/views/_content/recipes/Granny.recipe.card" class="bbx-theme-link">Granny&#x27;s version</a></span>',
    '<span>, <a href="https://example.org/soup" target="_blank" rel="noreferrer" class="underline">https://example.org/soup</a></span>',
    '<span>, <a href="https://example.org/stock" target="_blank" rel="noreferrer" class="underline">Stock</a></span>',
    "<span>, A neighbor</span>",
  ].join(""));
});

// ## The Table layout draws the operations
//
// Offered when the card has operations and nothing is wrong with them. Each
// operation is a button; the ones that can be done now are marked ready. A
// divided ingredient shows its part, never the whole amount beside a note.
const CHICKEN = `---
title: Braised Chicken
before-you-start: ["Dutch oven"]
core-ingredients: [chicken]
---
- {% ingredient amount="3" unit="lb" id="chicken" %}chicken thighs{% /ingredient %}
- {% ingredient amount="2" unit="Tbsp" id="oil" %}olive oil{% /ingredient %}
- {% ingredient amount="1/2" unit="cup" id="stock" %}stock{% /ingredient %}

{% step %}{% op do="brown" with=["chicken", {id: "oil", amount: "1", unit: "Tbsp"}] id="browned" %}Brown the chicken.{% /op %}{% /step %}

{% step %}{% op do="simmer 30 min" with=["browned", {id: "oil", note: "the rest"}, "stock"] %}Simmer.{% /op %}{% /step %}
`;

void test("A card with operations offers the table, and layout=table opens it", async (t) => {
  const box = await makeTmpBox({ deps: true, git: true });
  await activateRecipe(box);
  await box.write("_content/recipes/Braise.recipe.card", CHICKEN);
  const path = "_content/recipes/Braise.recipe.card";
  const plain = (html: string) => html.replace(/<!-- -->/g, "").replace(/<span aria-hidden="true"><span class="bbx-recipe-num">.*?<\/span><\/span>/g, "");

  const steps = plain(await renderRecipe(box, { path }));
  t.check(steps, any(String).includes(">Table</button>"));
  t.check(steps, any(String).includes("I have"));
  t.check(steps, not(any(String).includes("<table")));

  const table = plain(await renderRecipe(box, { path, layout: "table" }));
  const cells = [...table.matchAll(/<td rowspan="(\d)" colspan="(\d)" data-status="(\w+)"[^>]*>(.*?)<\/td>/gi)]
    .map(([, rows, cols, status, inner]) => `${rows ?? ""}x${cols ?? ""} ${status ?? ""}: ${(inner ?? "").replace(/<[^>]+>/g, "")}`);
  t.check(cells, [
    "1x1 ready: ☐3 lb chicken thighs",
    "2x1 ready: brown",
    "4x1 waiting: simmer 30 min",
    "1x1 ready: ☐1 Tbsp olive oil",
    "1x1 waiting: ☐olive oil (the rest)",
    "2x1 waiting: ",
    "1x1 waiting: ☐1/2 cup stock",
  ]);
});

// ## A package follows the amount, in the list, in a step and in the table
//
// Inside a step the words have been redrawn for fractions by the time the tag
// renders, so this also covers reading them back.
void test("Eight tablespoons of butter are a stick wherever the amount shows", async (t) => {
  const box = await makeTmpBox({ deps: true, git: true });
  await activateRecipe(box);
  const path = "_content/recipes/Toast.recipe.card";
  await box.write(path, `---
title: Toast
---
- {% ingredient amount="8" unit="tablespoons" id="butter" %}unsalted butter, melted{% /ingredient %}

{% step %}{% op do="brush" with=["butter", {text: "bread"}] %}Brush with {% ingredient amount="1/4" unit="cup" %}butter{% /ingredient %}.{% /op %}{% /step %}
`);
  const words = (html: string) => html.replace(/<!-- -->/g, "").replace(/<span aria-hidden="true">.*?<\/span><\/span>/g, "").replace(/<[^>]+>/g, "");
  const steps = words(await renderRecipe(box, { path }));
  t.check(steps, any(String).includes("8 Tbsp (1 stick) unsalted butter, melted"));
  t.check(steps, any(String).includes("1/4 cup (1/2 stick) butter"));
  t.check(words(await renderRecipe(box, { path, layout: "table" })), any(String).includes("8 Tbsp (1 stick) unsalted butter, melted"));
});

// ## A run is a list of buttons, each with its own state
void test("A run's operations are separate buttons, in order", async (t) => {
  const box = await makeTmpBox({ deps: true, git: true });
  await activateRecipe(box);
  const path = "_content/recipes/Braise.recipe.card";
  await box.write(path, `${CHICKEN}\n{% step %}{% op do="rest" %}Rest.{% /op %} {% op do="carve" %}Carve.{% /op %}{% /step %}\n`);
  const html = await renderRecipe(box, { path, layout: "table" });
  t.check([...html.matchAll(/<li data-status="(\w+)">.*?<button type="button" aria-pressed="(\w+)">(.*?)<\/button>/g)].map(([, status, pressed, label]) => `${status ?? ""} ${pressed ?? ""}: ${(label ?? "").replace(/<!-- -->|<span.*<\/span>/g, "")}`), [
    "waiting false: simmer 30 min",
    "waiting false: rest",
    "waiting false: carve",
  ]);
});

void test("A broken operation keeps the steps and says what to fix", async (t) => {
  const box = await makeTmpBox({ deps: true, git: true });
  await activateRecipe(box);
  await box.write("_content/recipes/Braise.recipe.card", CHICKEN.replace('"stock"]', '"stick"]'));
  const html = await renderRecipe(box, { path: "_content/recipes/Braise.recipe.card", layout: "table" });
  t.check(html, not(any(String).includes("<table")));
  t.check(html, any(String).includes("The table is not available until this is fixed"));
  t.check(html, any(String).includes("&quot;stick&quot;, which is not the id"));
});
