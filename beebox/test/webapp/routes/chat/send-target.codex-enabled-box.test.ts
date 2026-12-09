// # A send to an idle Claude chat on a box with Codex enabled does not ask Codex
//
// The web page sends into an existing chat with `exactSession: true`, and the
// route checks that the chat is still listed before it answers. That check
// used to build the box's whole chat list, which on a box with Codex enabled
// and any Codex chat goes through the Codex CLI: a plugin check and a thread
// listing. On 2026-12-09 that took 100 s on production for a Claude chat, the
// page gave up at 30 s, and the send read as failed. The check now looks at the
// one chat.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { chmod, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { makeTestServer } from "../../../helpers/test-route-server.js";
import { createFakeChatBackend } from "../../../../src/services/claude-chat/core.js";
import { getSessionLogPath } from "../../../../src/core/chat/session/transcript-paths.js";
import { localOrigin } from "../../../../src/core/chat/session/origin.js";
import { clearBoxConfigCache } from "../../../../src/core/box/config.js";

const CLAUDE_CHAT = "11111111-1111-4111-8111-111111111111";
const GONE_CHAT = "33333333-3333-4333-8333-333333333333";
const CODEX_CHAT = "22222222-2222-4222-8222-222222222222";

void test("An exact send to a Claude chat runs no codex command, and a chat with no transcript is still refused", async (t) => {
  // A `codex` that records each call and fails, so any call shows up.
  const dir = t.testdir();
  const calls = join(dir, "calls.log");
  const codex = join(dir, "codex");
  await writeFile(codex, `#!/bin/sh\necho "$*" >> "${calls}"\nexit 1\n`);
  await chmod(codex, 0o755);
  await writeFile(calls, "");
  const realBinary = process.env["BBX_CODEX_BINARY"];
  process.env["BBX_CODEX_BINARY"] = codex;

  const ctx = await makeTestServer({ chatBackend: createFakeChatBackend() });
  t.teardown(async () => {
    if (realBinary === undefined) delete process.env["BBX_CODEX_BINARY"];
    else process.env["BBX_CODEX_BINARY"] = realBinary;
    await ctx.cleanup();
  });
  const root = ctx.boxRoot;
  await mkdir(join(root, "_config"), { recursive: true });
  await writeFile(join(root, "_config/box.json"), JSON.stringify({ engines: { claude: true, codex: true } }));
  clearBoxConfigCache(root);
  const here = await localOrigin();
  const husk = async ({ name, session, engine }: { name: string; session: string; engine: string }) => {
    await mkdir(join(root, "_content/chat/web"), { recursive: true });
    await writeFile(join(root, `_content/chat/web/${name}.chat.card`),
      `---\nsession: ${session}\norigin: ${here.id}\norigin-name: ${here.name}\nengine: ${engine}\n---\n`);
  };
  await husk({ name: "2026-12-09_11111111", session: CLAUDE_CHAT, engine: "claude" });
  await husk({ name: "2026-12-09_33333333", session: GONE_CHAT, engine: "claude" });
  await husk({ name: "2026-12-08_22222222", session: CODEX_CHAT, engine: "codex" });
  const log = getSessionLogPath(root, CLAUDE_CHAT);
  await mkdir(dirname(log), { recursive: true });
  await writeFile(log, JSON.stringify({ type: "user", uuid: "u1", sessionId: CLAUDE_CHAT, timestamp: new Date().toISOString(), message: { role: "user", content: "hello" } }) + "\n");

  const sent = await ctx.request({ method: "POST", url: "/api/chat/send", payload: { session: CLAUDE_CHAT, exactSession: true, message: "hi", messageId: "exact-1" } });
  const gone = await ctx.request({ method: "POST", url: "/api/chat/send", payload: { session: GONE_CHAT, exactSession: true, message: "hi", messageId: "exact-2" } });

  t.check({
    sent: sent.statusCode,
    gone: gone.statusCode,
    codexCalls: (await readFile(calls, "utf8")).split("\n").filter((line) => line !== ""),
  }, {
    sent: 200,
    gone: 404,
    codexCalls: [],
  });
});
