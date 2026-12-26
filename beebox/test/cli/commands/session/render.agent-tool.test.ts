// # `bbx session` and sub-agent calls
//
// Claude Code names its sub-agent tool `Agent` (once `Task`). It prints as its
// description. A Codex sub-agent call may carry only an action.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { renderEntries } from "../../../../src/cli/commands/session/render.js";
import type { SessionEntry } from "../../../../src/cli/lib/session.js";
import { consoleLines } from "../../../helpers/console-lines.js";

function call(input: Record<string, unknown>): SessionEntry {
  return { type: "assistant", uuid: "assistant-1", timestamp: "2026-12-26T10:00:00.000Z", content: [{ type: "tool_use", toolName: "Agent", input }] };
}

void test("An Agent call prints its description or action, not raw JSON", async (t) => {
  const lines = consoleLines(t, "log");
  renderEntries([call({ description: "Sort the shelf", prompt: "Look at every book" }), call({ action: "wait" })], { full: false, dialogueOnly: false });
  t.check(lines().filter((line) => line.includes("Agent")), ["  \u{1F500} Agent: Sort the shelf", "  \u{1F500} Agent: wait"]);
});
