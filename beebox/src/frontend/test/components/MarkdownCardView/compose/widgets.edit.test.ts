// # Deciding a suggested edit in the compose editor
//
// An edit's closing widget shows the replacement with ✓ and ✗. ✓ makes the
// change, ✗ keeps the person's words; a change that would alter another
// mark is refused and reported. The "N marked" menu decides the edit it
// listed, and nothing when that edit changed. Deleting all of an edit's
// words removes its tags (`plan:composition-suggested-edits`).
// First, and bare: the happy-dom window must exist before CodeMirror loads.
import "../../../helpers/dom-harness.js";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { EditorView } from "@codemirror/view";
import { decideOpenEdit, markWidgets, openMarkRanges, refusalReporter } from "../../../../src/components/MarkdownCardView/compose/widgets.js";

const EDIT = '{% editorial kind="edit" with="We" note="filler" %}Basically, we{% /editorial %}';

function editor(doc: string, reported?: string[]) {
  const parent = document.createElement("div");
  document.body.append(parent);
  const view = new EditorView({ doc, parent, extensions: [markWidgets(), refusalReporter.of((m) => reported?.push(m))] });
  return { view, done: () => { view.destroy(); parent.remove(); } };
}

function press(view: EditorView, label: RegExp): void {
  const button = [...view.dom.querySelectorAll("button")].find((b) => label.test(b.getAttribute("aria-label") ?? ""));
  if (button === undefined) throw new Error(`no button matching ${String(label)}`);
  button.click();
}

void test("✓ makes the change; ✗ keeps the words", async (t) => {
  const apply = editor(`${EDIT} planted.`);
  t.teardown(apply.done);
  t.check(apply.view.dom.querySelector('[data-editorial="edit"] .text-card-pen')?.textContent, "We");
  press(apply.view, /^Change to “We” \(filler\)$/);
  t.check(apply.view.state.doc.toString(), "We planted.");

  const keep = editor(`${EDIT} planted.`);
  t.teardown(keep.done);
  press(keep.view, /^Keep your words/);
  t.check(keep.view.state.doc.toString(), "Basically, we planted.");
});

void test("a cut's ✓ takes its spacing", async (t) => {
  const { view, done } = editor('We planted {% editorial kind="edit" %}kind of{% /editorial %} early.');
  t.teardown(done);
  press(view, /^Cut these words$/);
  t.check(view.state.doc.toString(), "We planted early.");
});

void test("a replacement-only change refreshes the widget and its action", async (t) => {
  const { view, done } = editor(`${EDIT} planted.`);
  t.teardown(done);
  const at = view.state.doc.toString().indexOf('"We"');
  view.dispatch({ changes: { from: at, to: at + 4, insert: '"So we"' } });
  press(view, /^Change to “So we”/);
  t.check(view.state.doc.toString(), "So we planted.");
});

void test("a change that would hide another mark is refused and reported", async (t) => {
  const reported: string[] = [];
  const { view, done } = editor('Lead {% editorial kind="edit" with="`" %}old{% /editorial %} {% editorial kind="check" %}x{% /editorial %} ` tail', reported);
  t.teardown(done);
  const before = view.state.doc.toString();
  press(view, /^Change to/);
  t.check({ doc: view.state.doc.toString(), reported }, { doc: before, reported: ["That change would alter other marks, so it was not made. Edit the text by hand."] });
});

void test("the menu decides the edit it listed, and not one that changed", async (t) => {
  const { view, done } = editor(`${EDIT} planted.`);
  t.teardown(done);
  const [listed] = openMarkRanges(view.state);
  if (listed === undefined) throw new Error("no open mark");
  t.check({ kind: listed.kind, words: listed.words, with: listed.with, note: listed.note }, { kind: "edit", words: "Basically, we", with: "We", note: "filler" });
  t.check(decideOpenEdit(view, { target: { ...listed, with: "Older" }, decision: "apply" }), false);
  t.check(decideOpenEdit(view, { target: listed, decision: "keep" }), true);
  t.check(view.state.doc.toString(), "Basically, we planted.");
});

void test("deleting all of an edit's words removes it", async (t) => {
  const { view, done } = editor(`A ${EDIT} planted.`);
  t.teardown(done);
  const from = view.state.doc.toString().indexOf("Basically");
  view.dispatch({ changes: { from, to: from + "Basically, we".length }, userEvent: "delete.selection" });
  t.check(view.state.doc.toString(), "A planted.");
});

void test("deciding one edit leaves another that was already empty, even when the cut takes the space before it", async (t) => {
  const next = editor('We planted{% editorial kind="edit" with="beans" %} {% /editorial %} {% editorial kind="edit" %}today{% /editorial %}.');
  t.teardown(next.done);
  press(next.view, /^Cut these words$/);
  t.check(next.view.state.doc.toString(), 'We planted{% editorial kind="edit" with="beans" %} {% /editorial %}.');

  const { view, done } = editor(`${EDIT} planted{% editorial kind="edit" %} {% /editorial %}beans.`);
  t.teardown(done);
  press(view, /^Change to “We”/);
  t.check(view.state.doc.toString(), 'We planted{% editorial kind="edit" %} {% /editorial %}beans.');
});
