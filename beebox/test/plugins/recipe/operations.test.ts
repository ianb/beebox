// # Recipe operations: checks and table layout
//
// `readRecipe` reads the body, `recipeProblems` says what is wrong with its
// operations, `layoutTable` places them in a grid
// (`src/plugins/recipe/operations.ts`).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { readRecipe } from "../../../src/plugins/recipe/body-model.js";
import { layoutTable, recipeProblems } from "../../../src/plugins/recipe/operations.js";
import { drawTable, tilingFaults } from "./table-drawing.js";

const COOKIES = `
- {% ingredient amount="1" unit="cup" id="butter" %}butter{% /ingredient %}
- {% ingredient amount="1/2" unit="cup" id="sugar" %}sugar{% /ingredient %}
- {% ingredient amount="2" unit="cups" id="flour" %}flour{% /ingredient %}

{% step %}{% op do="cream" with=[{id: "butter", note: "most"}, "sugar"] %}Cream the butter and sugar{% /op %}, then {% op do="mix" with=["cream", "flour"] %}mix in the flour{% /op %}.{% /step %}

{% step %}{% op do="bake 12 min" %}Bake.{% /op %}{% /step %}

{% step %}{% op do="melt" with=[{id: "butter", note: "the rest"}] %}Melt the rest{% /op %} and {% op do="brush" with=["bake 12 min", "melt"] %}brush it on{% /op %}.{% /step %}

{% step %}Serve with 2 cups milk.{% /step %}
`;

const messages = (body: string, core?: string[]) => recipeProblems(readRecipe(body), core ?? []).map((p) => `${p.severity}: ${p.message}`);

// ## The body is read into ingredients, operations and steps
void test("Operations default to the one before; steps know their operations", (t) => {
  const model = readRecipe(COOKIES);
  t.check(model.operations.map((op) => op.inputs.map((i) => (i.kind === "ref" ? i.id : i.text)).join("+")), ["butter+sugar", "cream+flour", "mix", "butter", "bake 12 min+melt"]);
  t.check(model.steps.map((s) => ({ key: s.key, operations: s.operations })), [
    { key: "step: Cream the butter and sugar, then mix in the", operations: ["cream", "mix"] },
    { key: "step: Bake.", operations: ["bake 12 min"] },
    { key: "step: Melt the rest and brush it on.", operations: ["melt", "brush"] },
    { key: "step: Serve with 2 cups milk.", operations: [] },
  ]);
  t.check(recipeProblems(model, ["flour"]), []);
  t.end();
});

// ## The table: rows are inputs, columns are operations, every square is covered once
void test("An operation covers the rows it acts on and the grid has no hole or overlap", (t) => {
  const layout = layoutTable(readRecipe(COOKIES));
  t.check(tilingFaults(layout), []);
  t.checkText(drawTable(layout), `butter (most) | cream | mix > bake 12 min | brush
sugar | cream | mix > bake 12 min | brush
flour | · | mix > bake 12 min | brush
butter (the rest) | melt | · | brush`);
  t.end();
});

void test("A separate dish has its own rows, and an operation that takes nothing has one", (t) => {
  const layout = layoutTable(readRecipe(`{% step %}{% op do="boil water" with=[] %}Boil.{% /op %}{% /step %}
{% step %}{% op do="toss" with=[{text: "greens"}, {text: "oil"}] %}Toss.{% /op %} {% op do="plate" %}Plate.{% /op %}{% /step %}`));
  t.check(tilingFaults(layout), []);
  t.checkText(drawTable(layout), `· | boil water
greens | toss > plate
oil | toss > plate`);
  t.end();
});

