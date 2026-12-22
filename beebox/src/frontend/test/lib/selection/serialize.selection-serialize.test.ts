// # Selection serialization
//
// `applySelections(body, { selections })` folds composer selections into a
// message body. The single serializer every send path shares: `[selectionN]`
// tokens are replaced inline, and any selection whose token is absent is
// appended. Typed messages carry tokens (inline dominates); spoken messages
// carry none (everything appends). Results are `JSON.stringify`'d so newlines
// and quotes are explicit.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { applySelections } from "../../../src/lib/selection/serialize.js";

// ## Inline replacement at the token (typed message)
void test("Inline replacement at the token (typed message)", async (t) => {
  t.check(
    applySelections("Compare [selection1] with the intro", { selections: [
      { id: 1, ref: "/_content/notes/Bread.doc.card", text: "let it rise", position: "body; heading: Proofing (#proofing)" },
    ] }),
    "Compare <user-selection ref=\"/_content/notes/Bread.doc.card\" pos=\"body; heading: Proofing (#proofing)\">let it rise</user-selection> with the intro",
  );
});

// ## No token in the body — appended (spoken message)
void test("No token in the body — appended (spoken message)", async (t) => {
  t.check(
    applySelections("look at what I selected", { selections: [
      { id: 1, ref: "/_content/notes/Bread.doc.card", text: "let it rise", position: "body" },
    ] }),
    `look at what I selected
<user-selection ref="/_content/notes/Bread.doc.card" pos="body">let it rise</user-selection>`,
  );
});

// ## Mixed: one referenced inline, one orphan appended; empty position omits the attribute
void test("Mixed: one referenced inline, one orphan appended; empty position omits the attribute", async (t) => {
  t.check(
    applySelections("see [selection1]", { selections: [
      { id: 1, ref: "/a.card", text: "alpha", position: "body" },
      { id: 2, ref: "/b.card", text: "beta", position: "" },
    ] }),
    `see <user-selection ref="/a.card" pos="body">alpha</user-selection>
<user-selection ref="/b.card">beta</user-selection>`,
  );
});

// ## XML-escaping of ref, position, and text
void test("XML-escaping of ref, position, and text", async (t) => {
  t.check(
    applySelections("[selection1]", { selections: [
      { id: 1, ref: "/a&b.card", text: "x < y & z", position: "p\"q" },
    ] }),
    "<user-selection ref=\"/a&amp;b.card\" pos=\"p&quot;q\">x &lt; y &amp; z</user-selection>",
  );
});

// ## Unknown token is left as literal text
void test("Unknown token is left as literal text", async (t) => {
  t.check(
    applySelections("[selection1] and [selection9]", { selections: [
      { id: 1, ref: "/a.card", text: "alpha", position: "" },
    ] }),
    "<user-selection ref=\"/a.card\">alpha</user-selection> and [selection9]",
  );
});

// ## Voice anchor: inserted after the anchored phrase (not appended)
void test("Voice anchor: inserted after the anchored phrase (not appended)", async (t) => {
  t.check(
    applySelections("let me look at this part and continue", { selections: [
      { id: 1, ref: "/a.card", text: "X", position: "", anchor: "look at this part" },
    ] }),
    "let me look at this part <user-selection ref=\"/a.card\">X</user-selection> and continue",
  );
});

// ## Voice anchor: case/punctuation-insensitive (survives the HQ pass)
void test("Voice anchor: case/punctuation-insensitive (survives the HQ pass)", async (t) => {
  t.check(
    applySelections("So, what does THIS part mean?", { selections: [
      { id: 1, ref: "/a.card", text: "X", position: "", anchor: "this part" },
    ] }),
    "So, what does THIS part <user-selection ref=\"/a.card\">X</user-selection> mean?",
  );
});

// ## Voice anchor: empty anchor places the selection at the start
void test("Voice anchor: empty anchor places the selection at the start", async (t) => {
  t.check(
    applySelections("the rest of it", { selections: [
      { id: 1, ref: "/a.card", text: "X", position: "", anchor: "" },
    ] }),
    "<user-selection ref=\"/a.card\">X</user-selection> the rest of it",
  );
});

