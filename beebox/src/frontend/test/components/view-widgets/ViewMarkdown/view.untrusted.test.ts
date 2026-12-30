// A view's `<Markdown>` without `trusted` shows text that came from outside the
// box: it can be read, and its web links followed. It cannot name a card, run a
// box tag, or load a picture (plan:app-cards, Track 5).
// First, and bare: React DOM must load after the happy-dom window exists.
import { mount } from "../../../helpers/dom-harness.js";
import { createElement as h } from "react";
import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { ViewMarkdown } from "../../../../src/components/view-widgets/ViewMarkdown/view.js";
import { ViewHostProvider, type ViewHost } from "../../../../src/lib/view-host.js";
import { LightboxProvider } from "../../../../src/components/LightboxProvider.js";
import { BoxSlugProvider } from "../../../../src/lib/box-slug.js";

const HOST: ViewHost = {
  openCard: () => {},
  useResolvedRef: (cardRef) => ({ path: cardRef, title: cardRef, type: "", exists: true }),
  renderInline: (ref) => h("span", { "data-inline": ref }),
  basePath: "",
  boxSlug: "test",
};

/** What the text leaves on the page: its words, its links, and any element that acts or loads. */
async function shown(t: Test, text: string): Promise<{ text: string; links: string[]; active: string[] }> {
  const view = await mount(h(BoxSlugProvider, {
    boxSlug: "test",
    children: h(LightboxProvider, { children: h(ViewHostProvider, { value: HOST, children: h(ViewMarkdown, { children: text }) }) }),
  }));
  t.teardown(() => view.unmount());
  const all = (selector: string): Element[] => Array.from(view.container.querySelectorAll(selector));
  return {
    text: (view.container.textContent ?? "").replaceAll(/\s+/g, " ").trim(),
    links: all("a").map((a) => `${a.textContent ?? ""} -> ${a.getAttribute("href") ?? ""}`),
    active: all("img, iframe, video, input, details, [role=img], [data-inline], button").map((el) => el.tagName === "BUTTON" ? `button ${el.textContent ?? ""}` : el.tagName),
  };
}

void test("a web link and a mail link work; any other destination leaves its words", async (t) => {
  t.check(await shown(t, "[site](https://example.com/a) [mail](mailto:diana@example.com) [card](/_content/notes/Plan.doc.card) [near](Plan.doc.card) [code](javascript:alert(1)) [app](control:composer)"), {
    text: "site mail card near [code](javascript:alert(1)) app",
    links: ["site -> https://example.com/a", "mail -> mailto:diana@example.com"],
    active: [],
  });
});

void test("a full address on the box's own site leaves its words, as a link and as a picture", async (t) => {
  const card = `${window.location.origin}/test/views/_content/notes/Plan.doc.card`;
  t.check(await shown(t, `[plan](${card}) ![shot](${card})`), { text: "plan shot", links: [], active: [] });
  // One slash: a browser on an https page would read this as a path on the box's site.
  t.check(await shown(t, "[plan](https:/test/views/_content/notes/Plan.doc.card)"), { text: "plan", links: ["plan -> https://test/views/_content/notes/Plan.doc.card"], active: [] });
});

void test("a picture on the web is a link; a picture in the box or a card embed is its description", async (t) => {
  t.check(await shown(t, "![a chart](https://example.com/open.png) ![atom](/_content/figures/Atom.figure.card) ![](photo.png) [![logo](https://example.com/logo.png)](https://example.com/)"), {
    text: "a chart atom Picture logo",
    links: ["a chart -> https://example.com/open.png", "logo -> https://example.com/"],
    active: [],
  });
});

void test("a link or picture given by reference follows the same rule", async (t) => {
  t.check(await shown(t, "[card][c] ![pic][p]\n\n[c]: /_content/notes/Plan.doc.card\n[p]: https://example.com/open.png"), {
    text: "card pic",
    links: ["pic -> https://example.com/open.png"],
    active: [],
  });
});

void test("box tags and HTML show as the text they are", async (t) => {
  t.check(await shown(t, "{% todo %}pay this{% /todo %} <b>now</b> <img src=\"https://example.com/open.png\">"), {
    text: "{% todo %}pay this{% /todo %} <b>now</b> <img src=\"https://example.com/open.png\">",
    links: ["https://example.com/open.png -> https://example.com/open.png"],
    active: [],
  });
});

// ## Places where escaping alone is easy to get past
//
// The escaping reads the text line by line, so a fence inside a quote and a code
// span that seems to run across paragraphs look like code to it. The renderer
// knows no box tag for this text, so what gets past is still inert. The one button is
// the code block's own Copy.
void test("a tag or picture hidden in a quoted fence, a false code span, or a footnote does nothing", async (t) => {
  const quoted = await shown(t, "> ```\n> {% button label=\"Pay\" %}Pay{% /button %}\n> ```");
  const span = await shown(t, "one ` tick\n\n<img src=\"https://example.com/open.png\"> {% todo %}pay{% /todo %} <details>more</details>\n\ntwo ` ticks");
  const footnote = await shown(t, "words[^1]\n\n[^1]: {% todo %}pay{% /todo %} [card](/_content/notes/Plan.doc.card)");
  t.check({ quoted: quoted.active, span: span.active, footnote: footnote.active }, { quoted: ["button Copy"], span: [], footnote: [] });
  t.check({ quoted: quoted.links, footnote: footnote.links }, { quoted: [], footnote: ["1 -> #fn-1", "↩ -> #fnref-1"] });
});
