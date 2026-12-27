// # Markdoc `redacted` tag
//
// The `redacted` Markdoc tag wraps agent-authored spoiler content. The transform
// emits `RedactedInline` or `RedactedBlock` based on `node.inline`, mirroring
// the `quote` / `source` split — the React renderer then renders each shape
// appropriately (inline blur span vs. block container).
//
// Tested headlessly through Markdoc's own `renderers.html` — no React, no DOM.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import Markdoc, { type Node } from "@markdoc/markdoc";
import { markdocConfig } from "../../src/shared/markdoc-config/tags/core.js";
import { parseMarkdown } from "../../src/shared/markdoc-config/parse/core.js";

// eslint-disable-next-line import-x/no-named-as-default-member -- named import fails under Node ESM; default-member access is the runtime-correct form for this CJS module
const { parse, transform, renderers, validate } = Markdoc;

function render(src: string): string {
  return renderers.html(transform(parse(src), markdocConfig));
}

// ## Inline redacted within a paragraph
//
// A tag whose body has no newlines is inline — emits `RedactedInline`.
void test("A tag whose body has no newlines is inline — emits RedactedInline.", async (t) => {
  t.check(render("The answer is {% redacted %}42{% /redacted %}."), "<article><p>The answer is <RedactedInline>42</RedactedInline>.</p></article>");
});

// ## Block redacted
//
// A tag with block-level body emits `RedactedBlock`.
void test("A tag with block-level body emits RedactedBlock.", async (t) => {
  t.check(render("{% redacted %}\n\nA spoiler paragraph.\n\n{% /redacted %}"), "<article><RedactedBlock><p>A spoiler paragraph.</p></RedactedBlock></article>");
});

// ## A span over more than one block
//
// The box's own parser hides all of the span, wherever its markers stand, and
// leaves the body valid. Each case reads: what is hidden, what shows.
const BLOCK_CASES: Record<string, { source: string; hidden: string; shown: string; blocks: number }> = {
  "over paragraphs and a list": { source: "Q {% redacted %}one\n\n- two\n\nthree{% /redacted %} end\n", hidden: "one two three", shown: "Q end", blocks: 1 },
  "opens on its own line, closes beside text": { source: "{% redacted %}\n\none\n\ntwo{% /redacted %} end\n", hidden: "one two", shown: "end", blocks: 1 },
  "from a heading into its paragraph": { source: "## Quiz {% redacted %}one\ntwo{% /redacted %} end\n", hidden: "one two", shown: "Quiz end", blocks: 2 },
  "over table cells": { source: "| a | b |\n|---|---|\n| {% redacted %}one | two{% /redacted %} |\n", hidden: "one two", shown: "a b", blocks: 2 },
  "out of a list item": { source: "- Q {% redacted %}one\n- two\n\nthree{% /redacted %} end\n", hidden: "one two three", shown: "Q end", blocks: 3 },
  "with a span inside it": { source: "Q {% redacted %}one {% redacted %}two\n\nthree{% /redacted %} four{% /redacted %} end\n", hidden: "one two three four", shown: "Q end", blocks: 1 },
  "with a todo that goes on after it": { source: "{% redacted %}one\n\n{% todo %}two{% /redacted %} end{% /todo %}\n", hidden: "one two", shown: "end", blocks: 2 },
  "over a code block": { source: "Q {% redacted %}one\n\n```\ntwo\n```\n\nthree{% /redacted %} end\n", hidden: "one two three", shown: "Q end", blocks: 1 },
  "with bold beside its close": { source: "Q {% redacted %}one\n\n**two**{% /redacted %} **end**\n", hidden: "one two", shown: "Q end", blocks: 1 },
  "with a link over its close": { source: "Q {% redacted %}one\n\n[two{% /redacted %}](a.md) end\n", hidden: "one two", shown: "Q end", blocks: 2 },
  "from a heading over a quote with a name": { source: "# Quiz {% redacted %}\n\n{% quote from=\"Someone\" %}\none\n{% /quote %}\n\n{% /redacted %}\n\nend\n", hidden: "one", shown: "Quiz end", blocks: 1 },
  "CRLF line ends": { source: "Q {% redacted %}one\r\n\r\ntwo{% /redacted %} end\r\n", hidden: "one two", shown: "Q end", blocks: 1 },
};