// ## Voice anchor: phrase not found, no timing → falls back to appending
void test("Voice anchor: phrase not found, no timing → falls back to appending", async (t) => {
  t.check(
    applySelections("hello world", { selections: [
      { id: 1, ref: "/a.card", text: "X", position: "", anchor: "goodbye moon" },
    ] }),
    `hello world
<user-selection ref="/a.card">X</user-selection>`,
  );
});

// ## Voice anchor: phrase not found but `spokenWords` known → estimated, placed by timing (not appended)
//
// Grabbed 4 words into an 8-word utterance → ~50% through; inserted after the
// 4th body word and tagged `placement`, rather than dumped at the end.
void test("Grabbed 4 words into an 8-word utterance → ~50% through; inserted after the 4...", async (t) => {
  t.check(
    applySelections("one two three four five six seven eight", { selections: [
      { id: 1, ref: "/a.card", text: "X", position: "", anchor: "no such phrase", spokenWords: 4 },
    ] }),
    "one two three four <user-selection ref=\"/a.card\" placement=\"estimated, ~50% through the message\">X</user-selection> five six seven eight",
  );
});

// ## Mixed: an anchored selection and an anchor-lost (estimated) one stay in spoken order
//
// `beta` anchors precisely; the second lost its anchor but was grabbed 4/5 of
// the way through, so it lands after `delta` — keeping the two in order.
void test("beta anchors precisely; the second lost its anchor but was grabbed 4/5 of the...", async (t) => {
  t.check(
    applySelections("alpha beta gamma delta epsilon", { selections: [
      { id: 1, ref: "/a.card", text: "A", position: "", anchor: "beta" },
      { id: 2, ref: "/b.card", text: "B", position: "", anchor: "gone", spokenWords: 4 },
    ] }),
    "alpha beta <user-selection ref=\"/a.card\">A</user-selection> gamma delta <user-selection ref=\"/b.card\" placement=\"estimated, ~80% through the message\">B</user-selection> epsilon",
  );
});

// ## A chat-transcript selection has no `ref`
//
// Text quoted from the chat itself has no file behind it; the tag drops `ref`
// and `pos` says where it came from.
void test("Text quoted from the chat itself has no file behind it; the tag drops ref and...", async (t) => {
  t.check(
    applySelections("Why [selection1]?", { selections: [
      { id: 1, ref: null, text: "Proof it overnight", position: "chat transcript; assistant message" },
    ] }),
    "Why <user-selection pos=\"chat transcript; assistant message\">Proof it overnight</user-selection>?",
  );
});

// ## A point in a figure (plan:figure-point-select)
void test("A point in a figure carries its embed, host, state and render command", async (t) => {
  const figure = { x: 300, y: 200, width: 640, height: 400, tapError: null, targets: ["moon"], embed: "speed=2&mode=a", host: { ref: "/_content/courses/Tides.doc.card", position: "body; ~line 12" }, state: "tick 240, playing; seed 42", stateFile: "_tmp/chat/0b6c1f0e/figure-state.json" };
  const selection = { id: 1, ref: "/_content/figures/Orbit.figure.card", text: "Point in Orbit, on moon", position: "point 300,200 in a 640×400 figure; on moon", figure };
  t.check(
    applySelections("Why [selection1]?", { selections: [selection] }),
    "Why <user-selection ref=\"/_content/figures/Orbit.figure.card\" pos=\"point 300,200 in a 640×400 figure; on moon\" embed=\"speed=2&amp;mode=a\" host=\"/_content/courses/Tides.doc.card\" host-pos=\"body; ~line 12\" state=\"tick 240, playing; seed 42\" render=\"bbx figure run --at _tmp/chat/0b6c1f0e/figure-state.json\">Point in Orbit, on moon</user-selection>?",
  );
  // In a chat reply there is no host card; with no saved state there is no command.
  t.check(
    applySelections("[selection1]", { selections: [{ ...selection, figure: { ...figure, embed: "", host: { ref: null, position: "chat transcript; assistant message" }, state: "state not recorded: the figure was not running", stateFile: null } }] }),
    "<user-selection ref=\"/_content/figures/Orbit.figure.card\" pos=\"point 300,200 in a 640×400 figure; on moon\" host=\"chat\" host-pos=\"chat transcript; assistant message\" state=\"state not recorded: the figure was not running\">Point in Orbit, on moon</user-selection>",
  );
});
