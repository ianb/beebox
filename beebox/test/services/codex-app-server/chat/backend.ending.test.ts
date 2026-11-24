// # Codex chat over app-server: how a run ends
//
// Loss of the connection and a failed startup are terminal for a run
// (plan:codex-chat-app-server, Track 3): the run reads closed before anything
// is published, at most one failure frame goes out, the process is reaped,
// and `messages` ends. No empty `task-level` is published first, so the
// session's close handler still sees the live tasks to stamp. `close` waits
// for the running turn; `abort` ends at once.

import { test, type Test } from "tap";
import { createServer } from "node:http";
import "@ianbicking/tap-check/tap";
import { any, str } from "@ianbicking/tap-check/check";
import { consoleLines } from "../../../helpers/console-lines.js";
import { backendWithCleanup, defaultAnswers, PARENT, startChat, type ChatHarness } from "./harness.js";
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
  const chat = await startChat(t, { answer: answers, controlTimeoutMs: 20 });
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

/** An image server that holds its answer until `release` is called. */
async function heldImage(t: Test): Promise<{ url: string; release: () => void }> {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  const server = createServer((_request, response) => {
    void held.then(() => { response.writeHead(200, { "content-type": "image/png" }).end(Buffer.from([0x89, 0x50, 0x4e, 0x47])); });
  });
  await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
  t.teardown(() => { release(); server.close(); });
  const address = server.address();
  const port = address !== null && typeof address === "object" ? address.port : 0;
  return { url: `http://127.0.0.1:${String(port)}/image.png`, release };
}

const imageSend = (url: string) => [{ type: "text" as const, text: "what is this?" }, { type: "image" as const, source: { type: "url" as const, url } }];

// The backend owns a turn from the moment it accepts the send: a loss while
// the image is still downloading ends that turn with the one failure, the
// download is cleaned up when it lands, and `close` does not wait on it.
void test("Loss while an image downloads fails the accepted turn once and nothing waits on it", async (t) => {
  consoleLines(t, "error");
  const chat = await startChat(t, {});
  const image = await heldImage(t);
  chat.run.send(imageSend(image.url));
  await chat.waitForLines(2);
  chat.connection.lose("code=1 signal=null");
  await chat.ended;
  image.release();
  await chat.run.close();
  t.check({ lines: chat.lines, requests: chat.connection.requests.map((r) => r.operation) }, {
    lines: [
      "init thr-parent",
      "user what is this? | image",
      "result failed error=true phase=turn: Codex turn threw before completing: Codex app-server connection lost (code=1 signal=null)",
    ],
    requests: ["initialize", "thread/start"],
  });
});

// Stop while the image downloads: the turn ends at once, interrupted and
// never started, while the download is still held; the download is
// cancelled rather than waited for.
void test("Stop while an image downloads ends the turn at once, interrupted, without starting it", async (t) => {
  const chat = await startChat(t, {});
  const image = await heldImage(t);
  chat.run.send(imageSend(image.url));
  await chat.waitForLines(2);
  await chat.run.interrupt();
  await chat.waitForLines(3);
  const beforeRelease = [...chat.lines];
  image.release();
  t.check({ lines: beforeRelease, requests: chat.connection.requests.map((r) => r.operation) }, {
    lines: ["init thr-parent", "user what is this? | image", "result interrupted error=true: Codex turn was interrupted"],
    requests: ["initialize", "thread/start"],
  });
});

// A message accepted while the previous turn is still finishing (its result
// is out, its cleanup is not) is owed its own result: a loss then gives it a
// failure rather than silence.
void test("A message accepted behind a finishing turn gets one failure when the connection is lost", async (t) => {
  consoleLines(t, "error");
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  const create = await backendWithCleanup(t, () => held);
  const chat = await startChat(t, { create });
  chat.send("first");
  await chat.connection.requested("turn/start");
  chat.emit(turnCompleted(PARENT, { id: "turn-1", rootTurnId: "turn-1", status: "completed" }));
  await chat.waitForLines(3);
  chat.send("second");
  chat.connection.lose("code=1 signal=null");
  await chat.ended;
  release();
  t.check(chat.lines, [
    "init thr-parent",
    "user first",
    "result completed error=false",
    "result failed error=true phase=turn: Codex turn threw before completing: Codex app-server connection lost (code=1 signal=null)",
  ]);
});

// A cleanup that fails after the turn's result only logs: one result per turn.
void test("A cleanup failure after the result is logged, not a second result", async (t) => {
  const warnings = consoleLines(t, "warn");
  const create = await backendWithCleanup(t, async () => { throw new TypeError("rm failed"); });
  const chat = await startChat(t, { create });
  chat.send("hello");
  await chat.connection.requested("turn/start");
  chat.emit(turnCompleted(PARENT, { id: "turn-1", rootTurnId: "turn-1", status: "completed" }));
  await chat.waitForLines(3);
  await chat.run.close();
  t.check({ lines: chat.lines, warnings: warnings().filter((entry) => entry.startsWith("[codex-app-chat]")) }, {
    lines: ["init thr-parent", "user hello", "result completed error=false"],
    warnings: ["[codex-app-chat] Removing the turn's images failed: rm failed"],
  });
});

// Once the connection is declared lost, frames still buffered behind the bad
// line are not dispatched: a completion read after the loss cannot turn the
// lost turn into a success, and the run reads closed before the process is reaped.
void test("A completion arriving after loss is dropped; the turn fails once and the run ends after the reap", async (t) => {
  consoleLines(t, "error");
  const chat = await startChat(t, {});
  chat.send("hello");
  await chat.connection.requested("turn/start");
  chat.emit(turnStarted(PARENT, { id: "turn-1", rootTurnId: "turn-1" }));
  const reap = chat.connection.lose("invalid JSON from subprocess", { holdExit: true });
  chat.emit(turnCompleted(PARENT, { id: "turn-1", rootTurnId: "turn-1", status: "completed" }));
  const closedBeforeReap = chat.run.closed;
  await chat.waitForLines(3);
  reap();
  await chat.ended;
  t.check({ closedBeforeReap, lines: chat.lines }, {
    closedBeforeReap: true,
    lines: [
      "init thr-parent",
      "user hello",
      "result failed error=true phase=turn: Codex turn threw before completing: Codex app-server connection lost (invalid JSON from subprocess)",
    ],
  });
});