function words(ast: Node) {
  const hidden: string[] = [];
  const shown: string[] = [];
  let blocks = 0;
  const walk = (node: Node, inside: boolean): void => {
    const here = node.type === "tag" && node.tag === "redacted";
    if (here && !inside) blocks++;
    const content: unknown = node.attributes["content"];
    if (typeof content === "string" && (node.type === "text" || node.type === "fence")) (inside ? hidden : shown).push(content);
    if (node.type !== "fence") for (const child of node.children) walk(child, inside || here);
  };
  walk(ast, false);
  const join = (parts: string[]) => parts.join(" ").split(/\s+/).filter(Boolean).join(" ");
  return { hidden: join(hidden), shown: join(shown), blocks };
}

const problems = (ast: Node) => validate(ast, markdocConfig).map((e) => e.error.message);

for (const [name, { source, ...expected }] of Object.entries(BLOCK_CASES)) {
  void test(`hides all of a span ${name}`, async (t) => {
    const ast = parseMarkdown(source);
    t.check(words(ast), expected);
    t.check(problems(ast), []);
  });
}

void test("an unclosed span hides the rest and stays an error", async (t) => {
  const ast = parseMarkdown("Q {% redacted %}one\n\ntwo\n");
  t.check(words(ast), { hidden: "one two", shown: "Q", blocks: 1 });
  t.check(problems(ast), ["Node 'redacted' is missing closing"]);
  const inList = parseMarkdown("- Q {% redacted %}one\n- two\n");
  t.check(words(inList), { hidden: "one two", shown: "Q", blocks: 3 });
  t.check(problems(inList), ["Node 'redacted' is missing closing"]);
});

void test("a span within one block, and an example in a code block, are left as written", async (t) => {
  const todo = parseMarkdown("{% todo %}Ask {% redacted %}what is\n2 + 2?{% /redacted %} tomorrow{% /todo %}\n");
  t.check(words(todo), { hidden: "what is 2 + 2?", shown: "Ask tomorrow", blocks: 1 });
  t.check(problems(todo), []);
  const example = parseMarkdown("```md {% process=false %}\n{% redacted %}\n```\n\nQ {% redacted %}one\n\ntwo{% /redacted %} end\n");
  t.check(words(example), { hidden: "one two", shown: "{% redacted %} Q end", blocks: 1 });
});

void test("blocks after a span keep their lines in the source", async (t) => {
  const ast = parseMarkdown("Q {% redacted %}one\n\ntwo{% /redacted %} end\n\n{% todo %}\nMilk\n{% /todo %}\n\n```\n{% todo %}x{% /todo %}\n```\n");
  t.check([...ast.walk()].filter((n) => n.tag === "todo").map((n) => n.lines[0]), [4, 9]);
});

void test("a tag that is whole in a span is hidden with its own labels, and keeps its own errors", async (t) => {
  const quote = parseMarkdown("# Quiz {% redacted %}\n\n{% quote from=\"Someone\" %}\none\n{% /quote %}\n\n{% /redacted %}\n");
  t.check(quote.children.map((n) => n.tag ?? n.type), ["heading", "redacted"]);
  const todo = parseMarkdown("Q {% redacted %}{% todo status=\"Done\" %}Milk{% /todo %}\n\nend{% /redacted %}\n");
  t.check(validate(todo, markdocConfig).map((e) => e.type), ["tag"]);
  t.check([...todo.walk()].filter((n) => n.tag === "redacted").map((n) => n.lines), [[0, 1, 2, 3]]);
});
