// # A Codex chat acks before its cold start
//
// `POST /api/chat/send` answers once the session admits the message and it is
// recorded; the engine starts after (`plan:emission-model`, Track A, and
// `test/webapp/routes/chat.send-fast-ack.test.ts` for the generic rule). This
// file holds the rule to the Codex backend's run start, which installs the
// plugin and starts an app-server after admission.
//
// A send into an existing Codex chat also reads its thread BEFORE admission,
// to check the chat still exists, and that read runs the same plugin check.
// Its cost is held by the exact `codex plugin list` arguments in
// `test/core/agent/ensure-codex-plugin.test.ts`, not by this file. A send to
// a chat of another engine reads no Codex thread
// (`test/webapp/routes/chat/send-target.codex-enabled-box.test.ts`).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { eventually } from "@ianbicking/tap-check/check";
import { makeTestServer } from "../../../helpers/test-route-server.js";
import { bodyField } from "../../../helpers/test-helpers.js";
import { getTurnBuffer } from "../../../../src/core/chat/turn-buffer.js";
import { createCodexAppChatBackend } from "../../../../src/services/codex-app-server/chat/backend.js";
import { fakeConnector } from "./fake-connection.js";
import { defaultAnswers, PARENT } from "./harness.js";
import { threadStatus, turnCompleted } from "./frames.js";

// ## A Codex chat acks before its plugin install and app-server start
//
// The Codex backend's run start installs the Bee Box plugin and starts a
// `codex app-server` before the first turn. Both happen after admission, so
// the send acks while the install is still parked and no app-server has been
// asked for yet:
void test("A Codex chat acks before its plugin install and app-server start", async (t) => {
  let finishInstall = (): void => {};
  const install = new Promise<void>((resolve) => { finishInstall = resolve; });
  let installAsked = 0;
  const { connect, connections } = fakeConnector(defaultAnswers());
  const backend = createCodexAppChatBackend({ connect, ensurePlugin: () => { installAsked += 1; return install; } });
  const ctx = await makeTestServer({ chatBackend: backend });
  t.teardown(async () => {
    finishInstall();
    await ctx.cleanup();
  });

  const res = await ctx.request({
    method: "POST",
    url: "/api/chat/send",
    payload: { session: "new", message: "wake up", messageId: "ack-codex" },
  });
  const turn = getTurnBuffer(String(bodyField(res.body, "turnId")));
  await eventually(() => installAsked > 0);

  t.check(
    `${res.statusCode} | turn=${typeof bodyField(res.body, "turnId")} | live=${turn !== undefined && !turn.complete} | installAsked=${installAsked} | appServers=${connections.length}`,
    "200 | turn=string | live=true | installAsked=1 | appServers=0",
  );

  // Once the install finishes, the run reaches its app-server on the turn the
  // client already holds.

  finishInstall();
  await eventually(() => connections.length > 0);
  t.check(`appServers=${connections.length} | errored=${turn?.errored ?? null}`, "appServers=1 | errored=null");

  // Finish the turn so the server can shut down without waiting on it.
  const [appServer] = connections;
  await appServer?.requested("turn/start");
  for (const frame of [threadStatus(PARENT, "idle"), turnCompleted(PARENT, { id: "turn-1", rootTurnId: "turn-1", status: "completed" })]) {
    appServer?.emit(frame.method, frame.params);
  }
  await eventually(() => turn?.complete === true);
});
