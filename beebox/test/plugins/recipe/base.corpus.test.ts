// # Recipe corpus: real recipes can be written, drawn and scaled
//
// `corpus/` holds 24 published recipes encoded by agents that had only the
// recipe type's instructions (`corpus/README.md` has the sources). Each must
// validate, and its table must cover every square once.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { cardSchema, parseFrontmatterObject, splitCardContent } from "../../../src/exports/cards.js";
import { recipeBase } from "../../../src/plugins/recipe/base.js";
import { readRecipe } from "../../../src/plugins/recipe/body-model.js";
import { layoutTable } from "../../../src/plugins/recipe/operations.js";
import { measure, parseAmount } from "../../../src/plugins/recipe/quantity.js";
import { tilingFaults } from "./table-drawing.js";

const DIRECTORY = join(import.meta.dirname, "corpus");
const schema = cardSchema("recipe", recipeBase);

/** What the recipe's own text leaves unused, by card. */
const UNUSED: Readonly<Record<string, string[]>> = {
  "Salmon_with_Spring_Onion_Mash.recipe.card": ["black-pepper"],
  "Turkey_Stir-fry.recipe.card": ["black-pepper"],
};

const files = (await readdir(DIRECTORY)).filter((name) => name.endsWith(".recipe.card"));

for (const file of files) {
  void test(`${file} validates, tiles and scales`, async (t) => {
    const content = await readFile(join(DIRECTORY, file), "utf8");
    const frontmatter = parseFrontmatterObject(content) ?? {};
    const { body } = splitCardContent(content);
    t.check(schema.frontmatterSchema.safeParse({ ...frontmatter, type: "recipe" }).success, true);
    t.check((schema.validate?.({ fields: { ...frontmatter, body } }) ?? []).map((issue) => `${issue.severity}: ${issue.message}`),
      (UNUSED[file] ?? []).map((id) => `warning: Ingredient "${id}" is in no operation`));

    const model = readRecipe(body);
    const layout = layoutTable(model);
    t.check({ operations: model.operations.length === 0 ? "none" : "some", faults: tilingFaults(layout) }, { operations: "some", faults: [] });
    // Every operation is in the table once, whichever column it shares.
    t.check(layout.cells.flatMap((cell) => (cell.content.kind === "run" ? cell.content.operations.map((op) => op.key) : [])).toSorted(),
      model.operations.map((op) => op.key).toSorted());

    // Every amount with a number in it scales, and a careful one is close or says so.
    const amounts = model.ingredients.filter((i) => /\d/.test(i.amount));
    t.check(amounts.filter((i) => measure({ amount: i.amount, unit: i.unit, scale: 1.5, isLoose: i.loose }).unscaled).map((i) => i.name), []);
    t.check(amounts.filter((i) => parseAmount(i.amount) !== null && measure({ amount: i.amount, unit: i.unit, scale: 1, isLoose: i.loose }).exact !== null), []);
  });
}
