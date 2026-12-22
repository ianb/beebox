// # Recipe amounts: scaling and rounding
//
// `measure` shows an amount at a scale. Two rules round it: careful (the
// default, for flour) and loose (`round="loose"`, for paprika).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { measure, parseAmount, plainAmounts, restatesAmount, scaleFromAmount, scaleYield, spellFractions } from "../../../src/plugins/recipe/quantity.js";

/** "text", or "text (exact)" when the shown measure is noticeably off. */
function show(written: string, { scale, isLoose }: { scale: number; isLoose?: boolean }): string {
  const [amount, unit] = written.split("|");
  const m = measure({ amount: amount ?? "", unit: unit ?? "", scale, isLoose: isLoose ?? false });
  if (m.unscaled) return `${m.text} [not scaled]`;
  return m.exact === null ? m.text : `${m.text} (${m.exact})`;
}

// ## Amounts are read as cooks write them
void test("Fractions, mixed numbers, glyphs and decimals are numbers; words are not", (t) => {
  t.check(["2", "1/4", "1 1/2", "1½", "½", "1.5", "a few", "1/0", ""].map(parseAmount), [2, 0.25, 1.5, 1.5, 0.5, 1.5, null, null, null]);
  t.check(spellFractions("1½ C and ¼ tsp"), "1 1/2 C and 1/4 tsp");
  t.end();
});

// ## At 1x an amount is as written
void test("At 1x nothing is rounded, and a single-letter unit is spelled out", (t) => {
  t.check(show("5/7|cup", { scale: 1 }), "5/7 cup");
  t.check(show("1|T", { scale: 1 }), "1 Tbsp");
  t.check(show("1|t", { scale: 1 }), "1 tsp");
  t.check(show("1/3|C", { scale: 1 }), "1/3 cup");
  t.check(show("a few|sprigs", { scale: 1 }), "a few sprigs");
  t.end();
});

// ## Careful: a kitchen measure, and the exact amount when it is more than 2% off
void test("Careful rounding keeps a baking amount within 2% or says the exact amount", (t) => {
  t.check(show("2 1/4|cups", { scale: 2 }), "4 1/2 cups");
  t.check(show("1|tsp", { scale: 10 / 3 }), "1 Tbsp + 1/3 tsp");
  t.check(show("1/3|cup", { scale: 1.5 }), "1/2 cup");
  t.check(show("2/3|cup", { scale: 1.3 }), "3/4 cup + 2 Tbsp");
  t.check(show("3|g", { scale: 1.5 }), "4.5 g");
  t.check(show("125|g", { scale: 1.5 }), "188 g");
  t.check(show("1/4|tsp", { scale: 1.5 }), "3/8 tsp");
  t.check(show("1|", { scale: 1.4 }), "1 1/3 (1.4)");
  t.check(show("1/8|tsp", { scale: 0.5 }), "1/16 tsp");
  t.end();
});

// ## Loose: the simplest measure within 15%
void test("Loose rounding changes spoons and cups when that is simpler", (t) => {
  t.check(show("1|tsp", { scale: 10 / 3, isLoose: true }), "1 Tbsp (3.33 tsp)");
  t.check(show("2|tsp", { scale: 8 / 3, isLoose: true }), "2 Tbsp (5.33 tsp)");
  t.check(show("3|Tbsp", { scale: 8 / 3, isLoose: true }), "1/2 cup");
  t.check(show("1|g", { scale: 0.5, isLoose: true }), "0.5 g");
  t.check(show("1|pinch", { scale: 8 / 3 }), "3 pinch (2.67 pinch)");
  t.end();
});

// ## Ranges scale at both ends; what cannot be read says so
void test("A range scales at both ends, and an unreadable amount with a number is flagged", (t) => {
  t.check(show("2–3|cloves", { scale: 2 }), "4–6 cloves");
  t.check(show("1 or 2|cloves", { scale: 2 }), "1 or 2 cloves [not scaled]");
  t.check(show("a few|sprigs", { scale: 2 }), "a few sprigs");
  t.end();
});

// ## The yield's own words carry the scaled number
void test("The yield number is replaced wherever it stands once on its own", (t) => {
  t.check(scaleYield({ text: "4 servings", amount: "4", scale: 2 }), "8 servings");
  t.check(scaleYield({ text: "Makes 8 pounds", amount: "8", scale: 1.5 }), "Makes 12 pounds");
  t.check(scaleYield({ text: "Makes 4–6 servings", amount: "4", scale: 2 }), "Makes 8–12 servings");
  t.check(scaleYield({ text: "Makes .5 to 1 quart", amount: "1", scale: 2 }), "Makes 1 to 2 quart");
  t.check(scaleYield({ text: "4–6 servings", amount: "4–6", scale: 2 }), "8–12 servings");
  t.check(scaleYield({ text: "Makes 14 rolls", amount: "4", scale: 2 }), null);
  t.check(scaleYield({ text: "4 servings of 4 skewers", amount: "4", scale: 2 }), null);
  t.end();
});

// ## "I have N" sets the scale
void test("An amount in hand sets the scale, across weight units", (t) => {
  t.check(scaleFromAmount({ amount: "8", unit: "lb" }, { amount: "2", unit: "lb" }), 4);
  t.check(scaleFromAmount({ amount: "6", unit: "lb" }, { amount: "3", unit: "pounds" }), 2);
  t.check(scaleFromAmount({ amount: "1", unit: "kg" }, { amount: "500", unit: "g" }), 2);
  t.check(scaleFromAmount({ amount: "2", unit: "cups" }, { amount: "500", unit: "g" }), null);
  t.check(scaleFromAmount({ amount: "", unit: "lb" }, { amount: "2", unit: "lb" }), null);
  t.end();
});

// ## Amounts in plain words are found, times and temperatures are not
void test("Plain amounts are found; times, temperatures and pan sizes are not", (t) => {
  t.check(plainAmounts("Mash with 2 tablespoons of the milk, bake 20 minutes at 350 °F in a 9-inch pan"), ["2 tablespoons"]);
  t.check(["garlic, mashed (about 3 cloves)", "basil, chopped (or 1 tsp dried)", "kidney beans (15 oz each)", "apple (optional)"].map(restatesAmount), [true, true, false, false]);
  t.check(plainAmounts("Use a 6-quart pot and 1½ cups water"), ["1 1/2 cups"]);
  t.end();
});
