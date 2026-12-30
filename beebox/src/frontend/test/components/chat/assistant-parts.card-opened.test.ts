// # A card the agent opened shows in the reply
//
// `bbx chat open` changes what the person sees, so the chat shows it where it
// happened, with the agent's reason, instead of folding it into the steps
// (`plan:agent-open-card`). The chat reads it from the command's result,
// which every engine records, on the history path through the transcript parser.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { parseSessionLog } from "../../../../cli/lib/session.js";
import { groupIntoParts } from "../../../src/components/chat/assistant-parts.js";

let n = 0;
function line(type: "assistant" | "user", content: object[]): string {
  n += 1;
  return JSON.stringify({ type, uuid: `u${n}`, timestamp: "2026-12-06T00:00:00Z", message: { role: type, model: "claude-opus-5-5", content } });
}
const bash = (id: string, command: string) => ({ type: "tool_use", id, name: "Bash", input: { command } });
const result = (id: string, content: string) => ({ type: "tool_result", tool_use_id: id, content });

async function groupsOf(lines: string[]): Promise<ReturnType<typeof groupIntoParts>> {
  const dir = await mkdtemp(join(tmpdir(), "bbx-card-opened-"));
  try {
    const logPath = join(dir, "log.jsonl");
    await writeFile(logPath, lines.join("\n"));
    const { entries } = await parseSessionLog({ logPath, slice: { mode: "page", offset: 0, limit: 100 } });
    return groupIntoParts(entries.filter((e) => e.type === "assistant"));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const OPEN = "bbx chat open \"/_content/recipes/Stew.recipe.card#notes\" --why \"the notes you asked for\"";

void test("a confirmed open is its own row between the steps and the reply", async (t) => {
  const groups = await groupsOf([
    line("assistant", [bash("t1", "bbx query recipes")]),
    line("user", [result("t1", "Stew.recipe.card")]),
    line("assistant", [bash("t2", OPEN)]),
    line("user", [result("t2", "shown beside the chat: /_content/recipes/Stew.recipe.card#notes (web-desktop)\nwhy: the notes you asked for")]),
    line("assistant", [{ type: "text", text: "It's open at the notes." }]),
  ]);
  t.check(groups.map((g) => (g.kind === "activity" ? `activity(${g.parts.length})` : g.kind === "opened" ? `opened ${g.target} · ${g.why}` : `${g.kind}: ${g.text}`)), [
    "activity(1)",
    "opened /_content/recipes/Stew.recipe.card#notes · the notes you asked for",
    "text: It's open at the notes.",
  ]);
});

// An open that did not happen (no screen, a refusal) is an ordinary step: the
// reply's link is how the person reaches the card.
void test("an open that failed stays folded in the steps", async (t) => {
  const groups = await groupsOf([
    line("assistant", [bash("t1", OPEN)]),
    line("user", [result("t1", "no-client: no screen is showing this conversation; link the card in your reply instead")]),
    line("assistant", [{ type: "text", text: "Here it is: [Stew](/_content/recipes/Stew.recipe.card)." }]),
  ]);
  t.check(groups.map((g) => g.kind), ["activity", "text"]);
});

// A full-screen open reads back the same way, so its row can open it again.
void test("a full-screen open is its own row too", async (t) => {
  const groups = await groupsOf([
    line("assistant", [bash("t1", OPEN)]),
    line("user", [result("t1", "shown full screen: /_content/Pantry.board.card?full=1 (web-desktop)\nwhy: the board")]),
  ]);
  t.check(groups.at(-1), { kind: "opened", target: "/_content/Pantry.board.card?full=1", why: "the board" });
});
