// # Recipe progress: the cooking file
//
// What is done and at what scale, for one card, for one day
// (`src/plugins/recipe/cooking.ts`).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { readRecipe } from "../../../src/plugins/recipe/body-model.js";
import { applyChange, cookingPath, formatCooking, ingredientRows, isChecked, operationStatuses, parseCooking, type Cooking, type CookingChange } from "../../../src/plugins/recipe/cooking.js";
import { resolveBoxNamespacePath } from "../../../src/lib/box-namespace-resolve.js";

const NOW = Date.parse("2026-03-04T18:00:00Z");
const HOUR = 60 * 60 * 1000;

// ## The path is one the file API accepts
void test("The cooking file's path mirrors the card's and is inside the box namespace", (t) => {
  const path = cookingPath("_content/recipes/Pie.recipe.card");
  t.check(path, "_tmp/cooking/content/recipes/Pie.recipe.card.json");
  t.check(resolveBoxNamespacePath("/box", path).ok, true);
  t.end();
});

// ## Progress lasts a day; anything unreadable is no progress
void test("A file a day old, or malformed, is no progress", (t) => {
  const text = formatCooking(applyChange(null, { change: { kind: "mark", keys: ["cream"], done: true, rows: [] }, now: NOW }));
  t.check(parseCooking(text, NOW + 23 * HOUR)?.done, ["cream"]);
  t.check(parseCooking(text, NOW + 25 * HOUR), null);
  t.check(parseCooking("{", NOW), null);
  t.check(parseCooking('{"at": "yesterday", "done": ["cream"]}', NOW), null);
  t.check(parseCooking('{"at": "2026-03-04T17:00:00Z", "done": ["cream"]}', NOW), { at: "2026-03-04T17:00:00Z", done: ["cream"], ingredients: {}, scale: 1, by: null });
  t.end();
});

// ## A change is an outcome, so two devices do not undo each other
void test("A mark applied to newer progress keeps what the other device did", (t) => {
  const theirs = applyChange(null, { change: { kind: "mark", keys: ["cream"], done: true, rows: [] }, now: NOW });
  const both = applyChange(theirs, { change: { kind: "mark", keys: ["sift"], done: true, rows: [] }, now: NOW });
  t.check(both.done, ["cream", "sift"]);
  t.check(applyChange(both, { change: { kind: "mark", keys: ["sift"], done: true, rows: [] }, now: NOW }).done, ["cream", "sift"]);
  t.check(applyChange(both, { change: { kind: "mark", keys: ["cream"], done: false, rows: [] }, now: NOW }).done, ["sift"]);
  // A tap saved late does not make newer progress look old.
  t.check(applyChange(both, { change: { kind: "mark", keys: ["fold"], done: true, rows: [] }, now: NOW - HOUR }).at, both.at);
  t.end();
});

void test("Starting over clears the marks and keeps the scale", (t) => {
  const scaled = applyChange(null, { change: { kind: "scale", scale: 2, by: null }, now: NOW });
  const marked = applyChange(scaled, { change: { kind: "mark", keys: ["cream"], done: true, rows: [] }, now: NOW });
  const { done, scale } = applyChange(marked, { change: { kind: "start-over" }, now: NOW });
  t.check({ done, scale }, { done: [], scale: 2 });
  t.end();
});

// ## An operation is ready when everything it takes is done
void test("An operation is ready once the results it takes, whole or in part, are done", (t) => {
  const model = readRecipe(`{% step %}{% op do="simmer" with=[{text: "sauce"}] id="sauce" %}Simmer.{% /op %}{% /step %}
{% step %}{% op do="brush" with=[{text: "chicken"}, {id: "sauce", note: "half"}] %}Brush.{% /op %}{% /step %}
{% step %}{% op do="bake" with=["brush", {id: "sauce", note: "the rest"}] %}Bake.{% /op %}{% /step %}`);
  t.check(Object.fromEntries(operationStatuses(model, new Set())), { sauce: "ready", brush: "waiting", bake: "waiting" });
  t.check(Object.fromEntries(operationStatuses(model, new Set(["sauce"]))), { sauce: "done", brush: "ready", bake: "waiting" });
  t.end();
});

// ## An ingredient is checked by itself, or with its operation
//
// The oil is divided, so finishing "brown" must not check the oil that waits
// for the stock. "browned" is an earlier result, not an ingredient.
const BRAISE = readRecipe(`- {% ingredient amount="3" unit="lb" id="chicken" %}chicken{% /ingredient %}
- {% ingredient amount="2" unit="Tbsp" id="oil" %}oil{% /ingredient %}

{% step %}{% op do="brown" with=["chicken", {id: "oil", amount: "1", unit: "Tbsp"}] id="browned" %}Brown.{% /op %}{% /step %}
{% step %}{% op do="simmer" with=[{id: "browned", note: "half"}, {id: "oil", note: "the rest"}, {text: "water"}, {text: "water"}] %}Simmer.{% /op %}{% /step %}`);
const ROWS = [...ingredientRows(BRAISE).values()];
const at = (index: number) => ROWS[index] ?? { operation: "", name: "" };

const cook = (from: Cooking | null, changes: readonly CookingChange[]) =>
  changes.reduce<Cooking | null>((cooking, change) => applyChange(cooking, { change, now: NOW }), from);
const mark = (key: string, done: boolean): CookingChange => ({ kind: "mark", keys: [key], done, rows: ROWS.filter((row) => row.operation === key) });
const checked = (cooking: Cooking | null) => ROWS.filter((row) => isChecked(cooking, row)).map((row) => row.name);

void test("Each ingredient an operation takes is a row of its own, and an earlier result is not one", (t) => {
  t.check(ROWS, [
    { operation: "browned", name: "chicken" },
    { operation: "browned", name: "oil (1 Tbsp)" },
    { operation: "simmer", name: "oil (the rest)" },
    { operation: "simmer", name: "water" },
    { operation: "simmer", name: "water (2)" },
  ]);
  t.end();
});

void test("Finishing an operation checks its ingredients; undoing it leaves them checked", (t) => {
  const browned = cook(null, [mark("browned", true)]);
  t.check(checked(browned), ["chicken", "oil (1 Tbsp)"]);
  const undone = cook(browned, [mark("browned", false)]);
  t.check({ done: undone?.done, checked: checked(undone) }, { done: [], checked: ["chicken", "oil (1 Tbsp)"] });
  // One forgotten, and unchecked by hand, stays unchecked through both.
  const forgotten = cook(browned, [{ kind: "check", row: at(1), checked: false }]);
  t.check(checked(forgotten), ["chicken"]);
  t.check(checked(cook(forgotten, [mark("browned", false)])), ["chicken"]);
  t.check(checked(cook(null, [{ kind: "check", row: at(3), checked: true }])), ["water"]);
  t.check(checked(cook(browned, [{ kind: "start-over" }])), []);
  t.end();
});

// The agent marks an operation by adding its name to `done`, and a file from
// before ingredients had checks holds nothing else.
void test("Ingredients nobody checked follow their operation, and stay checked when it is undone", (t) => {
  const written = parseCooking('{"at": "2026-03-04T17:00:00Z", "done": ["browned"]}', NOW);
  t.check(checked(written), ["chicken", "oil (1 Tbsp)"]);
  t.check(checked(cook(written, [mark("browned", false)])), ["chicken", "oil (1 Tbsp)"]);
  t.end();
});
