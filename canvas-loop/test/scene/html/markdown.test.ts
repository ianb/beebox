// A popup's Markdown, read with the pinned lexer into safe blocks
// (plan:canvas-loop-html-layer, track C): raw HTML and other link schemes stay
// text, `#msg:` links name the sketch's message, undeclared images become their
// alt text, and each such change is a problem a headless run warns.
import assert from "node:assert/strict";
import { test } from "node:test";
import { code, linksOf, plainLines, readMarkdown } from "../../../src/scene/html/markdown.js";

test("links: http(s) and #msg: are links, any other scheme is its words", () => {
  const md = readMarkdown("[site](https://example.org) [park](#msg:park) [x](javascript:alert(1)) [m](mailto:a@b.c)", new Set());
  assert.deepEqual(linksOf(md.blocks), [{ kind: "web", href: "https://example.org/", text: "site" }, { kind: "msg", msg: "park", text: "park" }]);
  assert.deepEqual(plainLines(md.blocks), ["site park x m"]);
  assert.equal(md.problems.filter((p) => p.includes("is not http(s)")).length, 2);
});

test("raw HTML is text, and says so", () => {
  const md = readMarkdown("<script>alert(1)</script>\n\nhi <b>there</b>", new Set());
  assert.ok(plainLines(md.blocks).some((l) => l.includes("<script>")), "the tag shows as written");
  assert.ok(md.problems.some((p) => p.startsWith("raw HTML is shown as text")));
});

test("a #msg: written with a space: plain text in the bare form, a link with the space in angle brackets; both warn", () => {
  const bare = readMarkdown("[park](#msg: park)", new Set());
  assert.deepEqual(linksOf(bare.blocks), []);
  assert.ok(bare.problems.some((p) => p.includes("in text that is not a link")));
  const angled = readMarkdown("[park](<#msg: park>)", new Set());
  assert.deepEqual(linksOf(angled.blocks), [{ kind: "msg", msg: " park", text: "park" }]);
  assert.ok(angled.problems.some((p) => p.includes("spaces around its name")));
});

test("images: a declared name shows, anything else is its alt text", () => {
  const md = readMarkdown("![a photo](photo) ![remote](https://x.test/y.png)", new Set(["photo"]));
  assert.deepEqual(plainLines(md.blocks), ["[image photo] remote"]);
  assert.ok(md.problems.some((p) => p.includes("image ` https://x.test/y.png `")));
});

test("tables, task lists, ordered lists, quotes and headings read as lines", () => {
  const md = readMarkdown("## Hours\n\n| Day | Open |\n|:-|-:|\n| Mon | *no* |\n\n- [x] ramp\n- [ ] lift\n\n3. three\n4. four\n\n> note", new Set());
  assert.deepEqual(plainLines(md.blocks), ["## Hours", "| Day | Open |", "| Mon | no |", "- [x] ramp", "- [ ] lift", "3. three", "4. four", "> note"]);
  const table = md.blocks[1];
  assert.ok(table?.t === "table");
  assert.deepEqual(table.align, ["left", "right"]);
  assert.deepEqual(md.problems, []);
});

test("a scheme that only case-folds to https is not a link", () => {
  const md = readMarkdown("[map](httpſ://example.org/map) [ok](HTTPS://example.org)", new Set());
  assert.deepEqual(linksOf(md.blocks), [{ kind: "web", href: "https://example.org/", text: "ok" }]);
});

test("a warning quotes popup source as a code span, never as markup", () => {
  const md = readMarkdown("a <em>b</em> c", new Set());
  assert.ok(md.problems.includes("raw HTML is shown as text: ` <em> `"), md.problems.join("; "));
});

test("quoting source with very many backtick runs does not overflow the stack", () => {
  assert.ok(code("`a".repeat(150_000)).startsWith("`` "));
});
