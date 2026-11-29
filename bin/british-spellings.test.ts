// The British-spelling matcher (bin/lib/british-spellings.ts): which subwords
// it rewrites, the case it keeps, the American words and kept literals it
// leaves, and that a second pass changes nothing.
import assert from "node:assert/strict";
import { test } from "node:test";
import { americanize, BRITISH_TO_AMERICAN, findBritish } from "./lib/british-spellings.js";

const rewrite = (line: string): string => americanize(line).text;

test("subword boundaries: camelCase, snake, kebab, dotted, acronym-to-word", () => {
  assert.equal(rewrite("floorColour"), "floorColor");
  assert.equal(rewrite("CSS_COLOUR_FORMS"), "CSS_COLOR_FORMS");
  assert.equal(rewrite("css-colour.ts"), "css-color.ts");
  assert.equal(rewrite("isCssColour(x)"), "isCssColor(x)");
  assert.equal(rewrite("CSSColourForms"), "CSSColorForms");
  assert.equal(rewrite("P3_COLOURS"), "P3_COLORS");
  assert.equal(rewrite("a.colour.b"), "a.color.b");
});

test("case is kept: lower, Title, UPPER; mixed case is reported, not rewritten", () => {
  assert.equal(rewrite("colour Colour COLOUR"), "color Color COLOR");
  assert.equal(rewrite("Centred, CENTRE, centring"), "Centered, CENTER, centering");
  const mixed = americanize("cOLOUR");
  assert.equal(mixed.text, "cOLOUR");
  assert.deepEqual(mixed.mixedCase.map((h) => h.found), ["cOLOUR"]);
});

test("observed compounds are listed forms", () => {
  assert.equal(rewrite("watercolour recolours parameterised greyscale centreline"), "watercolor recolors parameterized grayscale centerline");
});

test("American words and accepted spellings stay", () => {
  const line = "compromise otherwise analyses analysis programmer cancelled labelled catalogue analogue dialogue acknowledgement judgement expertise";
  assert.equal(rewrite(line), line);
  assert.deepEqual(findBritish(line), []);
});

test("kept literals and URLs stay", () => {
  const line = "const a: AnalyserNode = ctx.createAnalyser(); see https://example.com/colour MITRE; this.analyser = a;";
  assert.equal(rewrite(line), "const a: AnalyserNode = ctx.createAnalyser(); see https://example.com/colour MITRE; this.analyzer = a;");
});

test("a second pass changes nothing", () => {
  const once = rewrite("The colourful centre of the neighbourhood, normalised and greyed.");
  assert.equal(once, "The colorful center of the neighborhood, normalized and grayed.");
  assert.equal(americanize(once).changed, 0);
});

test("no American form is itself a British form", () => {
  const british = new Set(BRITISH_TO_AMERICAN.keys());
  assert.deepEqual([...BRITISH_TO_AMERICAN.values()].filter((a) => british.has(a)), []);
});

test("encoded runs stay", () => {
  const line = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPjPGreyAAAAAElFTkSuQmCC";
  assert.equal(rewrite(line), line);
});
