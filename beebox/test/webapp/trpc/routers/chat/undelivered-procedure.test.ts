// # chat.discardUndelivered
//
// `plan:chat-not-delivered`, Track 1: the person removes a message the
// box dropped before the agent got it. The procedure answers NOT_FOUND unless
// an undelivered marker exists, so it cannot hide a delivered message.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, eventually, isoDate } from "@ianbicking/tap-check/check";
import { TRPCError } from "@trpc/server";
import { createEventBus } from "../../../../../src/core/event-bus/core.js";
import { appRouter } from "../../../../../src/webapp/trpc/routers.js";
import { trpcContext } from "../../../../helpers/trpc-context.js";
import { makeTmpBox } from "../../../../helpers/test-helpers.js";
import { makeTestServer } from "../../../../helpers/test-route-server.js";
import { plainTestPrompt } from "../../../../helpers/chat-session-spawner-helpers.js";
import { createFakeChatBackend } from "../../../../../src/services/claude-chat/core.js";
import { getChatRuntime, setChatRuntime } from "../../../../../src/webapp/chat-runtime.js";
import { ChatSessionRegistry } from "../../../../../src/core/chat/session/registry/core.js";

void test("discard records a marker for an undelivered message and refuses any other", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const eventBus = createEventBus(box.root);
  t.teardown(() => { eventBus.close(); });
  eventBus.emit("chat-user-message-undelivered", { sessionId: "s1", messageId: "m-oat", timestamp: "2026-10-27T09:00:00.000Z" });
  const caller = appRouter.createCaller(trpcContext({ boxRoot: box.root, eventBus }));

  t.check(await caller.chat.discardUndelivered({ sessionId: "s1", messageId: "m-oat" }), { ok: true });
  // "m-eggs" has no undelivered marker: the agent may have received it.
  const refusal = await caller.chat.discardUndelivered({ sessionId: "s1", messageId: "m-eggs" }).then(
    () => "accepted",
    (error: unknown) => (error instanceof TRPCError ? `${error.code}: ${error.message}` : "other"),
  );
  t.check(refusal, "NOT_FOUND: This message is not marked as undelivered");
  t.check(eventBus.readRecent({ event: "chat-user-message-discarded", limit: 10 }).map((e) => e.data), [
    { sessionId: "s1", messageId: "m-oat", timestamp: isoDate() }, // stamped with the real clock
  ]);
});

// # chat.adoptUndelivered
//
// The sequence of
// `issues/closed/bugs/2026-11-13-accepted-first-message-invisible-after-restart.md`:
// a coined chat's first message is accepted, and the box restarts before the
// engine writes a transcript (the fake backend writes none). A new registry
// stands in for the restarted process. While the first chat is live nothing
// moves; after the restart the message moves to the new chat, `chat.bootstrap`
// there still has it on a reload, and a discard removes it for good.
const LOST = "11111111-1111-4111-8111-111111111111";
const NEW_CHAT = "22222222-2222-4222-8222-222222222222";
const TAIL = { mode: "tail", tail: 200, minRealUserMessages: 2 } as const;

void test("a first message lost to a restart moves to the replacement chat and stays until discarded", async (t) => {
  const backend = createFakeChatBackend();
  const server = await makeTestServer({ chatBackend: backend });
  t.teardown(() => server.cleanup());
  const { chat } = appRouter.createCaller(trpcContext({ boxRoot: server.boxRoot, eventBus: server.eventBus }));
  const before = getChatRuntime(server.boxRoot);
  if (before === undefined) throw new Error("no chat runtime");
  await chat.reserveSession({ sessionId: LOST, contextDir: "", engine: "claude" });
  const sent = await server.request({ method: "POST", url: "/api/chat/send",
    payload: { session: LOST, message: "<typed>add oat milk</typed>", messageId: "m-oat" } });
  const whileLive = await chat.adoptUndelivered({ from: LOST, to: NEW_CHAT });
  await eventually(() => backend.runs.length > 0 && before.registry.getReservation(LOST) === null, { label: "run started", timeoutMs: 120_000 });
  const whileRunning = await chat.adoptUndelivered({ from: LOST, to: NEW_CHAT });

  await before.registry.shutdown();
  const registry = new ChatSessionRegistry(server.boxRoot, { backend: createFakeChatBackend(), buildSessionOptions: () => ({ systemPrompt: plainTestPrompt }) });
  t.teardown(() => registry.shutdown());
  setChatRuntime(server.boxRoot, { ...before, registry });

  await chat.reserveSession({ sessionId: NEW_CHAT, contextDir: "", engine: "claude" });
  const lost = [{ uuid: any(String), type: "user" as const, timestamp: isoDate(), content: [{ type: "text" as const, text: "<typed>add oat milk</typed>" }],
    messageId: "m-oat", undelivered: true as const, reconcileKnownUuids: [] }];
  t.check({ status: sent.statusCode, whileLive, whileRunning, adopted: await chat.adoptUndelivered({ from: LOST, to: NEW_CHAT }) }, {
    status: 200, whileLive: { pending: [] }, whileRunning: { pending: [] }, adopted: { pending: lost },
  });
  const reload = async () => { const { kind, pending } = await chat.bootstrap({ session: NEW_CHAT, slice: TAIL }); return { kind, pending }; };
  const reloaded = await reload();
  await chat.discardUndelivered({ sessionId: NEW_CHAT, messageId: "m-oat" });
  t.check({ reloaded, discarded: await reload(), again: await chat.adoptUndelivered({ from: LOST, to: NEW_CHAT }) }, {
    reloaded: { kind: "resumable", pending: lost }, discarded: { kind: "resumable", pending: [] }, again: { pending: [] },
  });
});
