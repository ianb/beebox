/**
 * Amounts: reading them, scaling them, and rounding them to what a kitchen
 * can measure. Results are plain text with fractions as `1 1/3`; the view
 * draws the fractions.
 */

/**
 * Display forms for units. Never the single-letter forms: "1 T" vs "1 t" is
 * a 3x misread hazard, so long forms compact only to `Tbsp`/`tsp`, `cup`
 * stays a word, and stored single letters expand to the safe form.
 */
const UNIT_DISPLAY: Readonly<Record<string, string>> = {
  teaspoon: "tsp", teaspoons: "tsp", tsp: "tsp",
  tablespoon: "Tbsp", tablespoons: "Tbsp", tbsp: "Tbsp",
  c: "cup",
  milliliter: "mL", milliliters: "mL", ml: "mL",
  ounce: "oz", ounces: "oz",
  l: "L", liter: "L", liters: "L",
  kilogram: "kg", kilograms: "kg",
};

function lookup<T>(table: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(table, key) ? table[key] : undefined;
}

/** A unit's lookup form: lowercase, no final period. */
function unitKey(unit: string): string {
  return unit.trim().toLowerCase().replace(/\.$/, "");
}

export function displayUnit(unit: string): string {
  // The bare letters are case-sensitive (they mean different units), so they
  // resolve before the lowercased lookup. Unknown units display as stored.
  if (unit === "T") return "Tbsp";
  if (unit === "t") return "tsp";
  return lookup(UNIT_DISPLAY, unitKey(unit)) ?? unit;
}

