// # Persona spans
//
// `<persona name="…">…</persona>` marks a run of an assistant reply as one
// role's words. The chat shows it as a labeled block; plain-text readers get
// `Name: text`. See `src/shared/persona-tags.ts`.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { flattenPersonaTags, splitPersonaParts, stripPersonaShells } from "../../src/shared/persona-tags.js";

// ## Splitting
void test("Spans and the text around them come back in order", async (t) => {
  t.check(
    splitPersonaParts("<persona name=\"Fruit seller\">Buenos días.</persona>\n\nA note.\n\n<persona name=\"Teacher\">Use usted.</persona>"),
    [
      { type: "persona", name: "Fruit seller", text: "Buenos días." },
      { type: "plain", text: "\n\nA note.\n\n" },
      { type: "persona", name: "Teacher", text: "Use usted." },
    ],
  );
});

void test("A span keeps the speech tags inside it for the speech renderer", async (t) => {
  t.check(
    splitPersonaParts("<persona name=\"Seller\"><speech voice=\"onyx\">Hola.</speech>\n\nHello.</persona>"),
    [{ type: "persona", name: "Seller", text: "<speech voice=\"onyx\">Hola.</speech>\n\nHello." }],
  );
});

void test("An unclosed span runs to the end of the text", async (t) => {
  t.check(splitPersonaParts("Intro. <persona name=\"Seller\">Hola"), [
    { type: "plain", text: "Intro. " },
    { type: "persona", name: "Seller", text: "Hola" },
  ]);
});

void test("A missing or empty name gives a span with no name", async (t) => {
  t.check(splitPersonaParts("<persona>One</persona><persona name=\"\">Two</persona>"), [
    { type: "persona", name: undefined, text: "One" },
    { type: "persona", name: undefined, text: "Two" },
  ]);
});

void test("Quotes and ampersands in a name are unescaped", async (t) => {
  t.check(splitPersonaParts("<persona name=\"Tom &amp; &quot;Jo&quot;\">Hi</persona>"), [
    { type: "persona", name: "Tom & \"Jo\"", text: "Hi" },
  ]);
});

void test("A > inside the quoted name does not end the tag", async (t) => {
  t.check(splitPersonaParts("<persona name=\"Agent > trainee\">Try again.</persona>"), [
    { type: "persona", name: "Agent > trainee", text: "Try again." },
  ]);
  t.check(stripPersonaShells("<persona name=\"Agent > trainee\">Try again.</persona>"), "Try again.");
});

void test("An empty span is dropped", async (t) => {
  t.check(splitPersonaParts("Before <persona name=\"Seller\"> </persona> after"), [
    { type: "plain", text: "Before " },
    { type: "plain", text: " after" },
  ]);
});

// A second open inside a span does not start a new span. Its shell stays in
// the inner text, where the prose renderer strips it.
void test("A persona opened inside a span stays inside it", async (t) => {
  t.check(splitPersonaParts("<persona name=\"A\">one <persona name=\"B\">two</persona> three</persona>"), [
    { type: "persona", name: "A", text: "one <persona name=\"B\">two" },
    { type: "plain", text: " three</persona>" },
  ]);
});

// The tag name is matched whole, so replies that mention other tags whose
// names start the same way are left alone.
void test("Tags that only start with the word are not persona tags", async (t) => {
  const text = "<personality>warm</personality> and <persona-example>x</persona-example>";
  t.check(splitPersonaParts(text), [{ type: "plain", text }]);
  t.check(stripPersonaShells(text), text);
});

// The splitter does not know about code fences, as the speech and callout
// parsers do not. A sample of the tag in a code block renders as a block.
void test("A persona tag in a code sample is still split", async (t) => {
  t.check(splitPersonaParts("`<persona name=\"X\">hi</persona>`"), [
    { type: "plain", text: "`" },
    { type: "persona", name: "X", text: "hi" },
    { type: "plain", text: "`" },
  ]);
});

// ## Hidden text
//
// `{% redacted %}` text is hidden until tapped. Splitting a span out of it, or
// across its edge, would render part of the hidden text on its own.
void test("Hidden text inside a span stays in the span", async (t) => {
  t.check(splitPersonaParts("<persona name=\"Teacher\">Answer: {% redacted %}42{% /redacted %}</persona>"), [
    { type: "persona", name: "Teacher", text: "Answer: {% redacted %}42{% /redacted %}" },
  ]);
});

void test("A span inside hidden text is not split", async (t) => {
  const text = "{% redacted %}<persona name=\"Teacher\">42</persona>{% /redacted %}";
  t.check(splitPersonaParts(text), [{ type: "plain", text }]);
});

void test("A span that hidden text crosses is not split", async (t) => {
  const text = "<persona name=\"Teacher\">{% redacted %}Hint </persona>42{% /redacted %}";
  t.check(splitPersonaParts(text), [{ type: "plain", text }]);
});

void test("An unclosed hidden span before a persona keeps the rest unsplit", async (t) => {
  const text = "{% redacted %}secret <persona name=\"Teacher\">42</persona>";
  t.check(splitPersonaParts(text), [{ type: "plain", text }]);
});

// Hidden spans can nest. The outer one ends at its own close, so text after
// the inner close is still hidden and the persona that crosses it is not split.
void test("A span that nested hidden text crosses is not split", async (t) => {
  const text = "<persona name=\"Teacher\">{% redacted %}one {% redacted %}two{% /redacted %}</persona> SECRET{% /redacted %}";
  t.check(splitPersonaParts(text), [{ type: "plain", text }]);
});

void test("A span after closed hidden text is split", async (t) => {
  t.check(splitPersonaParts("{% redacted %}x{% /redacted %} <persona name=\"T\">y</persona>"), [
    { type: "plain", text: "{% redacted %}x{% /redacted %} " },
    { type: "persona", name: "T", text: "y" },
  ]);
});

// ## Plain text
void test("Each named span becomes a labeled line", async (t) => {
  t.check(
    flattenPersonaTags("<persona name=\"Seller\">Hola</persona><persona name=\"Teacher\">Try again</persona>"),
    "Seller: Hola\nTeacher: Try again",
  );
  t.check(
    flattenPersonaTags("Scene:\n\n<persona name=\"Seller\">Hola</persona>\n\nGood work."),
    "Scene:\nSeller: Hola\n\nGood work.",
  );
});

void test("An unnamed span becomes its text, and stray shells go", async (t) => {
  t.check(flattenPersonaTags("<persona>Hola</persona> then </persona> done"), "Hola\n then  done");
});

void test("Text with no persona tags is unchanged apart from trimming", async (t) => {
  t.check(flattenPersonaTags("Saturday: sunny, high of 72."), "Saturday: sunny, high of 72.");
});
