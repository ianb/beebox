// # A message delivered inside a running turn is a user entry
//
// Claude Code delivers a message the person sends during a running turn inside
// that turn, and records it only as a `queued_command` attachment with
// `hostsOwnTurn: true`. The lines below mirror a CLI 2.1.339 transcript. Read
// as plumbing, the message vanished from history and the chat's "queued"
// bubble never found its echo.

import { writeFile } from "node:fs/promises";
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { parseSessionLog } from "../../../src/cli/lib/session.js";
import { makeTmpBox } from "../../helpers/test-helpers.js";

const typed = '<typed user="Pat" user-email="pat@example.com">would an install have fixed that?</typed>';

const lines = [
  { type: "user", uuid: "u1", timestamp: "2026-12-11T01:20:00.000Z", message: { role: "user", content: "Fix the map." } },
  { type: "assistant", uuid: "a1", timestamp: "2026-12-11T01:20:05.000Z", message: { role: "assistant", model: "claude-opus", content: [{ type: "text", text: "Working on it." }] } },
  { type: "queue-operation", operation: "enqueue", timestamp: "2026-12-11T01:27:01.000Z", content: typed },
  {
    type: "attachment", uuid: "q1", timestamp: "2026-12-11T01:27:01.397Z",
    attachment: { type: "queued_command", prompt: [{ type: "text", text: typed }], commandMode: "prompt", hostsOwnTurn: true },
  },
  // Without hostsOwnTurn the CLI writes the text again as a user line, so the attachment is skipped.
  {
    type: "attachment", uuid: "q2", timestamp: "2026-12-11T01:27:02.000Z",
    attachment: { type: "queued_command", prompt: "a later message", commandMode: "prompt" },
  },
  { type: "assistant", uuid: "a2", timestamp: "2026-12-11T01:28:00.000Z", message: { role: "assistant", model: "claude-opus", content: [{ type: "text", text: "Partly." }] } },
];

void test("A queued_command attachment that hosts its own turn reads as the person's message, in place", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const logPath = box.path("mid-turn.jsonl");
  await writeFile(logPath, lines.map((l) => JSON.stringify(l)).join("\n") + "\n");
  const { entries } = await parseSessionLog({ logPath, slice: { mode: "tail", tail: 10 } });
  t.check(entries.map((e) => ({ uuid: e.uuid, type: e.type, user: e.user ?? null })), [
    { uuid: "u1", type: "user", user: null },
    { uuid: "a1", type: "assistant", user: null },
    { uuid: "q1", type: "user", user: "Pat" },
    { uuid: "a2", type: "assistant", user: null },
  ]);
});
