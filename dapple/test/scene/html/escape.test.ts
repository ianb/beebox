// `d.escapeMarkdown` (docs/html-layer.md): outside text put into popup
// Markdown reads back through the layer's reader as that text, in each inline
// place a sketch puts it, with no mark, link, HTML, block or warning made of it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { linksOf, plainLines, readMarkdown, type Block } from "../../../src/scene/html/markdown.js";
import { escapeMarkdown } from "../../../src/scene/html/escape.js";
import { SceneRecorder } from "../../../src/scene/recorder/view.js";

/** Names as OSM and people write them: each would be markup, a block, a link or a warning unescaped. */
const TRICKY: readonly string[] = [
  "*Café* _Bar_ **Pub** __x__",
  "snake_case_name and 2*3*4",
  "[Name](https://example.org) ![img](photo)",
  "`code` and ``two``",
  "- leading dash",
  "+ plus",
  "* star",
  "# Pub",
  "###### six",
  "1. First",
  "12) paren",
  "- [ ] task",
  "> quote",
  "---",
  "***",
  "===",
  "```fence",
  "~~~tilde",
  "~~gone~~ ~one~",
  "<b>bold</b> <script>x</script> <!-- c -->",
  "<https://example.org> www.example.org me@example.org https://example.org",
  "a | b | c",
  "back\\slash\\",
  "line  \nbreak\n\nnew paragraph",
  "    indented code",
  "\tTabbed",
  "&amp; &#65; &copy;",
  "#msg:park [park](#msg:park)",
  "[^1] [ref]: https://example.org",
  "{braces} (parens) $dollar$ ^caret ! ? @ ; ' \"",
  "Ünïcödé — “quotes” ‘ok’ ・ 中文",
  `${String.fromCodePoint(0x2003)}em-space and no-break${String.fromCodePoint(0xa0)}`,
];

/** What a person sees: HTML collapses whitespace; spaces at the ends (a no-break space too) are what the helper drops. */
const seen = (s: string): string => s.replace(/[\t\n\v\f\r ]+/gu, " ").trim();

/** The single block a context reads into, and its one line of text. */
function readOne(source: string): { block: Block | undefined; lines: string[]; problems: readonly string[]; links: number } {
  const md = readMarkdown(source, new Set(["photo"]));
  return { block: md.blocks.length === 1 ? md.blocks[0] : undefined, lines: plainLines(md.blocks).map(seen), problems: md.problems, links: linksOf(md.blocks).length };
}

test("each tricky text reads back as itself in a paragraph, a heading, a list item, a table cell, strong, and a link's words", () => {
  for (const text of TRICKY) {
    const e = escapeMarkdown(text);
    assert.ok(!/\n/u.test(e), `one line: ${e}`);
    const want = seen(text);
    const cases: { source: string; t: Block["t"]; line: string; links: number }[] = [
      { source: e, t: "p", line: want, links: 0 },
      { source: `Name: ${e}`, t: "p", line: `Name: ${want}`, links: 0 },
      { source: `### ${e}`, t: "h", line: `### ${want}`, links: 0 },
      { source: `- ${e}`, t: "list", line: `- ${want}`, links: 0 },
      { source: `| Name |\n| --- |\n| ${e} |`, t: "table", line: `| ${want} |`, links: 0 },
      { source: `**${e}**`, t: "p", line: want, links: 0 },
      { source: `[${e}](#msg:open)`, t: "p", line: want, links: 1 },
    ];
    for (const c of cases) {
      const got = readOne(c.source);
      assert.equal(got.block?.t, c.t, `${JSON.stringify(c.source)} reads as one ${c.t}`);
      assert.equal(got.lines.at(-1), c.line, JSON.stringify(c.source));
      assert.equal(got.links, c.links, `${JSON.stringify(c.source)}: no link made from the text`);
      assert.deepEqual(got.problems, [], `${JSON.stringify(c.source)}: nothing to warn`);
    }
  }
});

test("strong around escaped text is still strong, and the link's words are the text", () => {
  const md = readMarkdown(`**${escapeMarkdown("*x*")}** [${escapeMarkdown("[a](b)")}](#msg:go)`, new Set());
  const p = md.blocks[0];
  assert.ok(p?.t === "p");
  assert.deepEqual(p.children.map((c) => c.t), ["strong", "text", "link"]);
  assert.deepEqual(linksOf(md.blocks), [{ kind: "msg", msg: "go", text: "[a](b)" }]);
});

test("plain words pass unchanged; only ASCII punctuation is escaped, whitespace runs are one space, none at the ends", () => {
  assert.equal(escapeMarkdown("Corner Shop"), "Corner Shop");
  assert.equal(escapeMarkdown("Café “Ü”"), "Café “Ü”");
  assert.equal(escapeMarkdown("a*b\n\n  c"), "a\\*b c");
  const nbsp = String.fromCodePoint(0xa0);
  assert.equal(escapeMarkdown(`non${nbsp}breaking`), `non${nbsp}breaking`, "a no-break space is a character, not Markdown whitespace");
  assert.equal(escapeMarkdown(` ${nbsp}edge${nbsp}x${nbsp} \n`), `edge${nbsp}x`, "spaces of every kind go at the ends; a no-break space inside stays");
});

test("d.escapeMarkdown is the helper, on DrawTools beside d.popup", () => {
  const rec = new SceneRecorder({ width: 200, height: 100 }).record((d) => d.popup("card", { x: 10, y: 10 }, `### ${d.escapeMarkdown("# *Pub*")}`));
  const spec = rec.html[0]?.spec;
  assert.ok(spec?.kind === "popup");
  assert.equal(spec.markdown, "### \\# \\*Pub\\*");
});
