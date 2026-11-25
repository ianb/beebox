// # The work hold
//
// `decideWorkHold` is the rule an idle stop asks before it kills a box server
// that looks idle by HTTP (`src/webapp/server/work-hold.ts`). Each kind of
// work holds on its own; nothing else does.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { decideWorkHold, type WorkSignals } from "../../../src/webapp/server/work-hold.js";
import { makeTestServer } from "../../helpers/test-route-server.js";

const quiet: WorkSignals = { busyChats: 0, workingChats: 0, backup: false, wakeups: 0 };

void test("each kind of work holds on its own; quiet does not", async (t) => {
  t.check(decideWorkHold(quiet), { held: false, reasons: [], unanswered: [] });
  t.check(decideWorkHold({ ...quiet, busyChats: 1 }).reasons, ["chat-turn"]);
  t.check(decideWorkHold({ ...quiet, workingChats: 2 }).reasons, ["background-task"]);
  t.check(decideWorkHold({ ...quiet, backup: true }).reasons, ["backup"]);
  t.check(decideWorkHold({ ...quiet, wakeups: 1 }).reasons, ["wakeup"]);
  t.check(decideWorkHold({ busyChats: 1, workingChats: 1, backup: true, wakeups: 1 }), {
    held: true,
    reasons: ["chat-turn", "background-task", "backup", "wakeup"],
    unanswered: [],
  });
});

// The route answers the router's probe key and nothing weaker: no credential,
// or the wrong key, is refused. An idle test box is not held.
void test("GET /healthz/work needs the probe key", async (t) => {
  process.env.BBX_WORK_PROBE_KEY = "test-probe-key";
  const server = await makeTestServer();
  t.teardown(async () => {
    delete process.env.BBX_WORK_PROBE_KEY;
    await server.cleanup();
  });
  const ask = async (headers: Record<string, string>) => {
    const response = await server.rootRequest({ method: "GET", url: "/healthz/work", headers });
    return { status: response.statusCode, body: response.body };
  };
  t.check(await ask({}), { status: 401, body: { status: "unauthorized" } });
  t.check((await ask({ authorization: "Bearer wrong-key-value" })).status, 401);
  t.check(await ask({ authorization: "Bearer test-probe-key" }), {
    status: 200,
    body: { held: false, reasons: [], unanswered: [] },
  });
});
