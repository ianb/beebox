// # When Codex can't be asked about its own chats
//
// A codex chat's metadata lives in Codex, not on our disk: `enumerateChats` asks
// the Codex CLI for the thread list, and for a codex husk that answer carries the
// chat's existence, not just its date. So a broken Codex — the CLI missing, or
// its plugin marketplace pointing at a checkout that has been deleted — used to
// reject the whole enumeration, and `chat.placeMenu` with it, taking the app
// bar's Switch-to panel down over metadata the menu only uses for counts.
//
// Now the failure is contained to the chats it's actually about.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { makeTmpBox, type TmpBox } from "../../../../helpers/test-helpers.js";
import { loadDeadHusks, listSessionEntries } from "../../../../../src/core/chat/session/list/core.js";
import { getSessionLogPath } from "../../../../../src/core/chat/session/transcript-paths.js";
import { localOrigin } from "../../../../../src/core/chat/session/origin.js";
import { codexBinaryPath, codexCliArgs } from "../../../../../src/services/codex-binary.js";
import { consoleLines } from "../../../../helpers/console-lines.js";
import { oneOf, str } from "@ianbicking/tap-check/check";

const CLAUDE_CHAT = "11111111-1111-4111-8111-111111111111";
const CODEX_CHAT = "22222222-2222-4222-8222-222222222222";

/**
 * What an operator reads when the `codex` launcher cannot find `node` on the
 * emptied PATH. The wording is the system `env`'s: BSD (macOS) prints the name
 * bare, GNU (Linux) quotes it, with ASCII quotes in the C locale.
 */
const NO_NODE = oneOf("env: node: No such file or directory\n", "env: ‘node’: No such file or directory\n", "env: 'node': No such file or directory\n");

/** The two warnings one enumeration logs: the failed plugin list, then the omitted codex chats. */
function enumerationWarnings() {
  const command = [codexBinaryPath(), ...codexCliArgs(["plugin", "list", "--json", "--marketplace", "beebox", "--available"])].join(" ");
  return [
    str`[codex-plugin] \`codex plugin list\` failed; re-registering the marketplace: Error: Command failed: ${command}\n${NO_NODE}`,
    "[chat] codex thread metadata unavailable; omitting this box's codex chats: CodexPluginInstallError: Could not install the Bee Box Codex plugin",
  ];
}

async function writeHusk(box: TmpBox, opts: { name: string; session: string; engine?: string }) {
  const here = await localOrigin();
  const lines = [`session: ${opts.session}`, `origin: ${here.id}`, `origin-name: ${here.name}`];
  if (opts.engine !== undefined) lines.push(`engine: ${opts.engine}`);
  await writeFile(box.path(`_content/chat/web/${opts.name}.chat.card`), `---\n${lines.join("\n")}\n---\n`);
}

async function writeTranscript(box: TmpBox, sessionId: string) {
  const logPath = getSessionLogPath(box.root, sessionId);
  await mkdir(dirname(logPath), { recursive: true });
  await writeFile(logPath, "{}\n");
}

// Two husks, one per engine. Codex is then made unreachable by emptying `PATH`
// for this process — the bluntest honest stand-in for "the CLI is broken", and
// the same failure the dangling-marketplace bug produced, since the installer
// runs before any thread can be listed.
void test("Two husks, one per engine.", async (t) => {
  t.teardown(async () => {
    try {
      process.env["PATH"] = realPath;
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox();
  await mkdir(box.path("_content/chat/web"), { recursive: true });
  await writeTranscript(box, CLAUDE_CHAT);
  await writeHusk(box, { name: "2026-08-20_11111111", session: CLAUDE_CHAT });
  await writeHusk(box, { name: "2026-08-19_22222222", session: CODEX_CHAT, engine: "codex" });

  const realPath = process.env["PATH"];
  process.env["PATH"] = "/nonexistent";
  const warnings = consoleLines(t, "warn");

  await t.checkText(
    // The claude chat is still listed. Before this change, the codex husk's
    // unreachable metadata rejected the whole call and this threw.
    JSON.stringify((await listSessionEntries(box.root)).map((e) => e.sessionId)),
    "[\"11111111-1111-4111-8111-111111111111\"]",
  );

  // Each enumeration logs the failed plugin list, then that the codex chats are
  // omitted. The failures are the intended ones: with `PATH` emptied the `codex`
  // launcher cannot find `node`.
  t.check(warnings(), enumerationWarnings());

  // The codex chat is reported as neither live nor dead. "Codex couldn't be asked"
  // and "Codex has no such thread" are different facts, and only the second one
  // means the chat is gone — claiming the first as expired would tell the
  // boxholder a transcript was lost when it is sitting there, readable again as
  // soon as the CLI works.

  t.check(await loadDeadHusks(box.root), []);
  t.check(warnings(), enumerationWarnings());
});
