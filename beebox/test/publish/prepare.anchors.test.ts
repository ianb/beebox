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
