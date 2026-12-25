// What counts as seen by the person, and when (plan:fast-cheap-box, Track 2:
// four clocks from the send, visible text as the chat page shows it).

import { test } from "tap";
import { readTurn, visibleText } from "../../../../src/dev/replay-bench/one-run/turn-events.js";

void test("tags the chat page does not draw as words are not visible", async (t) => {
  // An ack is a chip, whatever its spelling and even with a detail inside.
  t.check(visibleText('<ack kind="edited" ref="/a.md">tightened it</ack><no-response/><created ref="/b.md">b</created>'), "");
  // Speech and callouts are drawn, without their tags.
  t.check(visibleText('<speech instructions="soft">Three are due.</speech>\n<callout context="due">Rent</callout>'), "Three are due.\nRent");
  // While a reply streams, a tag or an ack may be only half there.
  t.check(visibleText('Added. <ack kind="edi'), "Added.");
  t.check(visibleText('<ack kind="edited">tighte'), "");
});

void test("the answer is the first text with no tool call after it", async (t) => {
  t.check(
    readTurn([
      { at: 900, kind: "text", block: 0, text: "Looking at " },
      { at: 950, kind: "text", block: 0, text: "the budget." },
      { at: 1500, kind: "tool", name: "Read" },
      // The block opens with an ack; its words come later, and that is when it is seen.
      { at: 4000, kind: "text", block: 1, text: '<ack kind="no-response"/>' },
      { at: 4200, kind: "text", block: 1, text: "No." },
    ]),
    { firstVisibleMs: 900, answerMs: 4200, reply: "Looking at the budget.\n\nNo.", tools: ["Read"] },
  );
});

void test("a progress update is seen, and the chip after it is the answer", async (t) => {
  t.check(
    readTurn([
      { at: 700, kind: "update", text: "Checking both cards." },
      { at: 800, kind: "tool", name: "Bash" },
      { at: 2000, kind: "text", block: 0, text: '<ack kind="appended"/>' },
    ]),
    { firstVisibleMs: 700, answerMs: 2000, reply: "Checking both cards.", tools: ["Bash"] },
  );
});

void test("a turn that ends with a chip is answered by it, and silence is not", async (t) => {
  const ending = (text: string) => readTurn([
    { at: 500, kind: "text", block: 0, text: "Finding the list." },
    { at: 900, kind: "tool", name: "Bash" },
    // Only a whole tag draws a chip.
    { at: 1400, kind: "text", block: 1, text: text.slice(0, 8) },
    { at: 1500, kind: "text", block: 1, text: text.slice(8) },
  ]).answerMs;
  t.check([ending('<ack kind="todo-added" ref="/a.card"/>'), ending('<ack kind="no-response"/>')], [1500, null]);
});

void test("the engine's own steps say where a wait went and are not seen", async (t) => {
  t.check(
    readTurn([
      { at: 300, kind: "step", step: "handed-over" },
      { at: 1200, kind: "step", step: "call" },
      { at: 1200, kind: "step", step: "thinking" },
      { at: 1900, kind: "text", block: 0, text: "Yes." },
    ]),
    { firstVisibleMs: 1900, answerMs: 1900, reply: "Yes.", tools: [] },
  );
});
