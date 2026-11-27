// # `bbx session --dialogue-only` and persona blocks
//
// The chat draws `<persona name="…">` in a reply as a labeled block. The
// dialogue-only transcript is plain text, so a block prints as `Name: text`.
// Only the assistant's text changes: a person who typed the tag as an example
// sees their own words. See plan:chat-persona (Track 2).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { renderEntries } from "../../../../src/cli/commands/session/render.js";
import type { SessionEntry } from "../../../../src/cli/lib/session.js";
import { consoleLines } from "../../../helpers/console-lines.js";

function entry(type: "user" | "assistant", text: string): SessionEntry {
  return { type, uuid: `${type}-1`, timestamp: "2026-11-27T10:00:00.000Z", content: [{ type: "text", text }] };
}

const SEPARATOR = "─".repeat(40);

void test("An assistant persona block prints as a labeled line", async (t) => {
  const lines = consoleLines(t, "log");
  renderEntries([entry("assistant", "<persona name=\"Fruit seller\">Buenos días.</persona>\n\n<persona name=\"Teacher\">Use usted.</persona>")], { full: false, dialogueOnly: true });
  t.check(lines(), [`── Assistant ${SEPARATOR}`, "Fruit seller: Buenos días.\nTeacher: Use usted.", ""]);
});

void test("A persona tag the person typed prints as they typed it", async (t) => {
  const lines = consoleLines(t, "log");
  renderEntries([entry("user", "<typed>What does <persona name=\"X\">hi</persona> do?</typed>")], { full: false, dialogueOnly: true });
  t.check(lines(), [`── User ${SEPARATOR}`, "What does <persona name=\"X\">hi</persona> do?", ""]);
});
