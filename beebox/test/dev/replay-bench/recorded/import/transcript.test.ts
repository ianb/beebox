// Splitting a transcript into the turns a case is made from.

import { test } from "tap";
import { historyBefore, splitTurns, stripSnapshot } from "../../../../../src/dev/replay-bench/recorded/import/transcript.js";

function at(minute: number): string {
  return `2026-11-03T12:${String(minute).padStart(2, "0")}:00.000Z`;
}

function person(minute: number, text: string): string {
  return JSON.stringify({ type: "user", timestamp: at(minute), message: { content: [{ type: "text", text }] } });
}

function box(minute: number, content: unknown[]): string {
  return JSON.stringify({ type: "assistant", timestamp: at(minute), message: { model: "claude-opus-5-5", content } });
}

const FILTER = '<typed user="Priya">Add a furnace filter, 16x25.</typed>';

// ChatSession writes a fresh snapshot for each send, so the old one must go in both of its forms.
void test("the old snapshot is stripped and the person's wrapper stays", (t) => {
  t.check(stripSnapshot(`<chat-app prose="on" channel="web-mobile"/>\n${FILTER}`), FILTER);
  t.check(stripSnapshot(`<chat-app prose="on"><activity>Opened a card</activity></chat-app>\n${FILTER}`), FILTER);
  t.end();
});

const lines = [
  person(0, `<chat-app prose="on" channel="web-mobile" open-card="/_content/week.doc.card"/>\n${FILTER}`),
  box(1, [{ type: "text", text: "Adding it." }, { type: "tool_use", id: "t1", name: "Bash", input: { command: "git commit -qm 'Add filter'" } }]),
  JSON.stringify({ type: "user", timestamp: at(2), message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "" }] } }),
  box(3, [{ type: "text", text: 'It is on the list.<ack kind="edited" ref="/_content/week.doc.card"/>' }]),
  // A line of a subagent and a line the CLI added for itself start no turn.
  JSON.stringify({ type: "user", isSidechain: true, timestamp: at(4), message: { content: "Look for filters" } }),
  JSON.stringify({ type: "user", isMeta: true, timestamp: at(4), message: { content: "Continue from where you left off." } }),
  person(5, "<task-notification>done</task-notification>"),
  box(6, [{ type: "text", text: "The search finished." }]),
  person(7, '<speech user="Tomas">what size was it</speech>'),
];

void test("a turn holds one message and all that answered it", (t) => {
  const [first] = splitTurns(lines);
  t.check(first, {
    sentAt: at(0), endedAt: at(3), message: FILTER,
    context: { channel: "web-mobile", openCard: "/_content/week.doc.card", prose: "on" },
    fromPerson: true, duringTurn: false, images: 0,
    reply: "Adding it.\n\nIt is on the list.",
    tools: [{ name: "Bash", input: { command: "git commit -qm 'Add filter'" } }],
    models: ["claude-opus-5-5"], interrupted: false,
  });
  t.end();
});

void test("the history before a turn is what both sides saw, and no machine notice", (t) => {
  t.check(historyBefore(splitTurns(lines), 2), [
    { from: "person", text: "Add a furnace filter, 16x25." },
    { from: "box", text: "Adding it.\n\nIt is on the list." },
    { from: "box", text: "The search finished." },
  ]);
  t.end();
});
