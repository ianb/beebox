// # Markdoc `button` tag
//
// `{% button %}` puts an action in a card body (plan:card-action-buttons). The
// transform emits one `CardButton` with the plain label, the text a press
// sends, and the button's document-order index; the React component and the
// published-page lowering both render from those attributes, never from the
// label's Markdown children.
//
// Tested headlessly through Markdoc's own `renderers.html` — no React, no DOM.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import Markdoc from "@markdoc/markdoc";
import type { RenderableTreeNode } from "@markdoc/markdoc";
import { markdocConfig } from "../../src/shared/markdoc-config/tags/core.js";
import { createMarkdownParser } from "../../src/shared/markdoc-config/parse/core.js";

// eslint-disable-next-line import-x/no-named-as-default-member -- named import fails under Node ESM; default-member access is the runtime-correct form for this CJS module
const { parse, transform, renderers, validate, Tag } = Markdoc;

function render(src: string): string {
  return renderers.html(transform(parse(src), markdocConfig));
}

function problems(src: string): string[] {
  return validate(parse(src), markdocConfig).map(({ error }) => `${error.id}: ${error.message}`);
}

// ## The label is what a press sends
//
// Markup in the label keeps only its words, and inline code keeps its
// content, so the plain label shown matches the text sent.
void test("The label is flattened to plain words and is what a press sends.", async (t) => {
  t.check(
    render("Pick one: {% button %}**B** `0.5 mol`{% /button %}"),
    '<article><p>Pick one: <CardButton label="B 0.5 mol" text="B 0.5 mol" index="0" block="false"></CardButton></p></article>',
  );
});

// Math keeps its TeX, so two math answers stay two answers (the app parses
// with math on); `redacted` words stay out of the label, which published
// pages show as plain text.
void test("Math keeps its TeX in the label; redacted words are left out.", async (t) => {
  const math = createMarkdownParser({ linkify: false, math: true });
  t.check(
    renderers.html(transform(math.parse("{% button %}Rate $x^2${% /button %} {% button %}Rate $2x${% /button %}"), markdocConfig)),
    '<article><p><CardButton label="Rate $x^2$" text="Rate $x^2$" index="0" block="false"></CardButton> <CardButton label="Rate $2x$" text="Rate $2x$" index="1" block="false"></CardButton></p></article>',
  );
  t.check(
    render("{% button %}Answer {% redacted %}forty-two{% /redacted %}{% /button %}"),
    '<article><p><CardButton label="Answer" text="Answer" index="0" block="false"></CardButton></p></article>',
  );
});

// Paragraphs of a block button stay separate words.
void test("A block button's paragraphs join with a space.", async (t) => {
  t.check(
    render("{% button %}\nFirst\n\nSecond\n{% /button %}"),
    '<article><CardButton label="First Second" text="First Second" index="0" block="true"></CardButton></article>',
  );
});

// ## `message` sends more than the label says
void test("message= is the text sent; the label stays what the button shows.", async (t) => {
  t.check(
    render('{% button message="I finished the stoichiometry section" %}Done{% /button %}'),
    '<article><p><CardButton label="Done" text="I finished the stoichiometry section" index="0" block="false"></CardButton></p></article>',
  );
});

// ## `repeat` lets each press send again
//
// For a button that logs something each time; without it a button sends once.
void test("repeat=true is carried to the component; absent, nothing is.", async (t) => {
  t.check(
    render("{% button repeat=true %}Glass of water{% /button %}"),
    '<article><p><CardButton label="Glass of water" text="Glass of water" index="0" block="false" repeat="true"></CardButton></p></article>',
  );
});

// ## `action="log"` records structured data instead of sending
//
// Track G. The component gets `action` and the author's `data` object; a
// problem `validate` would report renders the button inert (`invalid`) and
// never falls back to a send, since cards render without validating.
void test("A log button carries its action and data; a misspelled action is inert, not a send.", async (t) => {
  /** The first CardButton's attributes in a rendered tree. */
  const tag = (src: string): Record<string, unknown> | null => {
    const find = (node: RenderableTreeNode): Record<string, unknown> | null => {
      if (!Tag.isTag(node)) return null;
      if (node.name === "CardButton") return node.attributes;
      for (const child of node.children) {
        const found = find(child);
        if (found !== null) return found;
      }
      return null;
    };
    return find(transform(parse(src), markdocConfig));
  };
  t.check([
    tag('{% button action="log" data={event: "drink", ml: 250} repeat=true %}Water{% /button %}'),
    tag('{% button action="lg" %}Water{% /button %}'),
    tag('{% button message="Done" data={a: 1} %}Done{% /button %}'),
  ], [
    { label: "Water", text: "Water", index: 0, block: false, repeat: true, action: "log", data: { event: "drink", ml: 250 } },
    { label: "Water", text: "Water", index: 0, block: false, invalid: true },
    { label: "Done", text: "Done", index: 0, block: false, invalid: true },
  ]);
});

void test("Log-button problems are reported by validate.", async (t) => {
  t.check([
    problems('{% button action="lg" %}Water{% /button %}'),
    problems('{% button action="log" message="x" %}Water{% /button %}'),
    problems("{% button data={a: 1} %}Water{% /button %}"),
    problems('{% button action="log" repeat="true" %}Water{% /button %}'),
    problems(`{% button action="log" data={note: "${"x".repeat(3100)}"} %}Water{% /button %}`),
  ], [
    ['button-action: {% button %} action= is "send" (the default) or "log"'],
    ['button-message-on-log: {% button action="log" %} records data=, not message='],
    ['button-data-on-send: {% button %} data= needs action="log"; a sent button uses message='],
    ["attribute-type-invalid: Attribute 'repeat' must be type of 'Boolean'", "button-repeat: {% button %} repeat= is true or false, unquoted: repeat=true"],
    ['button-log-too-large: {% button action="log" %} is too large to log: keep the label under 200 characters and data small'],
  ]);
});

// ## Same-worded buttons stay separate
//
// The index counts buttons in document order within one transform pass and
// starts again on the next render.
void test("Two Next buttons on one line get separate indexes, and a new pass restarts at 0.", async (t) => {
  const src = "{% button %}Next{% /button %} {% button %}Next{% /button %}";
  const expected = '<article><p><CardButton label="Next" text="Next" index="0" block="false"></CardButton> <CardButton label="Next" text="Next" index="1" block="false"></CardButton></p></article>';
  t.check(render(src), expected);
  t.check(render(src), expected);
});

// ## Block form
//
// A tag on its own lines is the same button; `block` lets the component lay it
// out on its own row.
void test("A button on its own lines is a block button.", async (t) => {
  t.check(
    render("{% button %}\nCheck my answer\n{% /button %}"),
    '<article><CardButton label="Check my answer" text="Check my answer" index="0" block="true"></CardButton></article>',
  );
});

// ## Validation
//
// A blank label and a blank message are errors; any attribute other than
// `message` is Markdoc's own `attribute-undefined`.
void test("Blank labels, blank messages, and undeclared attributes are reported.", async (t) => {
  t.check(problems("{% button %}Next{% /button %}"), []);
  t.check(problems("{% button %} {% /button %}"), ["button-empty: {% button %} needs a label: {% button %}Next{% /button %}"]);
  t.check(problems('{% button message=" " %}Done{% /button %}'), ["button-blank-message: {% button %} message= is blank; remove it to send the label"]);
  t.check(problems('{% button label="Done" %}Done{% /button %}'), ["attribute-undefined: Invalid attribute: 'label'"]);
});
