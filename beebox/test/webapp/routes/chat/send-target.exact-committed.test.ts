// # Exact sends admit a committed assignment, not transcript enumeration
//
// A fresh chat is promoted into the registry the moment its id is assigned,
// before its start record (history, husk) is written, so a lookup by the id
// finds the streaming session (`registry/core.ts` `makeOnAssigned`). The exact
// target is admissible from then on, even though engine history has not
// appeared. Deletion still wins over that live entry.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { once } from "node:events";
import { ChatSessionRegistry } from "../../../../src/core/chat/session/registry/core.js";
import { createFakeChatBackend } from "../../../../src/services/claude-chat/core.js";
import { assertExactSessionTarget } from "../../../../src/webapp/routes/chat/send-target.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";
import { plainTestPrompt } from "../../../helpers/chat-session-spawner-helpers.js";

void test("line 16", async (t) => {
  t.teardown(async () => {
    try {
      await registry.shutdown();
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  const backend = createFakeChatBackend();
  const registry = new ChatSessionRegistry(box.root, { backend, buildSessionOptions: () => ({ systemPrompt: plainTestPrompt, skipBootstrap: true }) });
  const ctx = { boxRoot: box.root, registry };
  const session = registry.createNew({ engine: "codex" });
  const id = "55555555-5555-4555-8555-555555555555";
  let earlyCheck: Promise<string> | undefined;
  session.on("message", (message) => {
    if (message.session_id === id && earlyCheck === undefined) {
      earlyCheck = assertExactSessionTarget(ctx, id).then(() => "accepted", (error: Error) => error.name);
    }
  });
  await session.send("hi");
  const committed = once(registry, "session-assigned");
  backend.lastRun()?.emitSessionInit(id);
  await committed;
  // Seen from the init frame itself: already promoted, so already admitted.
  t.check(await earlyCheck, "accepted");

  t.check(await assertExactSessionTarget(ctx, id), undefined);

  registry.deletion.begin(id);
  await t.checkThrows(async () => (await assertExactSessionTarget(ctx, id)), "UnavailableChatSessionError");

  registry.deletion.cancel(id);
  await t.checkThrows(async () => (await assertExactSessionTarget(ctx, "unknown-id")), "ExactSessionTargetError");
});