// ## Operations that only continue the one before share its column
//
// "coat" joins two mixes, so it starts a column. "bake" and "cool" take only
// what came before, so they go below it, in order. "serve" joins the granola
// and the yogurt, so it starts another. Half of a result is not all of it:
// "pack" takes half the coated oats and stands apart.
void test("A run reads down one column and stops at the next join", (t) => {
  const layout = layoutTable(readRecipe(`{% step %}{% op do="dry" with=[{text: "oats"}, {text: "nuts"}] %}a{% /op %} {% op do="wet" with=[{text: "syrup"}] %}b{% /op %}{% /step %}
{% step %}{% op do="coat" with=["dry", "wet"] %}c{% /op %} {% op do="bake" %}d{% /op %} {% op do="cool" %}e{% /op %}{% /step %}
{% step %}{% op do="serve" with=["cool", {text: "yogurt"}] %}f{% /op %}{% /step %}`));
  t.check(tilingFaults(layout), []);
  t.checkText(drawTable(layout), `oats | dry | coat > bake > cool | serve
nuts | dry | coat > bake > cool | serve
syrup | wet | coat > bake > cool | serve
yogurt | · | · | serve`);

  const halved = layoutTable(readRecipe("{% step %}{% op do=\"coat\" with=[{text: \"oats\"}] %}a{% /op %} {% op do=\"bake\" with=[{id: \"coat\", note: \"half\"}] %}b{% /op %} {% op do=\"pack\" with=[{id: \"coat\", note: \"half\"}] %}c{% /op %}{% /step %}"));
  t.check(tilingFaults(halved), []);
  t.checkText(drawTable(halved), `oats | coat
coat (half) | bake
coat (half) | pack`);
  t.end();
});

// ## A recipe without operations or core ingredients has no problems
void test("An older recipe with repeated ids is left alone", (t) => {
  t.check(messages("{% ingredient id=\"a\" %}x{% /ingredient %} {% ingredient id=\"a\" %}y{% /ingredient %}"), []);
  t.end();
});

// ## Each mistake is named
void test("Each mistake names the operation and what to write", (t) => {
  const listed = "- {% ingredient amount=\"1-2\" id=\"egg\" %}egg{% /ingredient %}\n- {% ingredient id=\"salt\" %}salt{% /ingredient %}\n\n";
  const step = (text: string) => `${listed}{% step %}${text}{% /step %}`;
  t.check(messages(step("{% op do=\"mix\" with=[\"egg\", \"salt\", \"flower\"] %}Mix{% /op %}")), [
    "error: Operation \"mix\" takes \"flower\", which is not the id of an ingredient or an operation",
  ]);
  t.check(messages(step("{% op do=\"beat\" with=[\"egg\"] %}a{% /op %} {% op do=\"fry\" with=[\"beat\"] %}b{% /op %} {% op do=\"serve\" with=[\"beat\"] %}c{% /op %}")), [
    "error: \"beat\" is used more than once; give each use a portion, such as {id: \"beat\", amount: \"1\", unit: \"Tbsp\"} or {id: \"beat\", note: \"the rest\"}",
    "warning: Ingredient \"salt\" is in no operation",
  ]);
  t.check(messages(step("{% op do=\"mix\" with=[\"egg\", {it: \"salt\"}] %}a{% /op %}")), [
    "error: Operation \"mix\": {\"it\":\"salt\"} is not an input; use an id, {id, amount, unit, note} or {text, amount, unit}",
    "warning: Ingredient \"salt\" is in no operation",
  ]);
  t.check(messages(step("{% op do=\"a\" with=[\"b\", \"egg\", \"salt\"] %}a{% /op %} {% op do=\"b\" with=[\"a\"] %}b{% /op %}")), [
    "error: Operation \"a\" waits for its own result",
  ]);
  t.check(messages(`${listed}{% op do="mix" with=["egg", "salt"] %}Mix{% /op %}`), [
    "error: Operation \"mix\" is outside a step; write {% op %} inside {% step %}",
  ]);
  const salted = "- {% ingredient amount=\"1\" unit=\"Tbsp\" id=\"salt\" %}salt{% /ingredient %}\n\n";
  const halves = (unit: string) => `${salted}{% step %}{% op do="brine" with=[{id: "salt", amount: "2", unit: "${unit}"}] %}a{% /op %} {% op do="season" with=["brine", {id: "salt", amount: "1", unit: "tsp"}] %}b{% /op %}{% /step %}`;
  t.check(messages(halves("tsp")), []);
  t.check(messages(halves("Tbsp")), ["warning: The portions of \"salt\" add up to more than the 1 Tbsp listed"]);
  t.check(messages("{% step %}Mix.{% /step %} {% step %}Bake.{% /step %}"), [
    "warning: Two steps run together; leave a blank line between them, or marking one marks the other",
  ]);
  t.check(messages(listed, ["egg", "beef"]), [
    "error: core-ingredients names \"egg\", whose amount \"1-2\" is not a single number",
    "error: core-ingredients names \"beef\", which is not an ingredient id",
  ]);
  t.end();
});
