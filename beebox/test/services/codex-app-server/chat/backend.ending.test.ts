// # Codex chat over app-server: how a run ends
//
// Loss of the connection and a failed startup are terminal for a run
// (plan:codex-chat-app-server, Track 3): the run reads closed before anything
// is published, at most one failure frame goes out, the process is reaped,
// and `messages` ends. No empty `task-level` is published first, so the
// session's close handler still sees the live tasks to stamp. `close` waits
// for the running turn; `abort` ends at once.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, str } from "@ianbicking/tap-check/check";
import { consoleLines } from "../../../helpers/console-lines.js";
import { defaultAnswers, PARENT, startChat, type ChatHarness } from "./harness.js";
import { spawnItem, turnCompleted, turnStarted } from "./frames.js";

const CHILD = "thr-child";

async function runningTurnWithChild(chat: ChatHarness): Promise<void> {
  chat.send("build it");
  await chat.connection.requested("turn/start");
  chat.emit(
    turnStarted(PARENT, { id: "turn-1", rootTurnId: "turn-1" }),
    spawnItem(PARENT, { turnId: "turn-1", id: "spawn-1", receivers: [CHILD], prompt: "Build" }),
  );
  await chat.waitForLines(5);
}

const STARTED = [
  "init thr-parent",
  "user build it",
  'assistant tool Agent {"action":"spawnAgent","status":"completed","thread_ids":["thr-child"],"prompt":"Build","agents":{"thr-child":{"status":"pendingInit","message":null}}}',
  'task started thr-child running "Build"',
  "level [thr-child]",
];

void test("Loss mid-turn reads closed, publishes one failure and ends with the level kept", async (t) => {
  const errors = consoleLines(t, "error");
  const chat = await startChat(t, {});
  await runningTurnWithChild(chat);
  chat.connection.lose("code=1 signal=null");
  await chat.ended;
  t.check(chat.lines, [
    ...STARTED,
    "result failed error=true phase=turn: Codex turn threw before completing: Codex app-server connection lost (code=1 signal=null)",
  ]);
  // The run already read closed when the failure frame was published.
  t.check(chat.closedAt.slice(STARTED.length), [true]);
  t.check(errors().map((entry) => entry.split("\n")[0]), [
    "[codex-app-chat] Codex chat app-server exited unexpectedly (thread thr-parent): code=1 signal=null stderr=",
    "[codex-chat] turn failure: Codex app-server connection lost (code=1 signal=null)",
  ]);
  // A send after the loss goes nowhere: the session starts a fresh run.
  chat.send("anyone there?");
  t.check(chat.connection.requests.map((r) => r.operation), ["initialize", "thread/start", "turn/start"]);
});

void test("Loss while only children run ends with no failure frame and the level kept", async (t) => {
  consoleLines(t, "error");
  const chat = await startChat(t, {});
  await runningTurnWithChild(chat);
  chat.emit(turnCompleted(PARENT, { id: "turn-1", rootTurnId: "turn-1", status: "completed" }));
  await chat.waitForLines(6);
  chat.connection.lose("code=null signal=SIGKILL");
  await chat.ended;
  t.check(chat.lines, [...STARTED, "result completed error=false"]);
});

// Unlike the SDK backend, a failed start does not leave a run that ignores
// sends: the process is reaped and `messages` ends, so the session's next
// send starts a fresh run that resumes the thread.
void test("A failed thread/resume publishes one session-start failure, reaps the process and ends", async (t) => {
  const errors = consoleLines(t, "error");
  const answers = defaultAnswers({ "thread/resume": () => ({ error: "thread not loaded" }) });
  const chat = await startChat(t, { answer: answers, resumeSessionId: "thr-old" });
  await chat.ended;
  t.check(chat.lines, [
    "result failed error=true phase=session-start: Could not start codex session: Codex app-server request failed (thread/resume): thread not loaded",
  ]);
  t.check({ closedAt: chat.closedAt, reaped: chat.connection.closedByOwner() }, { closedAt: [true], reaped: true });
  t.check(errors().map((entry) => entry.split("\n")[0]), [
    "[codex-chat] session-start failure: Codex app-server request failed (thread/resume): thread not loaded",
  ]);

  const fresh = await startChat(t, { box: chat.box, resumeSessionId: "thr-old" });
  fresh.send("hello again");
  await fresh.connection.requested("turn/start");
  fresh.emit(turnCompleted("thr-old", { id: "turn-1", rootTurnId: "turn-1", status: "completed" }));
  await fresh.waitForLines(3);
  t.check(fresh.lines, ["init thr-old", "user hello again", "result completed error=false"]);
});

