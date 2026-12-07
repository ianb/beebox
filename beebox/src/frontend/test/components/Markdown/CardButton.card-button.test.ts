// # A `{% button %}` in a card
//
// plan:card-action-buttons. The button sends from the card whose body it is
// in, to the chat beside it. Its state comes from where it is and what
// happened to its press; the frontend tests run under plain Node, so the rules
// live in pure functions (`cardButtonState`, `pressAfterSend`, `pressKey`) and
// the rendered markup is checked through `renderToStaticMarkup`.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import Markdoc from "@markdoc/markdoc";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { markdocConfig } from "../../../../shared/markdoc-config/tags/core.js";
import { CardButton, canPress, cardButtonState, cardButtonTitle, pressAfterSend } from "../../../src/components/Markdown/CardButton.js";
import { markRetriedSent, pressKey, readPress, setPress } from "../../../src/components/openers/card-presses.js";
import { logOutcomeNotice, logPressText, pressAfterLog } from "../../../src/components/openers/card-log.js";
import { MarkdownRenderContext, type MarkdownRender } from "../../../src/lib/markdown-render.js";
import { PlaceChatContext, type PlaceChat } from "../../../src/components/openers/place-chat.js";

globalThis.React = React;
// eslint-disable-next-line import-x/no-named-as-default-member -- named import fails under Node ESM; default-member access is the runtime-correct form for this CJS module
const { parse, transform, renderers } = Markdoc;

// ## Where the button can send
//
// A press is remembered first; otherwise a blank text, Markdown that is not a
// card body, and a card with no chat beside it each leave the button inert.
void test("cardButtonState: a press wins, then blank, then no card, then no chat.", async (t) => {
  const base = { sendsFrom: "_content/Lesson.doc.card", hasChat: true, label: "Next", text: "Next", press: undefined };
  t.check([
    cardButtonState(base),
    cardButtonState({ ...base, press: "pending" }),
    cardButtonState({ ...base, press: "sent", hasChat: false }),
    // A remembered press does not outlive the card losing its label.
    cardButtonState({ ...base, press: "sent", label: "" }),
    cardButtonState({ ...base, text: "  " }),
    // A blank label with a message still must not send words the person never saw.
    cardButtonState({ ...base, label: " " }),
    cardButtonState({ ...base, sendsFrom: null }),
    cardButtonState({ ...base, hasChat: false }),
  ], ["ready", "pending", "sent", "empty", "empty", "empty", "no-card", "no-chat"]);
});

// ## What a settled send leaves
//
// Only a send that dispatched nothing re-arms the button. A failed send stays
// latched: Retry in the chat's failed-sends list reuses its message id, and a
// fresh press would not.
void test("pressAfterSend: refused forgets the press; sent and failed stay.", async (t) => {
  t.check((["sent", "failed", "refused"] as const).map(pressAfterSend), ["sent", "failed", undefined]);
});

// ## Once, or on every press
//
// A button sends once. A `repeat` button (a log item) can be pressed again
// once its last press has settled, sent or failed; never while one is pending.
void test("canPress: ready always; sent or failed only for a repeat button; pending never.", async (t) => {
  const states = ["ready", "pending", "sent", "failed", "no-chat", "invalid"] as const;
  t.check({
    once: states.map((s) => canPress(s, { repeat: false, log: false })),
    repeat: states.map((s) => canPress(s, { repeat: true, log: false })),
    // A log press with no answer may or may not have landed; the person can press again.
    onceLog: states.map((s) => canPress(s, { repeat: false, log: true })),
  }, {
    once: [true, false, false, false, false, false],
    repeat: [true, false, true, true, false, false],
    onceLog: [true, false, false, true, false, false],
  });
});