const GLYPHS: Readonly<Record<string, string>> = {
  "½": "1/2", "⅓": "1/3", "⅔": "2/3", "¼": "1/4", "¾": "3/4",
  "⅕": "1/5", "⅖": "2/5", "⅗": "3/5", "⅘": "4/5", "⅙": "1/6", "⅚": "5/6",
  "⅛": "1/8", "⅜": "3/8", "⅝": "5/8", "⅞": "7/8",
};
const GLYPH = /(\d?)([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/gu;

/** Fraction characters as digits: `1½` becomes `1 1/2`. */
export function spellFractions(text: string): string {
  return text.replace(GLYPH, "$1 $2")
    .replace(/(^|\D) ([½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞])/gu, "$1$2")
    .replace(/[½⅓⅔¼¾⅕⅖⅗⅘⅙⅚⅛⅜⅝⅞]/gu, (glyph) => lookup(GLYPHS, glyph) ?? glyph);
}

/** `1 1/4`, `1/2`, `1½`, `2`, `1.5` as a number; null for anything else. */
export function parseAmount(raw: string): number | null {
  const text = spellFractions(raw).trim();
  const mixed = /^(?:(\d+)\s+)?(\d+)\s*\/\s*(\d+)$/.exec(text);
  if (mixed !== null) {
    const divisor = Number(mixed[3]);
    return divisor === 0 ? null : Number(mixed[1] ?? 0) + Number(mixed[2]) / divisor;
  }
  return /^(?:\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : null;
}

const DENOMINATORS = [2, 3, 4, 5, 6, 8, 16];

/** A number as a cook writes it: whole plus a common fraction, else two decimals. */
export function formatAmount(n: number): string {
  const whole = Math.floor(n + 1e-9);
  const rest = n - whole;
  if (rest < 1e-6) return String(whole);
  for (const d of DENOMINATORS) {
    const top = Math.round(rest * d);
    if (top > 0 && top < d && Math.abs(top / d - rest) < 1e-6) return `${whole > 0 ? `${String(whole)} ` : ""}${String(top)}/${String(d)}`;
  }
  return n < 0.01 ? "under 0.01" : String(Math.round(n * 100) / 100);
}

/** The fractions a kitchen measures. */
const KITCHEN = [0, 1 / 8, 1 / 4, 1 / 3, 1 / 2, 2 / 3, 3 / 4, 1];

function nearestOf(x: number, fractions: readonly number[]): number {
  const whole = Math.floor(x + 1e-9);
  const rest = x - whole;
  return whole + fractions.reduce((best, f) => (Math.abs(rest - f) < Math.abs(rest - best) - 1e-12 ? f : best), 0);
}

/** Teaspoons go to the eighth: 3/8 is a quarter and an eighth. */
const TEASPOONS = [...KITCHEN, 3 / 8, 5 / 8, 7 / 8];

/** The nearest measure of `fractions`; never zero. */
function nearestMeasure(x: number, fractions: readonly number[]): number {
  if (x < 3 / 32) return 1 / 16;
  return Math.max(1 / 8, nearestOf(x, fractions));
}

const TSP_PER: Readonly<Record<string, number>> = { tsp: 1, Tbsp: 3, cup: 48, cups: 48 };
const GRAMS_PER: Readonly<Record<string, number>> = {
  lb: 453.592, lbs: 453.592, pound: 453.592, pounds: 453.592, oz: 28.3495, ounce: 28.3495, ounces: 28.3495,
  g: 1, gram: 1, grams: 1, kg: 1000, kilogram: 1000, kilograms: 1000,
};
const WHOLE_METRIC = new Set(["g", "gram", "grams", "ml", "milliliter", "milliliters"]);
const DECIMAL_METRIC = new Set(["kg", "kilogram", "kilograms", "l", "liter", "liters"]);
/** Units nobody measures exactly. */
const ROUGH_UNITS = new Set(["pinch", "pinches", "dash", "dashes", "handful", "handfuls", "sprig", "sprigs", "splash", "drizzle"]);

/** The weight units offered for "I have"; null when `unit` is not a weight. */
export function weightChoices(unit: string): string[] | null {
  if (lookup(GRAMS_PER, unitKey(unit)) === undefined) return null;
  return [...new Set([displayUnit(unit), "lb", "oz", "g", "kg"])];
}

/** The scale that turns `base` of a recipe's ingredient into what the cook has; null when it cannot be read. */
export function scaleFromAmount(have: { amount: string; unit: string }, base: { amount: string; unit: string }): number | null {
  const had = parseAmount(have.amount);
  const written = parseAmount(base.amount);
  if (had === null || written === null || had <= 0 || written <= 0) return null;
  if (displayUnit(have.unit) === displayUnit(base.unit)) return had / written;
  const from = lookup(GRAMS_PER, unitKey(have.unit));
  const to = lookup(GRAMS_PER, unitKey(base.unit));
  return from === undefined || to === undefined ? null : (had * from) / (written * to);
}

/** An amount as a quantity that adds up with others of its `kind`; null when it cannot be read. */
export function comparable(amount: string, unit: string): { kind: string; value: number } | null {
  const n = parseAmount(amount);
  if (n === null) return null;
  const shown = displayUnit(unit);
  const tsp = lookup(TSP_PER, shown);
  if (tsp !== undefined) return { kind: "volume", value: n * tsp };
  if (shown === "mL" || shown === "L") return { kind: "metric volume", value: shown === "L" ? n * 1000 : n };
  const grams = lookup(GRAMS_PER, unitKey(unit));
  return grams === undefined ? { kind: shown, value: n } : { kind: "weight", value: n * grams };
}

export interface Measure {
  text: string;
  /** The exact amount, when `text` is more than 2% off it. */
  exact: string | null;
  /** Scaling was asked for and the amount could not be read. */
  unscaled: boolean;
}

/** How far off a rounded amount may be without saying so. */
export const NOTICEABLE = 0.02;

function withUnit(amount: string, unit: string): string {
  return unit === "" ? amount : `${amount} ${unit}`;
}

function rounded({ text, value, x, unit }: { text: string; value: number; x: number; unit: string }): Measure {
  const off = Math.abs(value - x) / x > NOTICEABLE;
  const exact = x < 0.01 ? "under 0.01" : String(Math.round(x * 100) / 100);
  return { text, exact: off ? withUnit(exact, unit) : null, unscaled: false };
}

/** Teaspoons past a tablespoon as tablespoons plus teaspoons. */
function spoons(x: number): { text: string; value: number } {
  const whole = Math.floor(x / 3 + 1e-9);
  const left = x - 3 * whole;
  const rest = left < 1 / 16 ? 0 : nearestMeasure(left, TEASPOONS);
  if (rest === 0 || rest >= 3) {
    const tbsp = rest === 0 ? whole : whole + 1;
    return { text: `${String(tbsp)} Tbsp`, value: 3 * tbsp };
  }
  return { text: `${String(whole)} Tbsp + ${formatAmount(rest)} tsp`, value: 3 * whole + rest };
}

/** A cup measure plus tablespoons, for cups that miss a kitchen fraction; null when that is no better. */
function cupsAndSpoons(x: number, unit: string): { text: string; value: number } | null {
  const whole = Math.floor(x + 1e-9);
  const below = whole + Math.max(...KITCHEN.filter((f) => f < 1 && f <= x - whole + 1e-9));
  const tbsp = nearestOf((x - below) * 16, [0, 1 / 2, 1]);
  if (tbsp < 0.5) return null;
  const spoonText = `${formatAmount(tbsp)} Tbsp`;
  return { text: below > 0 ? `${withUnit(formatAmount(below), unit)} + ${spoonText}` : spoonText, value: below + tbsp / 16 };
}

/** The nearest thing a kitchen can measure. */
function careful(x: number, unit: string): Measure {
  const shown = displayUnit(unit);
  const key = unitKey(unit);
  if (WHOLE_METRIC.has(key) || DECIMAL_METRIC.has(key)) {
    const steps = DECIMAL_METRIC.has(key) || x < 1 ? 100 : x >= 10 ? 1 : 10;
    const value = Math.max(1, Math.round(x * steps)) / steps;
    return rounded({ text: withUnit(String(value), shown), value, x, unit: shown });
  }
  if (shown === "tsp" && x >= 3 - 1e-9) return rounded({ ...spoons(x), x, unit: shown });
  const value = nearestMeasure(x, shown === "tsp" ? TEASPOONS : KITCHEN);
  if (lookup(TSP_PER, shown) === 48 && Math.abs(value - x) / x > NOTICEABLE) {
    const split = cupsAndSpoons(x, shown);
    if (split !== null) return rounded({ ...split, x, unit: shown });
  }
  return rounded({ text: withUnit(formatAmount(value), shown), value, x, unit: shown });
}

const LOOSE = 0.15;
/** How awkward a fraction is to measure; the least awkward within 15% wins. */
const EFFORT: readonly (readonly [number, number])[] = [[0, 0], [1 / 2, 1], [1 / 4, 2], [1 / 3, 2], [2 / 3, 2], [3 / 4, 2], [1 / 8, 3]];
/** The spoon and cup sizes, with the amounts each is used for. */
const SPOONS = [
  { unit: "tsp", tsp: 1, from: 1 / 8, to: 2.99 },
  { unit: "Tbsp", tsp: 3, from: 1, to: 4 },
  { unit: "cup", tsp: 48, from: 1 / 4, to: Infinity },
];

interface Candidate { text: string; value: number; cost: number }

/** Measures near `x`, in units of `per` base units each. */
function candidates(x: number, size: { unit: string; per: number; from: number; to: number }): Candidate[] {
  const inUnit = x / size.per;
  return [Math.floor(inUnit), Math.floor(inUnit) + 1].flatMap((whole) =>
    EFFORT.flatMap(([fraction, effort]) => {
      const amount = whole + fraction;
      const off = Math.abs(amount * size.per - x) / x;
      if (amount < size.from || amount > size.to || off > LOOSE) return [];
      return [{ text: withUnit(formatAmount(amount), size.unit), value: amount * size.per, cost: effort + off / LOOSE }];
    }),
  );
}

/** The simplest measure within 15%, changing between spoons and cups when that is simpler. */
function loose(x: number, unit: string): Measure {
  const shown = displayUnit(unit);
  const key = unitKey(unit);
  if (WHOLE_METRIC.has(key)) {
    const value = x >= 20 ? Math.round(x / 5) * 5 : Math.round(x);
    if (Math.abs(value - x) / x > LOOSE) return careful(x, unit);
    return rounded({ text: withUnit(String(value), shown), value, x, unit: shown });
  }
  if (DECIMAL_METRIC.has(key)) return careful(x, unit);
  const tsp = lookup(TSP_PER, shown);
  const total = x * (tsp ?? 1);
  const found = tsp === undefined
    ? candidates(x, { unit: shown, per: 1, from: 1 / 8, to: Infinity })
    : SPOONS.flatMap((s) => candidates(total, { unit: s.unit, per: s.tsp, from: s.from, to: s.to }));
  const best = found.toSorted((a, b) => a.cost - b.cost)[0];
  if (best === undefined) return careful(x, unit);
  return rounded({ text: best.text, value: best.value / (tsp ?? 1), x, unit: shown });
}

const RANGE = /^(.+?)\s*[-–—]\s*(.+)$/u;

/** An amount at `scale`. At 1x it is as written. */
export function measure({ amount, unit, scale, isLoose }: { amount: string; unit: string; scale: number; isLoose: boolean }): Measure {
  const shown = displayUnit(unit);
  const written = spellFractions(amount);
  const [, low, high] = RANGE.exec(written) ?? [];
  if (low !== undefined && high !== undefined && parseAmount(low) !== null && parseAmount(high) !== null) {
    // Both ends keep the written unit, so `2-3 tsp` stays one phrase.
    const ends = [low, high].map((end) => measure({ amount: end, unit: "", scale, isLoose }));
    const exact = ends.some((end) => end.exact !== null) ? ends.map((end) => end.exact ?? end.text).join("–") : null;
    return { text: withUnit(ends.map((end) => end.text).join("–"), shown), exact: exact === null ? null : withUnit(exact, shown), unscaled: false };
  }
  const n = parseAmount(written);
  if (scale === 1 || n === null || n === 0) return { text: withUnit(written, shown), exact: null, unscaled: scale !== 1 && n === null && /\d/.test(written) };
  const round = isLoose || ROUGH_UNITS.has(unitKey(unit)) ? loose : careful;
  return round(n * scale, unit);
}

/** A number, or two joined as a range: `4`, `1 1/2`, `4–6`, `4 to 6`. */
const NUMBER_OR_RANGE = /((?:\d+\s+)?\d+\/\d+|\d*\.\d+|\d+)(?:(\s*[-–—]\s*|\s+to\s+)((?:\d+\s+)?\d+\/\d+|\d*\.\d+|\d+))?/gu;

/**
 * The yield's words at `scale`: the base number is replaced where it stands
 * once as a number of its own ("Makes 8 pounds") or as an end of a range
 * ("4–6 servings"), whose other end scales too. Null when it does not, so no
 * number is pasted over prose this did not read.
 */
export function scaleYield({ text, amount, scale }: { text: string; amount: string; scale: number }): string | null {
  const base = parseAmount(RANGE.exec(amount)?.[1] ?? amount);
  if (base === null) return null;
  const words = spellFractions(text);
  const numbers = [...words.matchAll(NUMBER_OR_RANGE)].filter(([, low, , high]) => [low, high].some((end) => end !== undefined && parseAmount(end) === base));
  const [only] = numbers;
  if (only === undefined || numbers.length > 1) return null;
  const [, low, between, high] = only;
  const scaled = [low, high].flatMap((end) => (end === undefined ? [] : [measure({ amount: end, unit: "", scale, isLoose: false }).text])).join(between);
  return words.slice(0, only.index) + scaled + words.slice(only.index + only[0].length);
}

const MEASURED_WORDS = /(?:\d+\s+)?\d+(?:[./]\d+)?\s*(?:tsp|tbsp|teaspoons?|tablespoons?|cups?|ounces?|oz|pounds?|lbs?|grams?|g|kg|ml|liters?|quarts?|pints?|gallons?|cloves?|pinch(?:es)?)\b/giu;

const RESTATED = /\((?:about|or|approximately|roughly)\b[^)]*\)/giu;

/** Whether an ingredient's text gives its amount another way, "(about 3 cloves)", which does not scale. A size, "(15 oz each)", is not one. */
export function restatesAmount(text: string): boolean {
  return (text.match(RESTATED) ?? []).some((aside) => plainAmounts(aside).length > 0);
}

/** Amounts written as plain words, which do not scale. */
export function plainAmounts(text: string): string[] {
  return [...new Set([...spellFractions(text).matchAll(MEASURED_WORDS)].map((found) => found[0]))];
}
