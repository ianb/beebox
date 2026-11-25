// # The hub's `/healthz/work` relay route
//
// The dev router asks the hub this before it stops a worktree
// (`src/hub/server/health-routes.ts`). Only a provider that relays work holds
// (the lazy supervisor) gets the route, and only the router's probe key opens it.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import Fastify from "fastify";
import { staticEndpointProvider } from "../../../src/hub/endpoints.js";
import { registerHealthRoutes } from "../../../src/hub/server/health-routes.js";

void test("the relay route needs the probe key and a relaying provider", async (t) => {
  process.env.BBX_WORK_PROBE_KEY = "probe-key";
  const relaying = Fastify();
  registerHealthRoutes(relaying, {
    endpoints: { ...staticEndpointProvider([]), relayWorkHold: () => Promise.resolve({ held: true, reasons: ["test1: chat-turn"], unanswered: [] }) },
    getHealth: () => ({ status: "ok", boxes: [] }),
  });
  const plain = Fastify();
  registerHealthRoutes(plain, { endpoints: staticEndpointProvider([]), getHealth: () => ({ status: "ok", boxes: [] }) });
  t.teardown(async () => {
    delete process.env.BBX_WORK_PROBE_KEY;
    await relaying.close();
    await plain.close();
  });
  const ask = async (app: typeof plain, headers: Record<string, string>) => {
    const response = await app.inject({ method: "GET", url: "/healthz/work", headers });
    return { status: response.statusCode, body: response.body };
  };
  t.check(await ask(relaying, {}), { status: 401, body: "{\"status\":\"unauthorized\"}" });
  t.check(await ask(relaying, { authorization: "Bearer probe-key" }), {
    status: 200,
    body: "{\"held\":true,\"reasons\":[\"test1: chat-turn\"],\"unanswered\":[]}",
  });
  // Production's socket provider relays nothing, so it has no such route.
  t.check((await ask(plain, { authorization: "Bearer probe-key" })).status, 404);
});
