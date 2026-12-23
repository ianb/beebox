// # Feature seeds across a reserved chat
//
// A Claude chat gets a client-coined id before its first message. Reserving that
// id captures the landmark's feature seeds, but does not write chat history yet.
// The feature read used by a page reload must therefore consult the reservation:
// disk alone has no row and would reset the UI to the registry default (`off`).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import type { TrpcContext } from "../../../../src/webapp/trpc/context.js";
import { appRouter } from "../../../../src/webapp/trpc/routers.js";
import { makeTestServer, type TestServer } from "../../../helpers/test-route-server.js";
import { trpcContext } from "../../../helpers/trpc-context.js";
import { appendHistory, getFeaturesForSession, updateFeaturesForSession } from "../../../../src/core/chat/session/history.js";
import { createFakeChatBackend } from "../../../../src/services/claude-chat/core.js";
import { getChatRuntime } from "../../../../src/webapp/chat-runtime.js";

async function waitFor(condition: () => boolean | Promise<boolean>): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    if (await condition()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error("condition did not become true");
}

function caller(server: TestServer) {
  const ctx: TrpcContext = trpcContext({
    boxRoot: server.boxRoot,
    eventBus: server.eventBus,
    isAuthenticatedOwner: true,
  });
  return appRouter.createCaller(ctx);
}

// ## Landmark seed on a reserved chat
//
// The root landmark seeds prose `off`. The page immediately receives a
// reserved id; reading that id must still report the seeded value.
void test("The root landmark seeds prose off.", async (t) => {
  t.teardown(async () => {
    try {
      await server.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const backend = createFakeChatBackend();
  const realStart = backend.start.bind(backend);
  const runStarted = new Promise<void>((resolve) => {
    backend.start = (opts) => { const run = realStart(opts); resolve(); return run; };
  });
  const server = await makeTestServer({ chatBackend: backend });
  const api = caller(server);
  await server.seed(
    "_content/Box.landmark.card",
    "---\nnavigation:\n  label: Box\n  chat-app:\n    prose: off\n---\n",
  );

  const inherited = "11111111-1111-4111-8111-111111111111";
  await api.chat.reserveSession({ sessionId: inherited, contextDir: "", engine: "claude" });
  t.check(await api.chat.features({ session: inherited }), { features: { prose: "off", strip: "none" } });

  // An explicit per-chat `on` overrides the seeded `off` and survives the same
  // reload read even though the chat has not started and still has no history row.

  await api.chat.setFeature({ session: inherited, feature: "prose", value: "on" });
  t.check(await api.chat.features({ session: inherited }), { features: { prose: "on", strip: "none" } });
  t.check(await getFeaturesForSession(server.boxRoot, inherited), null);

  // ## Another new chat gets the landmark's seed
  //
  // The first chat keeps its own choice.

  const proseOff = "22222222-2222-4222-8222-222222222222";
  await api.chat.reserveSession({ sessionId: proseOff, contextDir: "", engine: "claude" });
  t.check(await api.chat.features({ session: inherited }), { features: { prose: "on", strip: "none" } });
  t.check(await api.chat.features({ session: proseOff }), { features: { prose: "off", strip: "none" } });

  // Once that reserved chat starts, later toggles leave the reservation path and
  // persist to history. The now-released reservation must not keep swallowing
  // updates into its orphaned in-memory record.

  const accepted = await server.request({
    method: "POST",
    url: "/api/chat/send",
    payload: { session: proseOff, message: "hello", messageId: "seed-start" },
  });
  // The run starts behind a bootstrap git commit whose time depends on host
  // load (over 10s on 2026-10-11), so wait for the backend to start, then
  // give only the history write that follows it the deadline.
  await runStarted;
  await waitFor(async () =>
    getChatRuntime(server.boxRoot)?.registry.getReservation(proseOff) === null
      && (await getFeaturesForSession(server.boxRoot, proseOff))?.prose === "off"
  );
  await api.chat.setFeature({ session: proseOff, feature: "prose", value: "on" });
  t.check(accepted.statusCode, 200);
  t.check(await api.chat.features({ session: proseOff }), { features: { prose: "on", strip: "none" } });
  t.check(await getFeaturesForSession(server.boxRoot, proseOff), { prose: "on" });

  // ## Persisted state outranks an unloaded live session
  //
  // An existing chat can acquire a live registry entry through another control
  // before its feature store has loaded. That empty in-memory store must not mask
  // the persisted value on reload.

  const started = "33333333-3333-4333-8333-333333333333";
  await appendHistory(server.boxRoot, { sessionId: started, engine: "claude" });
  await updateFeaturesForSession(server.boxRoot, {
    sessionId: started,
    updates: { prose: "off" },
    engine: "claude",
  });
  await api.chat.setModel({ session: started, model: "claude-sonnet-5-6" });
  t.check(await api.chat.features({ session: started }), { features: { prose: "off", strip: "none" } });
});
