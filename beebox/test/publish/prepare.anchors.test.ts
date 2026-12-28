// A published page carries the ids a card body annotates: the same Markdoc
// config as in-app, so a citation `card#id` works on the published copy
// (plan:knowledge-base-tools, Track C).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { renderMarkdownPage } from "../../src/publish/prepare/core/markdown-page.js";

void test("Annotated headings and paragraphs publish with their ids", (t) => {
  const html = renderMarkdownPage("## Findings {% #f %}\n\nA claim. {% #c1 %}\n\nNo id.\n", { fallbackTitle: "T" });
  t.check([...html.matchAll(/<(h2|p) id="([^"]+)"/g)].map((m) => [m[1], m[2]]), [["h2", "f"], ["p", "c1"]]);
  t.end();
});

// Redacted words stay out of the heading id and the page title, as they stay
// out of the body (docs/box/publishing.md: "`redacted` content is left out").
void test("Redacted heading words reach neither the id nor the title", (t) => {
  const html = renderMarkdownPage("# Answer {% redacted %}secret{% /redacted %}\n", { fallbackTitle: "T" });
  t.check([html.match(/<title>[^<]*<\/title>/)?.[0], html.match(/<h1 id="[^"]*"/)?.[0], html.includes("secret")], [
    "<title>Answer</title>",
    "<h1 id=\"answer\"",
    false,
  ]);
  t.end();
});

// A hidden footnote's text is left out too; the visible ones keep their numbers.
void test("A footnote of hidden text is left out of the page", (t) => {
  const main = (source: string) => /<main>([\S\s]*)<\/main>/.exec(renderMarkdownPage(source, { fallbackTitle: "T" }))?.[1];
  const both = main("Q {% redacted %}A[^1]{% /redacted %} b[^2]\n\n[^1]: secret\n[^2]: shown\n") ?? "";
  t.check([both.includes("secret"), both.match(/<li id="fn-[^"]*">/g)], [false, ['<li id="fn-1">', '<li id="fn-2">']]);
  t.check(main("Q {% redacted %}A[^1]{% /redacted %}\n\n[^1]: secret\n"), "<article><p>Q </p></article>");
  t.check(main("Para {% .footnotes %}\n"), '<article><p class="footnotes">Para </p></article>');
  // A visible reference to a hidden footnote still has its place in the list.
  t.check((main("Q[^1] {% redacted %}A\n\n[^1]: secret\n\nB{% /redacted %}\n") ?? "").match(/<li id="fn-1"><\/li>/)?.[0], '<li id="fn-1"></li>');
  t.end();
});
