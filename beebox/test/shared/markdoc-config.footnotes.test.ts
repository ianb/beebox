// # Markdown footnotes
//
// Bodies support GFM footnotes: a `[^label]` reference and a `[^label]: text`
// definition anywhere in the body. Footnotes are numbered in order of first
// reference and listed at the end, each with a link back to its references.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import * as markdoc from "@markdoc/markdoc";
import { markdocConfig } from "../../src/shared/markdoc-config/tags/core.js";
import { parseMarkdown } from "../../src/shared/markdoc-config/parse/core.js";

// `renderers` is not an ES named export of the CommonJS package, so it is read
// from the default export.
const { renderers, transform, validate } = markdoc.default;

function render(src: string): string {
  return renderers.html(transform(parseMarkdown(src), markdocConfig));
}

void test("line 19", async (t) => {
  t.check(render("Claim[^src].\n\n[^src]: The source."), "<article><p>Claim<sup class=\"footnote-ref\"><a href=\"#fn-1\" id=\"fnref-1\">1</a></sup>.</p><section class=\"footnotes\" aria-label=\"Footnotes\"><hr><ol><li id=\"fn-1\"><p>The source.<a href=\"#fnref-1\" class=\"footnote-backref\" aria-label=\"Back to reference 1\">↩</a></p></li></ol></section></article>");
});

// A footnote referenced twice gets one back-link per reference, and a definition
// can span paragraphs when its continuation is indented:
void test("A footnote referenced twice gets one back-link per reference, and a definitio...", async (t) => {
  t.check(render("a[^1] b[^1] c[^2]\n\n[^1]: one\n[^2]: two\n\n    more"), "<article><p>a<sup class=\"footnote-ref\"><a href=\"#fn-1\" id=\"fnref-1\">1</a></sup> b<sup class=\"footnote-ref\"><a href=\"#fn-1\" id=\"fnref-1-1\">1</a></sup> c<sup class=\"footnote-ref\"><a href=\"#fn-2\" id=\"fnref-2\">2</a></sup></p><section class=\"footnotes\" aria-label=\"Footnotes\"><hr><ol><li id=\"fn-1\"><p>one<a href=\"#fnref-1\" class=\"footnote-backref\" aria-label=\"Back to reference 1\">↩</a><a href=\"#fnref-1-1\" class=\"footnote-backref\" aria-label=\"Back to reference 1\">↩</a></p></li><li id=\"fn-2\"><p>two</p><p>more<a href=\"#fnref-2\" class=\"footnote-backref\" aria-label=\"Back to reference 2\">↩</a></p></li></ol></section></article>");
});

// The rendered structure validates against the box config:
void test("The rendered structure validates against the box config:", async (t) => {
  t.check(validate(parseMarkdown("a[^1]\n\n[^1]: one"), markdocConfig), []);
});

// ## Footnotes and hidden text
//
// The plugin moves every definition to the end, out of the `redacted` span it
// belongs to. Each case names the footnotes whose text is hidden.
const HIDDEN_CASES: Record<string, { source: string; hidden: string; shown: string }> = {
  "defined in the span": { source: "Q {% redacted %}Answer[^1]\n\n[^1]: Secret\n\nEnd{% /redacted %}\n", hidden: "Secret", shown: "" },
  "defined below, referenced only in the span": { source: "Q {% redacted %}A[^1]{% /redacted %} b[^2]\n\n[^1]: Secret\n[^2]: Shown\n", hidden: "Secret", shown: "Shown" },
  "referenced outside the span too": { source: "Q[^1] {% redacted %}A[^1]{% /redacted %}\n\n[^1]: Shown\n", hidden: "", shown: "Shown" },
  "defined in the span, referenced outside it": { source: "Q[^1] {% redacted %}A\n\n[^1]: Secret\n\nEnd{% /redacted %}\n", hidden: "Secret", shown: "" },
  "referenced only from a hidden footnote": { source: "Q {% redacted %}A[^1]{% /redacted %}\n\n[^1]: Secret[^2]\n[^2]: Nested\n", hidden: "Secret Nested", shown: "" },
  "in a circle with another hidden one": { source: "Q {% redacted %}A[^1]{% /redacted %}\n\n[^1]: Secret[^2]\n[^2]: More[^1]\n", hidden: "Secret More", shown: "" },
  "in a span that ends in a table": { source: "Q[^1]\n\n{% redacted %}A\n\n[^1]: Secret\n\n| b{% /redacted %} | c |\n|---|---|\n| d | e |\n", hidden: "Secret", shown: "" },
  "written in place": { source: "Q {% redacted %}A^[Secret]{% /redacted %} z^[Shown]\n", hidden: "Secret", shown: "Shown" },
  "with markers on their own lines": { source: "{% redacted %}\n\nA[^1]\n\n[^1]: Secret\n\n{% /redacted %}\n", hidden: "Secret", shown: "" },
};

for (const [name, { source, hidden, shown }] of Object.entries(HIDDEN_CASES)) {
  void test(`a footnote ${name}`, async (t) => {
    const ast = parseMarkdown(source);
    const found: { hidden: string[]; shown: string[] } = { hidden: [], shown: [] };
    const walk = (node: markdoc.Node, inside: boolean): void => {
      const content: unknown = node.attributes["content"];
      if (node.type === "text" && typeof content === "string") found[inside ? "hidden" : "shown"].push(content);
      for (const child of node.children) walk(child, inside || child.tag === "redacted");
    };
    for (const node of ast.walk()) if (node.tag === "footnote") walk(node, false);
    t.check({ hidden: found.hidden.join(" "), shown: found.shown.join(" ") }, { hidden, shown });
    t.check(validate(ast, markdocConfig), []);
  });
}
