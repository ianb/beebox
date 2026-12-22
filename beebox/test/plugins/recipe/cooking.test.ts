// # Recipe progress: the cooking file
//
// What is done and at what scale, for one card, for one day
// (`src/plugins/recipe/cooking.ts`).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { readRecipe } from "../../../src/plugins/recipe/body-model.js";
import { applyChange, cookingPath, formatCooking, operationStatuses, parseCooking } from "../../../src/plugins/recipe/cooking.js";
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
  const text = formatCooking(applyChange(null, { change: { kind: "mark", keys: ["cream"], done: true }, now: NOW }));
  t.check(parseCooking(text, NOW + 23 * HOUR)?.done, ["cream"]);
  t.check(parseCooking(text, NOW + 25 * HOUR), null);
  t.check(parseCooking("{", NOW), null);
  t.check(parseCooking('{"at": "yesterday", "done": ["cream"]}', NOW), null);
  t.check(parseCooking('{"at": "2026-03-04T17:00:00Z", "done": ["cream"]}', NOW), { at: "2026-03-04T17:00:00Z", done: ["cream"], scale: 1, by: null });
  t.end();
});

// ## A change is an outcome, so two devices do not undo each other
void test("A mark applied to newer progress keeps what the other device did", (t) => {
  const theirs = applyChange(null, { change: { kind: "mark", keys: ["cream"], done: true }, now: NOW });
  const both = applyChange(theirs, { change: { kind: "mark", keys: ["sift"], done: true }, now: NOW });
  t.check(both.done, ["cream", "sift"]);
  t.check(applyChange(both, { change: { kind: "mark", keys: ["sift"], done: true }, now: NOW }).done, ["cream", "sift"]);
  t.check(applyChange(both, { change: { kind: "mark", keys: ["cream"], done: false }, now: NOW }).done, ["sift"]);
  // A tap saved late does not make newer progress look old.
  t.check(applyChange(both, { change: { kind: "mark", keys: ["fold"], done: true }, now: NOW - HOUR }).at, both.at);
  t.end();
});

void test("Starting over clears the marks and keeps the scale", (t) => {
  const scaled = applyChange(null, { change: { kind: "scale", scale: 2, by: null }, now: NOW });
  const marked = applyChange(scaled, { change: { kind: "mark", keys: ["cream"], done: true }, now: NOW });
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
