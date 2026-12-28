// # A new chat's undelivered first message survives a reload
//
// A chat whose engine names its own session has only the tab's start record to
// find its first message by. A reloaded page asks the box about it; an
// undelivered one is shown, and the chat may be started again, which an
// accepted first send otherwise forbids. The real chat machine and pool run;
// only the network actors are replaced.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { createActor, fromPromise, fromCallback, type CallbackActorLogic, type EventObject } from "xstate";
import { chatMachine } from "../../../../src/machines/chatMachine/machine.js";
import type { ChatInitialLoad, ChatMachineInput } from "../../../../src/machines/chat-types.js";
import type { SessionEntry, PendingSessionEntry } from "../../../../src/api.js";
import type { ConversationTarget } from "../../../../../shared/chat-composer-binding.js";
import type { streamActor } from "../../../../src/machines/chatMachine/chat-actors.js";
import { ConversationControllerPool, type ChatController } from "../../../../src/components/chat/conversation/controller-pool/pool.js";
import type { FetchStartUndelivered } from "../../../../src/components/chat/conversation/controller-pool/undelivered-start.js";
import { StartRecords } from "../../../../src/components/chat/conversation/controller-pool/start-records.js";
import { settleReceipt } from "../../../../src/input/targets/receipts.js";

type StreamInput = typeof streamActor extends CallbackActorLogic<EventObject, infer Input, EventObject> ? Input : never;
interface Loaded { entries: SessionEntry[]; total: number; sessionId: string | null; running: boolean; busy: boolean }
const EMPTY: Loaded = { entries: [], total: 0, sessionId: null, running: false, busy: false };
const tick = () => new Promise((resolve) => { setTimeout(resolve, 0); });
const start: ConversationTarget = { kind: "start", clientConversationId: "page-1", contextDir: "notes", engine: "codex" };
const lost: PendingSessionEntry = { uuid: "accepted-1", type: "user", timestamp: "2026-10-27T09:00:00.000Z",
  content: [{ type: "text", text: "<typed>add oat milk</typed>" }], messageId: "m-oat", undelivered: true, reconcileKnownUuids: [] };

/** One tab: its storage outlives each page (`load`), and `box` is what the box answers. */
function tab(box: { pending: PendingSessionEntry[] }) {
  const values = new Map<string, string>();
  const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
  const asked: Array<Parameters<FetchStartUndelivered>[0]> = [];
  const posted: string[] = [];
  const createController = (input: ChatMachineInput) => createActor(chatMachine.provide({ actors: {
    fetchInitial: fromPromise(async () => ({ ...EMPTY,
      pending: input.initial?.status === "loaded" ? input.initial.pending : [] })),
    fetchHistory: fromPromise(async () => EMPTY),
    stream: fromCallback<EventObject, StreamInput>(({ input: sent }) => {
      posted.push(sent.messageId);
      settleReceipt({ disposition: "sent", emissionId: sent.messageId, deduplicated: false });
    }),
  } }), { input });
  const load = async (initial?: ChatInitialLoad) => {
    const pool = new ConversationControllerPool("test1", { storage, createController, getApiBase: () => "/test1/api",
      fetchStartUndelivered: async (question) => { asked.push(question); return box.pending; } });
    const actor = pool.select(start, { sessionInput: "new", initial });
    await tick();
    return { pool, actor };
  };
  const send = async (pool: ConversationControllerPool, messageId: string) => {
    const captured = pool.capture({ boxSlug: "test1", target: start, attention: { surface: "chat", transcript: "visible" } });
    captured.send({ type: "SEND", messageId, message: "<typed>add oat milk</typed>" });
    await captured.finished();
  };
  const record = (pool: ConversationControllerPool) => {
    const saved = new StartRecords(storage, pool.storageScope).get("page-1");
    return saved === undefined ? null : `${saved.state} ${saved.firstEmissionId}`;
  };
  return { asked, posted, load, send, record };
}
const shown = (actor: ChatController) => actor.getSnapshot().context.messages.map((message) => ({ id: message.messageId, undelivered: message.undelivered }));

void test("a reloaded page shows its lost first message and can send it again once", async (t) => {
  const box: { pending: PendingSessionEntry[] } = { pending: [] };
  const page = tab(box);
  const first = await page.load();
  await page.send(first.pool, "m-oat");
  first.pool.suspend();

  // The box does not know it is lost (it may still be starting): nothing shows, nothing changes.
  const waiting = await page.load();
  const whileStarting = { shown: shown(waiting.actor), record: page.record(waiting.pool) };
  waiting.pool.suspend();

  box.pending = [lost];
  const reloaded = await page.load();
  const afterRestart = { shown: shown(reloaded.actor), record: page.record(reloaded.pool) };
  await page.send(reloaded.pool, "m-oat-again");
  const resent = page.record(reloaded.pool);
  reloaded.pool.suspend();
  t.check({ whileStarting, afterRestart, resent, posted: page.posted, asked: page.asked }, {
    whileStarting: { shown: [], record: "accepted m-oat" },
    afterRestart: { shown: [{ id: "m-oat", undelivered: true }], record: "prepared m-oat" },
    resent: "accepted m-oat-again",
    posted: ["m-oat", "m-oat-again"],
    asked: [{ messageId: "m-oat", contextDir: "notes", engine: "codex" }, { messageId: "m-oat", contextDir: "notes", engine: "codex" }],
  });
});

// The replacement for a missing chat mounts with the message already loaded
// (`resolve-conversation.ts`). Its id goes in the start record, so a reload asks for it.
void test("a message given by the replaced chat is found again after a reload", async (t) => {
  const page = tab({ pending: [lost] });
  const first = await page.load({ status: "loaded", entries: [], total: 0, sessionId: null, running: false, busy: false, pending: [lost] });
  const given = { shown: shown(first.actor), record: page.record(first.pool), asked: page.asked.length };
  first.pool.suspend();
  const reloaded = await page.load();
  const again = shown(reloaded.actor);
  await page.send(reloaded.pool, "m-other");
  reloaded.pool.suspend();
  t.check({ given, again, posted: page.posted }, {
    given: { shown: [{ id: "m-oat", undelivered: true }], record: "prepared m-oat", asked: 0 },
    again: [{ id: "m-oat", undelivered: true }],
    posted: ["m-other"],
  });
});
