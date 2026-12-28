// # A new Codex chat's first message, lost to a restart
//
// Codex names its own threads, so a new chat's first message is accepted with
// no session. The page that sent it asks about it by message id after a reload
// (`issues/closed/bugs/2026-11-13-accepted-first-message-invisible-after-restart.md`,
// the case it left open). It is marked undelivered only on proof: accepted
// before this process held any run, and in no thread.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { createEventBus, type EventBus } from "../../../../src/core/event-bus/core.js";
import { readAcceptedMessages } from "../../../../src/core/chat/session/accepted-messages.js";
import { adoptUndelivered, discardUndelivered } from "../../../../src/core/chat/session/undelivered.js";
import { markLostStart, undeliveredOfStart } from "../../../../src/core/chat/session/undelivered-start.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";
import { installFakeCodexHistory, type FakeThread } from "../../../helpers/fake-codex-history.js";

const ACCEPTED_AT = "2026-10-27T09:00:00.500Z";
const RESTARTED = Date.parse("2026-10-27T09:00:10.000Z");
const LATER = new Date("2026-10-27T10:00:00.000Z");
const MESSAGE = "<typed>what is this? [image#1]\nand this</typed>";
const rosa = { email: "rosa@example.com", name: "Rosa Okafor" };

interface Case {
  threads: FakeThread[] | "unreachable";
  runsSince?: number;
  viewerEmail?: string;
  /** The box recorded this thread's id after it accepted the message; `finished`, a turn ended in it too. */
  assigned?: { id: string; finished: boolean };
}

async function boxBus(t: Test): Promise<{ root: string; bus: EventBus }> {
  const box = await makeTmpBox({ git: "none" });
  t.teardown(() => box.cleanup());
  const bus = createEventBus(box.root);
  t.teardown(() => { bus.close(); });
  return { root: box.root, bus };
}

async function outcome(t: Test, { threads, runsSince, viewerEmail, assigned }: Case): Promise<string> {
  const { root, bus } = await boxBus(t);
  const restore = installFakeCodexHistory(root, threads === "unreachable" ? [] : threads);
  if (threads === "unreachable") process.env["BBX_CODEX_BINARY"] = `${root}/no-such-codex`;
  bus.emit("chat-user-message", { sessionId: null, message: MESSAGE, user: rosa, timestamp: ACCEPTED_AT, messageId: "m-photo" });
  if (assigned !== undefined) bus.emit("chat-session-assigned", { sessionId: assigned.id });
  if (assigned?.finished === true) bus.emit("chat-complete", { sessionId: assigned.id, timestamp: ACCEPTED_AT });
  try {
    await markLostStart(root, { eventBus: bus, messageId: "m-photo", contextDir: "", engine: "codex", viewerEmail: viewerEmail ?? rosa.email, runsSince: runsSince ?? RESTARTED, now: LATER });
  } catch (_error) {
    return "threw";
  } finally {
    restore();
  }
  return undeliveredOfStart(bus, "m-photo").has("m-photo") ? "undelivered" : "unmarked";
}

// The thread's copy has the turn's context before the message, and no image
// token: Codex got the image itself, and the text around it in two parts.
const holding: FakeThread = { id: "t1", updatedAt: new Date("2026-10-27T09:00:00.000Z"), text: "<chat-app/>\n<typed>what is this? \n\nand this</typed>" };
const other: FakeThread = { ...holding, text: "<typed>add oat milk</typed>" };

void test("a first message is marked only when no run and no thread can have it", async (t) => {
  t.check({
    lost: await outcome(t, { threads: [] }),
    anotherChatOnly: await outcome(t, { threads: [other] }),
    // The id came, and the restart hit before Codex wrote the message (seen with
    // codex-cli 0.178.0: such a thread reads back with no turns, unlisted).
    threadWithoutIt: await outcome(t, { threads: [{ ...holding, text: null, listed: false }], assigned: { id: "t1", finished: false } }),
    // A run of this process may still be starting with it.
    stillStarting: await outcome(t, { threads: [], runsSince: Date.parse(ACCEPTED_AT) }),
    // In a thread whose id the box never recorded, and in one the index lacks.
    inThread: await outcome(t, { threads: [holding] }),
    inUnlistedThread: await outcome(t, { threads: [{ ...holding, listed: false }], assigned: { id: "t1", finished: false } }),
    // Its chat answered and was then deleted.
    deletedChat: await outcome(t, { threads: [], assigned: { id: "t1", finished: true } }),
    anotherPerson: await outcome(t, { threads: [], viewerEmail: "tomas@example.com" }),
    codexUnreachable: await outcome(t, { threads: "unreachable" }),
  }, {
    lost: "undelivered", anotherChatOnly: "undelivered", threadWithoutIt: "undelivered",
    stillStarting: "unmarked", inThread: "unmarked", inUnlistedThread: "unmarked", deletedChat: "unmarked",
    anotherPerson: "unmarked", codexUnreachable: "threw",
  });
});

// ## Each new chat shows its own message
//
// Two unassigned messages of one person are two chats. Messages that moved
// together out of a replaced chat ("gone") stay together, and one that moves on
// to a chat with a session leaves.
void test("a new chat holds its own message, or those moved out of the chat it replaced", async (t) => {
  const { bus } = await boxBus(t);
  for (const [messageId, sessionId] of [["m-a", null], ["m-b", null], ["m-c", "gone"], ["m-d", "gone"]] as const) {
    bus.emit("chat-user-message", { sessionId, message: messageId, user: rosa, timestamp: ACCEPTED_AT, messageId });
  }
  const shown = (first: string, viewerEmail: string) => readAcceptedMessages(bus, {
    sessionId: null, messageIds: undeliveredOfStart(bus, first), now: LATER, viewerEmail, history: [],
  }).map((message) => message.messageId);
  for (const messageId of ["m-a", "m-b"]) bus.emit("chat-user-message-undelivered", { sessionId: null, messageId, timestamp: ACCEPTED_AT });
  const moved = adoptUndelivered(bus, { from: "gone", to: null, viewerEmail: rosa.email, now: LATER });
  const each = { a: shown("m-a", rosa.email), c: shown("m-c", rosa.email), forTomas: shown("m-c", "tomas@example.com") };
  discardUndelivered(bus, { sessionId: null, messageId: "m-c", now: LATER });
  const afterDiscard = shown("m-c", rosa.email);
  adoptUndelivered(bus, { from: "gone", to: "s2", viewerEmail: rosa.email, now: LATER });
  t.check({ moved, ...each, afterDiscard, movedOn: shown("m-c", rosa.email) }, {
    moved: ["m-c", "m-d"], a: ["m-a"], c: ["m-c", "m-d"], forTomas: [], afterDiscard: ["m-d"], movedOn: [],
  });
});
