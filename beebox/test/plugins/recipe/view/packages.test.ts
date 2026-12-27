// # Recipe amounts as packages
//
// `packageEquivalent` says when an amount is a common US package
// (`src/plugins/recipe/view/packages.tsx`). A wrong answer looks right on the
// screen, so most of these are the near misses.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { packageEquivalent } from "../../../../src/plugins/recipe/view/packages.js";

/** What is said of an amount, `["8", "Tbsp"]`, of a named ingredient. */
const says = ([amount, unit]: readonly [string, string], of: { name: string; scale?: number }) =>
  packageEquivalent({ name: of.name, amount, unit, scale: of.scale ?? 1 });

// ## A stick is 8 tablespoons, 1/2 cup, 4 ounces or 113 grams
void test("Butter is in sticks and half sticks, at the scale shown", (t) => {
  const butter = { name: "unsalted butter, melted" };
  t.check([says(["8", "tablespoons"], butter), says(["1/2", "cup"], butter), says(["4", "oz"], butter), says(["113", "g"], butter), says(["24", "tsp"], butter)],
    ["1 stick", "1 stick", "1 stick", "1 stick", "1 stick"]);
  t.check([says(["8", "oz"], butter), says(["1", "lb"], butter), says(["3/4", "cup"], butter), says(["4", "T"], butter)],
    ["2 sticks", "4 sticks", "1 1/2 sticks", "1/2 stick"]);
  t.check([0.5, 1.5, 2, 3].map((scale) => says(["8", "Tbsp"], { ...butter, scale })), ["1/2 stick", "1 1/2 sticks", "2 sticks", "3 sticks"]);
  // Awkward parts, a range, a count and no amount.
  t.check([says(["2", "Tbsp"], butter), says(["10", "Tbsp"], butter), says(["250", "g"], butter), says(["6-8", "Tbsp"], butter), says(["1", ""], butter), says(["", ""], butter)],
    [null, null, null, null, null, null]);
  t.end();
});

// ## The other packages
void test("Yeast, cream cheese and condensed milk have one usual size", (t) => {
  t.check([says(["2 1/4", "tsp"], { name: "active dry yeast" }), says(["7", "g"], { name: "instant yeast" }), says(["2 1/4", "tsp"], { name: "dry yeast", scale: 2 })],
    ["1 packet", "1 packet", "2 packets"]);
  // Half a packet is no easier than a spoon.
  t.check(says(["2 1/4", "tsp"], { name: "active dry yeast", scale: 0.5 }), null);
  t.check([says(["8", "oz"], { name: "cream cheese, softened" }), says(["1/2", "cup"], { name: "full-fat cream cheese" })], ["1 block", "1/2 block"]);
  t.check([says(["14", "oz"], { name: "sweetened condensed milk" }), says(["1 1/4", "cups"], { name: "sweetened condensed milk" })], ["1 can", "1 can"]);
  t.end();
});

// ## An ingredient that only sounds like one gets nothing
void test("Other ingredients, other forms, and text that names the package get nothing", (t) => {
  const names = [
    "peanut butter", "butter beans", "buttermilk", "butter lettuce", "vegan butter", "butter, whipped",
    "oil or butter", "butter (1 stick)", "butter, about 1 stick", "stick butter", "margarine",
  ];
  t.check(names.filter((name) => says(["1/2", "cup"], { name }) !== null), []);
  t.check(["fresh yeast", "yeast", "yeast, fresh", "nutritional yeast"].filter((name) => says(["7", "g"], { name }) !== null), []);
  t.check(["cream cheese, whipped", "cream cheese frosting", "cream cheese (homemade)", "cream"].filter((name) => says(["8", "oz"], { name }) !== null), []);
  t.check(["condensed milk", "condensed tomato soup"].filter((name) => says(["14", "oz"], { name }) !== null), []);
  t.check(says(["1/2", "cup"], { name: "butter or margarine, at room temperature" }), "1 stick");
  t.end();
});
