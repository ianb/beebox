// # The server's chat bootstrap reaches every chat run
//
// The server takes the chat run's pre-start step as `chatBootstrap` and hands it
// down: server options → box scope → chat routes → session registry → session →
// `openChatRun` (plan:chat-docs-bootstrap-injection). Production passes the docs
// generator from `server-production.ts`; a hop that drops it would leave every
// chat running on stale docs with nothing to say so.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { eventually } from "@ianbicking/tap-check/check";
import { makeTestServer } from "../../helpers/test-route-server.js";
import { createFakeChatBackend } from "../../../src/services/claude-chat/core.js";

void test("A chat send runs the server's bootstrap once, with the box root, before the engine starts", async (t) => {
  const backend = createFakeChatBackend();
  const calls: string[] = [];
  const ctx = await makeTestServer({
    chatBackend: backend,
    chatBootstrap: async (boxRoot) => {
      calls.push(`bootstrap ${boxRoot === ctx.boxRoot ? "<box>" : boxRoot} | runs=${String(backend.runs.length)}`);
    },
  });
  t.teardown(async () => {
    await ctx.cleanup();
  });

  const res = await ctx.request({
    method: "POST",
    url: "/api/chat/send",
    payload: { session: "new", message: "hello", messageId: "bootstrap-1" },
  });
  await eventually(() => backend.runs.length > 0, { label: "the engine run starts" });

  t.check({ status: res.statusCode, calls }, { status: 200, calls: ["bootstrap <box> | runs=0"] });
});
