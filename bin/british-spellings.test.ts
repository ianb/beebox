// The British-spelling matcher (bin/lib/british-spellings.ts): which subwords
// it reports, the case the American form keeps, and the American words and kept
// literals it leaves.
import assert from "node:assert/strict";
import { test } from "node:test";
import { decodeGitPath, newAgainstEveryParent, parseAddedLines } from "./lib/added-lines.js";
import { BRITISH_TO_AMERICAN, findBritish, isExemptPath } from "./lib/british-spellings.js";

/** The line with each hit's American form put in its place, so a case reads as one string. */
const rewrite = (line: string): string =>
  findBritish(line).toReversed().reduce(
    (text, hit) => hit.replacement === null ? text : text.slice(0, hit.column) + hit.replacement + text.slice(hit.column + hit.found.length),
    line,
  );

test("subword boundaries: camelCase, snake, kebab, dotted, acronym-to-word", () => {
  assert.equal(rewrite("floorColour"), "floorColor");
  assert.equal(rewrite("CSS_COLOUR_FORMS"), "CSS_COLOR_FORMS");
  assert.equal(rewrite("css-colour.ts"), "css-color.ts");
  assert.equal(rewrite("isCssColour(x)"), "isCssColor(x)");
  assert.equal(rewrite("CSSColourForms"), "CSSColorForms");
  assert.equal(rewrite("P3_COLOURS"), "P3_COLORS");
  assert.equal(rewrite("a.colour.b"), "a.color.b");
});

test("case is kept: lower, Title, UPPER; mixed case is reported without a form", () => {
  assert.equal(rewrite("colour Colour COLOUR"), "color Color COLOR");
  assert.equal(rewrite("Centred, CENTRE, centring"), "Centered, CENTER, centering");
  assert.deepEqual(findBritish("cOLOUR"), [{ column: 0, found: "cOLOUR", replacement: null }]);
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

test("no American form is itself a British form", () => {
  const british = new Set(BRITISH_TO_AMERICAN.keys());
  assert.deepEqual([...BRITISH_TO_AMERICAN.values()].filter((a) => british.has(a)), []);
});

test("encoded runs stay", () => {
  const line = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPjPGreyAAAAAElFTkSuQmCC";
  assert.equal(rewrite(line), line);
});

test("offence and offences are listed", () => {
  assert.equal(rewrite("a disciplinary offence; two offences"), "a disciplinary offense; two offenses");
});

test("a URL ends at the syntax around it", () => {
  assert.equal(rewrite("[center](https://example.test/page),colour"), "[center](https://example.test/page),color");
  assert.equal(rewrite("<https://example.test/colour> colour"), "<https://example.test/colour> color");
  assert.equal(rewrite('"https://example.test/colour" colour'), '"https://example.test/colour" color');
});

test("Web Audio names are kept only as whole identifiers", () => {
  assert.equal(rewrite("ctx.createAnalyser()"), "ctx.createAnalyser()");
  assert.equal(rewrite("createAnalyserForSnapshot"), "createAnalyzerForSnapshot");
  assert.equal(rewrite("AnalyserNodeish"), "AnalyzerNodeish");
});

const patch = (lines: string[]): string => lines.join("\n");

test("added lines: a line starting with ++ inside a hunk is content, not a header", () => {
  const p = patch(["diff --git a/x.md b/x.md", "--- a/x.md", "+++ b/x.md", "@@ -0,0 +1,2 @@", "+++ colour", "+plain"]);
  assert.deepEqual(parseAddedLines(p), [{ path: "x.md", line: 1, text: "++ colour" }, { path: "x.md", line: 2, text: "plain" }]);
});

test("added lines: hunk counts separate files; deletions and no-newline markers are skipped", () => {
  const p = patch([
    "diff --git a/a.md b/a.md", "--- a/a.md", "+++ b/a.md", "@@ -3,2 +3 @@", "-old", "--- not a header", "+new", "\\ No newline at end of file",
    "diff --git a/b.md b/b.md", "--- a/b.md", "+++ b/b.md", "@@ -10,0 +11,1 @@", "+later",
  ]);
  assert.deepEqual(parseAddedLines(p), [{ path: "a.md", line: 3, text: "new" }, { path: "b.md", line: 11, text: "later" }]);
});

test("added lines: quoted paths decode; deleted files and symlinks add nothing", () => {
  assert.equal(decodeGitPath('"b/sp\\303\\251c \\"q\\".md"'), 'b/sp\u00E9c "q".md');
  const p = patch([
    'diff --git "a/sp\\303\\251c.md" "b/sp\\303\\251c.md"', '--- "a/sp\\303\\251c.md"', '+++ "b/sp\\303\\251c.md"', "@@ -0,0 +1 @@", "+colour",
    "diff --git a/gone.md b/gone.md", "deleted file mode 100644", "--- a/gone.md", "+++ /dev/null", "@@ -1 +0,0 @@", "-colour",
    "diff --git a/link b/link", "new mode 120000", "--- a/link", "+++ b/link", "@@ -1 +1 @@", "-target", "+colour-target",
  ]);
  assert.deepEqual(parseAddedLines(p), [{ path: "sp\u00E9c.md", line: 1, text: "colour" }]);
});

test("added lines: the tab git puts after a path with a space is not part of the path", () => {
  const p = patch(["diff --git a/a b.md b/a b.md", "--- a/a b.md\t", "+++ b/a b.md\t", "@@ -0,0 +1 @@", "+text"]);
  assert.deepEqual(parseAddedLines(p), [{ path: "a b.md", line: 1, text: "text" }]);
});

test("in a merge, only lines new against every parent count", () => {
  const head = [{ path: "a.md", line: 1, text: "inherited colour" }, { path: "a.md", line: 2, text: "resolution colour" }];
  const theirs = [{ path: "a.md", line: 2, text: "resolution colour" }];
  assert.deepEqual(newAgainstEveryParent(head, [theirs]), [{ path: "a.md", line: 2, text: "resolution colour" }]);
  assert.deepEqual(newAgainstEveryParent(head, []), head);
});

test("exempt paths: upstream's dated record is left as written; the rest of the copy is checked", () => {
  assert.equal(isExemptPath("dapple/history/2026-12-13-vocabulary/answers/H-haiku.jsonl"), true);
  assert.equal(isExemptPath("dapple/docs/regions.md"), false);
  assert.equal(isExemptPath("beebox/docs/history/x.md"), false);
});
