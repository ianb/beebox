// # A chat holds the replying lock only while it works
//
// `bbx tick` holds schedules for a chat that is replying. The agent process
// stays open for minutes after a reply, and it holds the other lock.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { eventually } from "@ianbicking/tap-check/check";
import assert from "node:assert/strict";
import { once } from "node:events";
import { ChatSession } from "../../../../../src/core/chat/session/run/core.js";
import { loadActiveChats, loadReplyingChats } from "../../../../../src/core/schedule/chat-locks.js";
import { createFakeChatBackend } from "../../../../../src/services/claude-chat/core.js";
import { makeTmpBox } from "../../../../helpers/test-helpers.js";

void test("the lock follows the reply and its background tasks, and not the open process", async (t) => {
  const box = await makeTmpBox({ git: true });
  t.teardown(() => box.cleanup());
  const backend = createFakeChatBackend();
  const session = new ChatSession(box.root, { backend, sessionFile: null, initialSessionId: "s1" });
  const locks = async () => ({ open: (await loadActiveChats(box.root)).size, replying: (await loadReplyingChats(box.root)).size });
  t.check(await locks(), { open: 0, replying: 0 });

  await session.send("hello");
  t.check(await locks(), { open: 1, replying: 1 });
  const run = backend.lastRun();
  assert.ok(run);

  // The reply ends with a background task live, and then the task ends.
  run.emitBackgroundTasks(["npm test"]);
  const done = once(session, "done");
  run.emitResult();
  await done;
  t.check(await locks(), { open: 1, replying: 1 });
  run.emitBackgroundTasks([]);
  await eventually(async () => (await locks()).replying === 0, { label: "the reply lock is given back" });
  t.check(await locks(), { open: 1, replying: 0 });

  // The next reply takes it again, and stopping the chat gives both back.
  await session.send("again");
  t.check(await locks(), { open: 1, replying: 1 });
  const closed = once(session, "close");
  session.stop();
  await closed;
  await eventually(async () => (await locks()).replying === 0, { label: "the stopped chat gives the lock back" });
  t.check(await locks(), { open: 0, replying: 0 });
});

void test("a process that ended its reply but is still closing keeps the lock until it is gone", async (t) => {
  const box = await makeTmpBox({ git: true });
  t.teardown(() => box.cleanup());
  const backend = createFakeChatBackend();
  const session = new ChatSession(box.root, { backend, sessionFile: null, initialSessionId: "s1" });
  session.on("error", () => {});
  await session.send("hello");
  const run = backend.lastRun();
  assert.ok(run);
  // The run reads closed before its last result, as a stopped Codex process does.
  const replying = async () => [...(await loadReplyingChats(box.root)).values()].map((lock) => lock.sessionId);
  const atResult = once(session, "done").then(replying);
  const closed = once(session, "close");
  run.emitLoss("stopped");
  t.check(await atResult, ["s1"]);
  await closed;
  await eventually(async () => (await loadReplyingChats(box.root)).size === 0, { label: "the closed chat gives the lock back" });
  t.check(await replying(), []);
});