// The turn may have reached Codex, so an unanswered `turn/start` abandons the
// connection rather than retrying on it.
void test("A turn/start timeout abandons the connection and fails the turn once", async (t) => {
  const errors = consoleLines(t, "error");
  const answers = defaultAnswers({ "turn/start": () => "hang" });
  const chat = await startChat(t, { answer: answers, turnStartTimeoutMs: 20 });
  chat.send("hello");
  await chat.ended;
  t.check(chat.lines, [
    "init thr-parent",
    "user hello",
    "result failed error=true phase=turn: Codex turn threw before completing: Codex app-server connection lost (abandoned: turn/start got no answer in 20 ms)",
  ]);
  t.check(errors().map((entry) => entry.split("\n")[0]), [
    "[codex-app-chat] Codex chat app-server exited unexpectedly (thread thr-parent): abandoned: turn/start got no answer in 20 ms stderr=",
    "[codex-chat] turn failure: Codex app-server connection lost (abandoned: turn/start got no answer in 20 ms)",
  ]);
});

// A consumed frame that does not parse is a protocol break, not a skipped line.
void test("An unreadable turn/completed ends the run with a failure naming the method", async (t) => {
  const errors = consoleLines(t, "error");
  const chat = await startChat(t, {});
  chat.send("hello");
  await chat.connection.requested("turn/start");
  chat.emit({ method: "turn/completed", params: { threadId: PARENT, turn: { id: "turn-1", status: "done" } } });
  await chat.ended;
  // The zod wording after our prefix belongs to the library.
  const unreadable = "Codex app-server sent an unreadable turn/completed notification: ";
  t.check(chat.lines.at(-1), str`result failed error=true phase=turn: Codex turn threw before completing: Codex app-server connection lost (abandoned: turn/completed: ${unreadable}${any(String)})`);
  t.check(errors().map((entry) => entry.split("\n")[0]), [
    str`[codex-app-chat] Abandoning the app-server connection of thread thr-parent: turn/completed: ${unreadable}${any(String)}`,
    str`[codex-app-chat] Codex chat app-server exited unexpectedly (thread thr-parent): abandoned: turn/completed: ${unreadable}${any(String)}`,
    str`[codex-chat] turn failure: Codex app-server connection lost (abandoned: turn/completed: ${unreadable}${any(String)})`,
  ]);
});

void test("Abort during a turn reaps the process at once and publishes nothing more", async (t) => {
  const chat = await startChat(t, {});
  await runningTurnWithChild(chat);
  await chat.run.abort();
  await chat.ended;
  t.check({ lines: chat.lines, reaped: chat.connection.closedByOwner(), closed: chat.run.closed }, { lines: STARTED, reaped: true, closed: true });
});

// The registry closes a run only when no task is live; a spawn still in
// flight in the running turn registers after that choice. Close waits for the
// turn, so the late child's level is published; the run then ends without an
// empty level, and the session's recorder stamps the child.
void test("A child spawned while close waits for the turn is published, then the run ends without an empty level", async (t) => {
  const chat = await startChat(t, {});
  chat.send("one more thing");
  await chat.connection.requested("turn/start");
  const closing = chat.run.close();
  chat.emit(
    turnStarted(PARENT, { id: "turn-1", rootTurnId: "turn-1" }),
    spawnItem(PARENT, { turnId: "turn-1", id: "spawn-1", receivers: [CHILD], prompt: "Late" }),
    turnCompleted(PARENT, { id: "turn-1", rootTurnId: "turn-1", status: "completed" }),
  );
  await closing;
  await chat.ended;
  t.check(chat.lines.slice(2), [
    'assistant tool Agent {"action":"spawnAgent","status":"completed","thread_ids":["thr-child"],"prompt":"Late","agents":{"thr-child":{"status":"pendingInit","message":null}}}',
    'task started thr-child running "Late"',
    "level [thr-child]",
    "result completed error=false",
  ]);
  t.check(chat.connection.closedByOwner(), true);
});
