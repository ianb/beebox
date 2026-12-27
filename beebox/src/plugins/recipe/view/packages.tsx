/**
 * Amounts that are a common US package: 8 tablespoons of butter is a stick.
 * Short on purpose. An entry needs one usual size, from a maker or a baking
 * reference; gelatin (sources disagree on an envelope's volume), evaporated
 * milk and broth (several can sizes) have none.
 */
import { comparable, formatAmount, NOTICEABLE } from "../quantity.js";
import { FractionText } from "./text.js";

const OUNCE = 28.3495;
const CUP = 48;

interface Package {
  /** The words that name the ingredient. */
  name: string;
  /** Words that may stand around the name. Any other word may make it something else: "peanut butter". */
  describing: ReadonlySet<string>;
  /** What the whole text must say for the entry to hold. */
  needs?: RegExp;
  /** What rules it out anywhere in the text. */
  never: RegExp;
  one: string;
  many: string;
  grams: number;
  teaspoons: number;
  /** Sold or marked so that half is easy to take. */
  halves: boolean;
}

const words = (text: string): ReadonlySet<string> => new Set(text.split(" "));

const PACKAGES: readonly Package[] = [
  {
    // landolakes.com, "Measurements & Abbreviations": a stick is 1/2 cup, 8 tablespoons, 4 ounces.
    name: "butter",
    describing: words("of the unsalted salted sweet cream cold chilled soft softened melted warm room temperature or margarine"),
    never: /\b(?:whipped|spreadable|tub|vegan)\b/,
    one: "stick", many: "sticks", grams: 4 * OUNCE, teaspoons: CUP / 2, halves: true,
  },
  {
    // redstaryeast.com, "Yeast Conversion Table": "one (1/4oz) package dry yeast, or 2 1/4 teaspoons".
    name: "yeast",
    describing: words("of the active dry dried instant rapid rise quick fast acting bread machine"),
    needs: /\b(?:dry|dried|instant|rapid|quick)\b/,
    never: /\b(?:fresh|compressed|cake|nutritional)\b/,
    one: "packet", many: "packets", grams: OUNCE / 4, teaspoons: 2.25, halves: false,
  },
  {
    // kingarthurbaking.com, "Ingredient Weight Chart": 1 cup is 8 ounces, which is one block.
    name: "cream cheese",
    describing: words("of the full fat reduced low cold soft softened room temperature plain"),
    never: /\b(?:whipped|spread|spreadable|tub)\b/,
    one: "block", many: "blocks", grams: 8 * OUNCE, teaspoons: CUP, halves: true,
  },
  {
    // The can is 14 ounces by weight; verybestbaking.com (Carnation) gives 1 1/4 cups.
    name: "sweetened condensed milk",
    describing: words("of the full fat free low nonfat"),
    never: /\bevaporated\b/,
    one: "can", many: "cans", grams: 14 * OUNCE, teaspoons: 1.25 * CUP, halves: false,
  },
];

/** The text says how it is packaged already, or that it never was. */
const SETTLED = /\b(?:homemade|home-made|sticks?|packets?|packages?|envelopes?|blocks?|bricks?|cans?|tins?)\b/;

function isNamed(entry: Package, text: string): boolean {
  if (entry.never.test(text) || entry.needs?.test(text) === false) return false;
  // What follows a comma or parenthesis is how to prepare it.
  const [named = ""] = text.split(/[(,;]/);
  const around = ` ${named.replaceAll(/[\s-]+/g, " ").trim()} `.split(` ${entry.name} `);
  return around.length === 2 && around.join(" ").split(" ").every((word) => word === "" || entry.describing.has(word));
}

/** An ingredient's amount at `scale` as packages, "1 1/2 sticks"; null when it is no known package or an awkward part of one. */
export function packageEquivalent({ name, amount, unit, scale }: { name: string; amount: string; unit: string; scale: number }): string | null {
  const text = name.toLowerCase();
  const entry = SETTLED.test(text) ? undefined : PACKAGES.find((candidate) => isNamed(candidate, text));
  const measured = comparable(amount, unit);
  if (entry === undefined || measured === null) return null;
  const size = measured.kind === "volume" ? entry.teaspoons : measured.kind === "weight" ? entry.grams : null;
  if (size === null) return null;
  const exact = (measured.value * scale) / size;
  const step = entry.halves ? 1 / 2 : 1;
  const count = Math.round(exact / step) * step;
  if (count === 0 || Math.abs(count - exact) / exact > NOTICEABLE) return null;
  return `${formatAmount(count)} ${count > 1 ? entry.many : entry.one}`;
}

/** The amount as a package it is sold in, "(1 stick)", after the amount and before the name. */
export function PackageNote(props: { name: string; amount: string; unit: string; scale: number }) {
  const found = packageEquivalent(props);
  return found === null ? null : <><span className="bbx-recipe-aside bbx-recipe-package">(<FractionText text={found} />)</span>{" "}</>;
}
