// # Does each per-tab export belong to its tab?
//
// `checkTabExports` guards the undocumented per-tab export endpoint against
// answering every tab with one tab's Markdown (plan:gdoc-tabs, Track 3). It
// compares words in order, so the exporter's own insertions — link URLs,
// footnote markers, escapes — never cause a false rejection.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { checkTabExports } from "../../../../../src/connectors/google-drive/handlers/docs/tab-export-check.js";

void test("Exports with links, footnote markers, escapes and tables pass", async (t) => {
  t.check(checkTabExports([
    { title: "Plan", text: "Read guide today\n2 cups flour + 1 egg\n", markdown: "Read [guide](https://example.test) today[^1]\n\n2 cups flour \\+ 1 egg\n\n[^1]: A note.\n" },
    { title: "Table", text: "Col A\nCol B\na1\nb1\n", markdown: "| Col A | Col B |\n| :---- | :---- |\n| a1 | **b1** |\n" },
    { title: "Empty", text: "\n", markdown: "" },
  ]), { ok: true });
});

void test("Every tab answered with the first tab's Markdown is rejected", async (t) => {
  t.check(checkTabExports([
    { title: "Menu", text: "Soup and bread\n", markdown: "Soup and bread\n" },
    { title: "Guests", text: "Priya and Juni\n", markdown: "Soup and bread\n" },
  ]), { ok: false, reason: "the export of tab \"Guests\" does not hold that tab's text" });
});

// Rule (b) catches what word order cannot: tabs whose words are the same but
// whose text differs, such as `C++` and `C--`.
void test("Tabs that differ only in punctuation must not export identically", async (t) => {
  t.check(checkTabExports([
    { title: "Plus", text: "C++\n", markdown: "C\\+\\+\n" },
    { title: "Minus", text: "C--\n", markdown: "C\\+\\+\n" },
  ]), { ok: false, reason: "tabs \"Plus\" and \"Minus\" differ but exported identically" });
});
