// Opening a chat asks Claude Code about its login, so that the first message
// does not wait for `claude auth status`, which starts a process of its own
// (plan:fast-cheap-box, Track 4: first words in under two seconds).

import { test } from "tap";
import { checkClaudeAuth, resetClaudeAuthCache } from "../../../../../src/core/agent/auth-preflight.js";
import { prewarmBackend } from "../../../../../src/core/chat/session/registry/warm.js";
import { createFakeChatBackend } from "../../../../../src/services/claude-chat/core.js";
import { createFakeClaudeCli } from "../../../../../src/services/claude-cli.js";
import { makeTmpBox } from "../../../../helpers/test-helpers.js";

void test("a login confirmed while warming is not asked about again by the send", async (t) => {
  resetClaudeAuthCache();
  t.teardown(resetClaudeAuthCache);
  const box = await makeTmpBox({ git: true });
  t.teardown(() => box.cleanup());
  const { signal } = new AbortController();
  const backend = { ...createFakeChatBackend(), requiresClaudeAuth: true };

  const loggedOut = createFakeClaudeCli({ loggedIn: false });
  await prewarmBackend({ boxRoot: box.root, backend, baseOptions: {}, signal, claudeCli: loggedOut });
  // A missing login is not remembered, so the send still finds it and says so.
  await t.checkThrows(() => checkClaudeAuth({ boxRoot: box.root, claudeCli: loggedOut }), "ClaudeAuthError: Claude Code is not logged in«»");

  await prewarmBackend({ boxRoot: box.root, backend, baseOptions: {}, signal, claudeCli: createFakeClaudeCli({ loggedIn: true }) });
  // Only a cached answer passes here: this CLI would say no.
  await t.check(checkClaudeAuth({ boxRoot: box.root, claudeCli: loggedOut }), undefined);
});