// ## Hover text
//
// While a press can send, the hover text is the message when it differs from
// the label (a repeat button keeps it after a press); otherwise it says why the
// button is inert or how its press went.
void test("cardButtonTitle: message while pressable, status otherwise.", async (t) => {
  const done = { label: "Done", text: "I finished exercise 3" };
  t.check([
    cardButtonTitle({ ...done, state: "ready", pressable: true }),
    cardButtonTitle({ ...done, state: "sent", pressable: true }),
    cardButtonTitle({ ...done, state: "sent", pressable: false }),
    cardButtonTitle({ label: "Next", text: "Next", state: "ready", pressable: true }),
  ], ["I finished exercise 3", "I finished exercise 3", "Sent", undefined]);
});

// A log button says what it logs whenever it can be pressed, the same data the
// agent reads; after an unconfirmed press it says so too.
void test("cardButtonTitle for a log button: what it logs, and how the press went.", async (t) => {
  const logs = { button: "Water", data: { event: "drink", ml: 250 } };
  const water = { label: "Water", text: "unused", logs };
  t.check([
    cardButtonTitle({ ...water, state: "ready", pressable: true }),
    cardButtonTitle({ ...water, state: "pending", pressable: false }),
    cardButtonTitle({ ...water, state: "sent", pressable: false }),
    cardButtonTitle({ ...water, state: "sent", pressable: true }),
    cardButtonTitle({ ...water, state: "failed", pressable: true }),
    cardButtonTitle({ label: "Done", text: "unused", logs: { button: "Done" }, state: "ready", pressable: true }),
  ], [
    'Logs: {"event":"drink","ml":250}',
    "Logging",
    "Logged",
    'Logs: {"event":"drink","ml":250}',
    'Couldn\'t confirm it was logged. Logs: {"event":"drink","ml":250}',
    "Logs this press",
  ]);
});

// ## A log press settles from the box's answer
//
// Written is a check. No answer is "!" and stays pressable. An answer that
// wrote nothing, or no conversation to log into, forgets the press, with a
// toast saying why.
void test("pressAfterLog and logOutcomeNotice by outcome.", async (t) => {
  const outcomes = ["logged", "uncertain", "not-logged", "no-chat"] as const;
  t.check(outcomes.map((o) => [pressAfterLog(o), logOutcomeNotice(o)]), [
    ["sent", null],
    ["failed", null],
    [undefined, "Not logged: the box did not record it"],
    [undefined, "Not logged: this chat is not ready yet"],
  ]);
});

// Its pressed-set words carry what it records, so editing `data` makes a new
// button rather than one already checked.
void test("logPressText changes with the data.", async (t) => {
  t.check([logPressText({ button: "Water", data: { ml: 250 } }), logPressText({ button: "Water", data: { ml: 500 } })], [
    'log\n{"button":"Water","data":{"ml":250}}',
    'log\n{"button":"Water","data":{"ml":500}}',
  ]);
});

// ## A Retry that goes through settles the press
//
// The chat's failed-sends Retry knows the card and words, not the button's
// index; it settles every failed press with those, in that box only.
void test("markRetriedSent turns matching failed presses sent, and nothing else.", async (t) => {
  const presses = [
    { boxSlug: "a", index: 0, text: "Next" },
    { boxSlug: "a", index: 1, text: "Back" },
    { boxSlug: "b", index: 0, text: "Next" },
    { boxSlug: "a", index: 2, text: "A\nB" },
  ].map((where) => ({ ...where, sendsFrom: "_content/R.doc.card" }));
  for (const where of presses) setPress(where, "failed");
  markRetriedSent({ boxSlug: "a", cardRef: "/_content/R.doc.card", text: "Next" });
  markRetriedSent({ boxSlug: "a", cardRef: "/_content/R.doc.card", text: "A\nB" });
  t.check(presses.map((where) => readPress(pressKey(where))), ["sent", "failed", "failed", "sent"]);
  // A log button is never settled by a chat Retry, even with the same words.
  const log = { boxSlug: "a", sendsFrom: "_content/R.doc.card", index: 0, text: "Next", action: "log" as const };
  setPress(log, "failed");
  markRetriedSent({ boxSlug: "a", cardRef: "/_content/R.doc.card", text: "Next" });
  t.check(readPress(pressKey(log)), "failed");
});

