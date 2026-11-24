// # A persistent SDK run retains admission across turns, and a chat learns why its background tasks were cut off

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, eventually, isoDate, str, uuid } from "@ianbicking/tap-check/check";
import { once } from "node:events";
import assert from "node:assert/strict";
import { ChatSession } from "../../../../src/core/chat/session/run/core.js";
import { createFakeChatBackend } from "../../../../src/services/claude-chat/core.js";
import { acquireBoxWork, closeBoxMaintenance } from "../../../../src/lib/box-maintenance/admission.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";
import { tick, waitForRuns } from "../../../helpers/chat-session-spawner-helpers.js";
import { createTaskRecorder, END_CAUSES, pendingRunEndedNote } from "../../../../src/core/chat/session/ended-note.js";
import { createLiveTasks } from "../../../../src/core/chat/session/run/live-tasks.js";
import { consoleLines } from "../../../helpers/console-lines.js";
import { spawnFailedLine } from "../../../helpers/spawn-failed-log.js";

void test("line 13", async (t) => {
  t.teardown(async () => {
    try {
      session.stop();
      await maintenance.release();
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  const backend = createFakeChatBackend();
  const session = new ChatSession(box.root, { backend, skipBootstrap: true, systemPrompt: async () => "test" });
  await session.send("first");
  const run = backend.lastRun();
  assert.ok(run);
  const done = once(session, "done");
  run.emitResult();
  await done;
  await session.send("second");
  const maintenance = await closeBoxMaintenance(box.root, { reason: "fixture", drainMs: 1000 });
  // This is the permit baked into the subprocess at spawn, after the first send's lease ended.
  const tool = await acquireBoxWork(box.root, { reason: "test", inherited: run.startOptions.env.BBX_BOX_WORK });
  await tool.release();
  t.check(run.sent, [
    [{ type: "text", text: str`<chat-app narration="off" prose="on" local-time="${any(String)}"/>
first` }],
    [{ type: "text", text: str`<chat-app narration="off" prose="on" local-time="${any(String)}"/>
second` }],
  ]);

  session.enqueue("third queued before closure");
  const secondDone = once(session, "done");
  run.emitResult();
  await secondDone;
  session.pauseForMaintenance();
  await maintenance.drain();
  await maintenance.beginChanges();
  t.check(run.sent, [
    [{ type: "text", text: str`<chat-app narration="off" prose="on" local-time="${any(String)}"/>
first` }],
    [{ type: "text", text: str`<chat-app narration="off" prose="on" local-time="${any(String)}"/>
second` }],
  ]);

  await maintenance.complete();
  session.resumeAfterMaintenance();
  await waitForRuns(backend, { count: 2, timeoutMs: 3000 });
  t.check(backend.lastRun()?.sent, [
    [{ type: "text", text: str`<chat-app narration="off" prose="on" local-time="${any(String)}"/>
third queued before closure` }],
  ]);
});

// ## A chat learns why and when its background tasks were cut off
//
// While a run has live background tasks, the session keeps a record under
// `.beebox/chat-run-ended/`; the server stamps a cause when it ends the run.
// The next turn carries a `<run-ended>` element inside the `<chat-app>`
// snapshot, which the person's message display strips
// (`plan:chat-termination-notes`). A turn that fails to start keeps the
// note for the one after it; a dispatched turn removes it.

const NOTE = ".beebox/chat-run-ended/sess-1.json";

/** A session whose first run has one live background task, between turns. */
async function researchingSession(t: { teardown(fn: () => Promise<void>): void }) {
  const box = await makeTmpBox({ git: true });
  const backend = createFakeChatBackend();
  const session = new ChatSession(box.root, { backend, skipBootstrap: true, systemPrompt: async () => "test", initialSessionId: "sess-1" });
  t.teardown(async () => { session.stop(); await box.cleanup(); });
  await session.send("research this");
  const run = backend.lastRun();
  assert.ok(run);
  run.emitBackgroundTasks(["collect sources"]);
  const done = once(session, "done");
  run.emitResult();
  await done;
  return { box, backend, session, run };
}

void test("Maintenance that cannot wait tells the chat why its tasks ended", async (t) => {
  const { box, backend, session, run } = await researchingSession(t);

  // While the task is live the record holds it; an ordinary turn now carries no note.
  t.check(JSON.parse(await box.read(NOTE)), { tasks: ["collect sources"], lastSeenAt: isoDate(), writer: uuid() });
  await session.send("how is it going?");
  t.check(run.sent.at(-1), [{ type: "text", text: str`<chat-app narration="off" prose="on" local-time="${any(String)}"/>
how is it going?` }]);
  const busy = once(session, "done");
  run.emitResult();
  await busy;

  const warnings = consoleLines(t, "warn");
  session.pauseForMaintenance("deployment");
  t.check({ aborted: run.aborted, note: JSON.parse(await box.read(NOTE)) }, {
    aborted: true,
    note: { tasks: ["collect sources"], lastSeenAt: isoDate(), writer: uuid(), at: isoDate(), cause: "box maintenance (deployment)", wake: true },
  });
  // The server log says which run was ended and why:
  t.check(warnings(), ["[ChatSession] Ending run sess-1 with 1 live background task(s): box maintenance (deployment)"]);
  session.resumeAfterMaintenance();

  backend.failNextStart = new Error("provider down");
  const errors = consoleLines(t, "error");
  await t.checkThrows(async () => session.send("did it finish?"), "Error");
  t.check(errors(), [spawnFailedLine({ code: "?", message: "provider down" })]);
  t.check(await box.list(".beebox/chat-run-ended"), NOTE);

  await session.send("did it finish?");
  t.check({ sent: backend.lastRun()?.sent, notes: await box.list(".beebox/chat-run-ended") }, {
    sent: [[{ type: "text", text: str`<chat-app narration="off" prose="on" local-time="${any(String)}">
<run-ended at="${isoDate()}" cause="box maintenance (deployment)">
Your previous run ended at ${isoDate()} while 1 background task was still running, because box maintenance (deployment). They did not finish; restart any that are still needed.
- collect sources
</run-ended>
</chat-app>
did it finish?` }]],
    notes: "",
  });
});

// ## A run that ends on its own says so
//
// The agent process can exit without the server ending it (a crash, or the
// kernel killing just that process). The close handler sees live tasks and no
// recorded end.
void test("A run that ends on its own says so", async (t) => {
  const { box, backend, session, run } = await researchingSession(t);
  const closed = once(session, "close");
  await run.close();
  await closed;
  await session.send("did it finish?");
  t.check(backend.lastRun()?.sent, [[{ type: "text", text: str`<chat-app narration="off" prose="on" local-time="${any(String)}">
<run-ended at="${isoDate()}" cause="the agent process ended on its own">
Your previous run ended at ${isoDate()} while 1 background task was still running, because the agent process ended on its own. They did not finish; restart any that are still needed.
- collect sources
</run-ended>
</chat-app>
did it finish?` }]]);
  t.check(await box.list(".beebox/chat-run-ended"), "");
});

// ## A record no process stamped means the server itself stopped
//
// A record another server process wrote and never stamped is from a run this
// process never saw end: the server crashed or was killed (out of memory, most
// often). The note gives the last time the run was seen working. Notes the
// first, maintenance-only version wrote (`{ at, reason, tasks }`) still read.
void test("A record no process stamped means the server itself stopped", async (t) => {
  const box = await makeTmpBox({ git: true });
  const backend = createFakeChatBackend();
  const session = new ChatSession(box.root, { backend, skipBootstrap: true, systemPrompt: async () => "test", initialSessionId: "sess-1" });
  t.teardown(async () => { session.stop(); await box.cleanup(); });
  await box.write(NOTE, JSON.stringify({ tasks: ["collect sources", "draft summary"], lastSeenAt: "2026-11-02T14:06:00.000Z", writer: "an-earlier-server" }));
  await session.send("did it finish?");
  t.check(backend.lastRun()?.sent, [[{ type: "text", text: str`<chat-app narration="off" prose="on" local-time="${any(String)}">
<run-ended last-seen="2026-11-02T14:06:00.000Z" cause="unknown">
Your previous run ended while 2 background tasks were running; it was last seen working at 2026-11-02T14:06:00.000Z. No cause was recorded, and the Bee Box server has restarted since (most recently at ${isoDate()}), so the server most likely crashed or was killed, for example for running out of memory. They did not finish; restart any that are still needed.
- collect sources
- draft summary
</run-ended>
</chat-app>
did it finish?` }]]);

  const done = once(session, "done");
  backend.lastRun()?.emitResult();
  await done;
  await box.write(NOTE, JSON.stringify({ at: "2026-11-02T20:05:00.000Z", reason: "deployment", tasks: ["collect sources"] }));
  await session.send("and now?");
  t.check(backend.lastRun()?.sent.at(-1), [{ type: "text", text: str`<chat-app narration="off" prose="on" local-time="${any(String)}">
<run-ended at="2026-11-02T20:05:00.000Z" cause="box maintenance (deployment)">
Your previous run ended at 2026-11-02T20:05:00.000Z while 1 background task was still running, because box maintenance (deployment). They did not finish; restart any that are still needed.
- collect sources
</run-ended>
</chat-app>
and now?` }]);
});

// ## Clearing a delivered note keeps a record written since
//
// The turn that carries a note may start a run whose own tasks write a fresh
// record before the note is cleared. Clearing removes the file only if it still
// holds what was read.
void test("Clearing a delivered note keeps a record written since", async (t) => {
  const box = await makeTmpBox({ git: true });
  t.teardown(async () => { await box.cleanup(); });
  const recorder = createTaskRecorder(box.root, () => "sess-1");
  recorder.ended({ tasks: ["old task"], cause: END_CAUSES.shutdown, now: new Date("2026-11-02T20:00:00.000Z") });
  const pending = pendingRunEndedNote(box.root, "sess-1");
  recorder.observe(["new task"], new Date("2026-11-02T20:01:00.000Z"));
  pending.clear();
  t.check(JSON.parse(await box.read(NOTE)), { tasks: ["new task"], lastSeenAt: "2026-11-02T20:01:00.000Z", writer: uuid() });

  // The new tasks settle: their unstamped record goes. A stamped one waiting for its turn would stay.
  recorder.observe([], new Date("2026-11-02T20:02:00.000Z"));
  t.check(await box.list(".beebox/chat-run-ended"), "");
});

// ## A task update in flight after the server ends a run keeps the cause
//
// The SDK may deliver one more task update between the server stamping a cause
// and the run closing. It does not replace the stamped record as it arrives;
// the close reconciles the record with the final set under the original cause
// and time. The note is held back (`ending()`) until the run has closed, so a
// send in that gap does not deliver it into a run that is still closing.
void test("A task update in flight after the server ends a run keeps the cause", async (t) => {
  const box = await makeTmpBox({ git: true });
  t.teardown(async () => { await box.cleanup(); });
  let clock = Date.parse("2026-11-02T20:00:00.000Z");
  const tasks = createLiveTasks(() => clock, { boxRoot: box.root, sessionId: () => "sess-1" });
  tasks.observe([{ taskId: "a", description: "collect sources" }]);
  clock += 1_000;
  tasks.recordEnd(END_CAUSES.restartRequested);
  clock += 1_000;
  tasks.observe([{ taskId: "a", description: "collect sources" }, { taskId: "b", description: "draft summary" }]);
  tasks.noteRunMessage();
  const ending = tasks.ending();
  tasks.closed();
  t.check({ ending, after: tasks.ending(), note: JSON.parse(await box.read(NOTE)) }, {
    ending: true,
    after: false,
    // `draft summary` registered after the end was chosen and was still live
    // at the close: it is listed too, under the original cause and time.
    note: { tasks: ["collect sources", "draft summary"], lastSeenAt: "2026-11-02T20:00:02.000Z", writer: uuid(), at: "2026-11-02T20:00:01.000Z", cause: "a restart was requested", wake: false },
  });
});

// ## A message sent while a restart closes the run reaches the fresh run
//
// `restart()` closes the run's input at once, but the run reads as gone only
// when its close handler runs. A send in between used to go into the closed
// input and vanish (`issues/closed/bugs/2026-11-02-send-during-run-close-silently-dropped.md`).
// The session now reads as busy until the close, so the sender queues the
// message, and the close handler drains it into a fresh run.
void test("A message sent while a restart closes the run reaches the fresh run", async (t) => {
  const box = await makeTmpBox({ git: true });
  const backend = createFakeChatBackend();
  const session = new ChatSession(box.root, { backend, skipBootstrap: true, systemPrompt: async () => "test", initialSessionId: "sess-1" });
  t.teardown(async () => { session.stop(); await box.cleanup(); });
  await session.send("first");
  const first = backend.lastRun();
  assert.ok(first);
  const done = once(session, "done");
  first.emitResult();
  await done;

  const closed = once(session, "close");
  session.restart({ cause: END_CAUSES.restartRequested });
  const busyWhileClosing = session.isBusy();
  // What every sender does with a busy session.
  if (busyWhileClosing) session.enqueue("sent during the restart");
  await closed;
  await waitForRuns(backend, { count: 2, timeoutMs: 3000 });
  t.check({ busyWhileClosing, firstRun: first.sent.length, fresh: backend.lastRun()?.sent }, {
    busyWhileClosing: true,
    firstRun: 1,
    fresh: [[{ type: "text", text: str`<chat-app narration="off" prose="on" local-time="${any(String)}"/>
sent during the restart` }]],
  });
});

// ## A message queued behind a turn whose run is lost reaches one fresh run
//
// The Codex app-server backend reports a lost process by marking the run
// closed, then publishing a failed result, then ending its messages
// (plan:codex-chat-app-server, Track 3). The result handler must not drain the
// queue into that run: its drain would take the queue before the close handler
// looks at it, and then fail to start a run on a session still closing. The
// close handler drains instead, once, into a fresh run that resumes the chat.
void test("A message queued behind a lost turn is delivered once, to a fresh run", async (t) => {
  const box = await makeTmpBox({ git: true });
  const backend = createFakeChatBackend();
  const session = new ChatSession(box.root, { backend, skipBootstrap: true, systemPrompt: async () => "test", initialSessionId: "sess-1" });
  t.teardown(async () => { session.stop(); await box.cleanup(); });
  // The session's own log says which path drained the queue.
  const previousLog = process.env["BBX_CHAT_SESSION_LOG"];
  process.env["BBX_CHAT_SESSION_LOG"] = "on";
  t.teardown(() => {
    if (previousLog === undefined) delete process.env["BBX_CHAT_SESSION_LOG"];
    else process.env["BBX_CHAT_SESSION_LOG"] = previousLog;
  });
  const logged = consoleLines(t, "log");
  const results: boolean[] = [];
  const order: string[] = [];
  session.on("done", (msg: { is_error: boolean }) => { results.push(msg.is_error); });
  session.on("close", () => { order.push("close"); });
  const start = backend.start.bind(backend);
  backend.start = (opts) => { order.push("start"); return start(opts); };
  await session.send("first");
  const first = backend.lastRun();
  assert.ok(first);
  session.enqueue("queued during the turn");
  const closed = once(session, "close");
  first.emitLoss("Codex app-server connection lost");
  await closed;
  await waitForRuns(backend, { count: 2, timeoutMs: 3000 });
  await eventually(() => backend.lastRun()?.sent.length === 1, { label: "fresh run got the queued message" });
  await tick();
  t.check({
    results,
    order,
    drains: logged().filter((entry) => entry.includes("Draining")),
    runs: backend.runs.map((run) => ({ resume: run.startOptions.resumeSessionId, sent: run.sent.map((content) => content.map((block) => block.type === "text" ? block.text.split("\n").at(-1) : block.type)) })),
  }, {
    results: [true],
    // The fresh run comes from the close handler's drain, after the close.
    order: ["start", "close", "start"],
    drains: ["[ChatSession:close] Draining 1 queued message(s) into fresh run"],
    runs: [
      { resume: "sess-1", sent: [["first"]] },
      { resume: "sess-1", sent: [["queued during the turn"]] },
    ],
  });
});

// ## A child registered after the server chose close is recorded with that cause
//
// The registry closes a run only when no task is live, but a Codex sub-agent
// spawned by the turn still running registers after that choice
// (plan:codex-chat-app-server, Track 3). The recorder keeps the end cause and
// reconciles at the actual close: a task still live then is stamped with the
// cause; one that settled before the run ended is not, since a stamped record
// would tell the next turn it did not finish.
void test("A task registered after the end was chosen and still live at close is stamped with the cause", async (t) => {
  const box = await makeTmpBox({ git: true });
  t.teardown(async () => { await box.cleanup(); });
  let clock = Date.parse("2026-11-24T20:00:00.000Z");
  const tasks = createLiveTasks(() => clock, { boxRoot: box.root, sessionId: () => "sess-1" });
  tasks.recordEnd(END_CAUSES.restartRequested);
  clock += 1_000;
  tasks.observe([{ taskId: "child", description: "Build the view" }]);
  clock += 1_000;
  tasks.closed();
  t.check(JSON.parse(await box.read(NOTE)), {
    tasks: ["Build the view"], lastSeenAt: "2026-11-24T20:00:02.000Z", writer: uuid(), at: "2026-11-24T20:00:00.000Z", cause: "a restart was requested", wake: false,
  });
});

void test("A task registered after the end was chosen that settles before close leaves no record", async (t) => {
  const box = await makeTmpBox({ git: true });
  t.teardown(async () => { await box.cleanup(); });
  const clock = Date.parse("2026-11-24T20:00:00.000Z");
  const tasks = createLiveTasks(() => clock, { boxRoot: box.root, sessionId: () => "sess-1" });
  tasks.recordEnd(END_CAUSES.restartRequested);
  tasks.observe([{ taskId: "child", description: "Build the view" }]);
  tasks.observe([]);
  tasks.closed();
  t.check(await box.list(".beebox/chat-run-ended"), "");
});
