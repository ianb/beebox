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
import { markdocConfig } from "../../src/shared/markdoc-config/tags/core.js";

// eslint-disable-next-line import-x/no-named-as-default-member -- named import fails under Node ESM; default-member access is the runtime-correct form for this CJS module
const { parse, transform, renderers, validate } = Markdoc;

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