// ## Which presses are the same button
//
// Box, card, place in the card, and text: two `Next` buttons in one card are
// two buttons, and the same card path in another box is another button.
void test("pressKey separates boxes, cards, and same-worded buttons.", async (t) => {
  const keys = [
    { boxSlug: "a", sendsFrom: "L.doc.card", index: 0 },
    { boxSlug: "a", sendsFrom: "L.doc.card", index: 1 },
    { boxSlug: "b", sendsFrom: "L.doc.card", index: 0 },
  ].map((where) => pressKey({ ...where, text: "Next" }));
  t.check(keys, ['["a","L.doc.card",0,"send","Next"]', '["a","L.doc.card",1,"send","Next"]', '["b","L.doc.card",0,"send","Next"]']);
});

function renderBody(src: string, opts: { sendsFrom: string | null; chat: PlaceChat | null }): string {
  const render: MarkdownRender = { onNavigate: () => {}, basePath: undefined, boxSlug: "test", onJumpToQuote: undefined, openImageLink: undefined, cardPath: null, sendsFrom: opts.sendsFrom };
  return renderToStaticMarkup(
    React.createElement(PlaceChatContext.Provider, { value: opts.chat },
      React.createElement(MarkdownRenderContext.Provider, { value: render },
        renderers.react(transform(parse(src), markdocConfig), React, { components: { CardButton } }))),
  );
}

const chat: PlaceChat = { contextDir: "", showsOwnOpeners: false, busy: false, sendFromCard: () => Promise.resolve("sent"), logFromCard: () => Promise.resolve("logged") };

// ## Rendered
//
// The label is plain text. A button that sends more than its label says shows
// the message as its hover text; an inert one says why it is inert.
/** Each button as `state | hover text | visible label`. */
function buttons(html: string): string[] {
  return [...html.matchAll(/<button\b([^>]*)>([\S\s]*?)<\/button>/g)].map((m) => {
    const attrs = m[1] ?? "";
    const title = /title="([^"]*)"/.exec(attrs)?.[1] ?? "";
    const state = /data-card-button="([^"]*)"/.exec(attrs)?.[1] ?? "";
    return `${state} | ${title} | ${(m[2] ?? "").replace(/<[^>]*>/g, "")}`;
  });
}

void test("A ready button shows its plain label and, when it differs, the message on hover.", async (t) => {
  t.check(
    buttons(renderBody('{% button message="I finished the stoichiometry section" %}**Done**{% /button %} {% button %}Next{% /button %}', { sendsFrom: "_content/Lesson.doc.card", chat })),
    ["ready | I finished the stoichiometry section | Done", "ready |  | Next"],
  );
});

void test("A log button shows what it logs; a button with a markup problem is inert.", async (t) => {
  t.check(
    buttons(renderBody('{% button action="log" data={event: "drink", ml: 250} %}Water{% /button %} {% button action="lg" %}Oops{% /button %}', { sendsFrom: "_content/Habits.doc.card", chat })),
    ["ready | Logs: {&quot;event&quot;:&quot;drink&quot;,&quot;ml&quot;:250} | Water", "invalid | This button&#x27;s markup has an error | Oops"],
  );
});

void test("Outside a card body, or with no chat, the button is disabled with a reason.", async (t) => {
  t.check(buttons(renderBody("{% button %}Next{% /button %}", { sendsFrom: null, chat })), ["no-card | Buttons send from cards | Next"]);
  t.check(buttons(renderBody("{% button %}Next{% /button %}", { sendsFrom: "_content/Lesson.doc.card", chat: null })), ["no-chat | Open this card beside a chat to use its buttons | Next"]);
});
