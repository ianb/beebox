// # The Codex app-server backend under a real chat session
//
// What the session sees of the backend's ending rules and sub-agent tasks
// (plan:codex-chat-app-server, Track 3): a failed start leaves no run that
// swallows sends, and a sub-agent that keeps producing items keeps the chat
// held as working past the four-hour stall rule.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, eventually, str } from "@ianbicking/tap-check/check";
import { once } from "node:events";
import { ChatSession } from "../../../../src/core/chat/session/run/core.js";
import { BACKGROUND_STALL_MS } from "../../../../src/core/chat/session/run/live-tasks.js";
import { createCodexAppChatBackend } from "../../../../src/services/codex-app-server/chat/backend.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";
import { consoleLines } from "../../../helpers/console-lines.js";
import { fakeConnector, type FakeConnection } from "./fake-connection.js";
import { backendWithCleanup, defaultAnswers, PARENT } from "./harness.js";
import { agentMessage, commandItem, spawnItem, turnCompleted, turnStarted, type Frame } from "./frames.js";

async function sessionWith(t: Test, options: {
  answers: ReturnType<typeof defaultAnswers>;
  initialSessionId?: string;
  now?: () => number;
  controlTimeoutMs?: number;
  create?: typeof createCodexAppChatBackend;
}) {
  const box = await makeTmpBox({ git: true });
  const { connect, connections } = fakeConnector(options.answers);
  const backend = (options.create ?? createCodexAppChatBackend)({
    connect, ensurePlugin: async () => {},
    ...(options.now === undefined ? {} : { now: options.now }),
    ...(options.controlTimeoutMs === undefined ? {} : { controlTimeoutMs: options.controlTimeoutMs }),
  });
  const session = new ChatSession(box.root, {
    backend, systemPrompt: async () => "test",
    ...(options.initialSessionId === undefined ? {} : { initialSessionId: options.initialSessionId }),
    ...(options.now === undefined ? {} : { now: options.now }),
  });
  t.teardown(async () => { session.stop(); await box.cleanup(); });
  const emit = (connection: FakeConnection, ...frames: Frame[]): void => { for (const frame of frames) connection.emit(frame.method, frame.params); };
  return { session, connections, emit };
}

// Unlike the SDK backend, which kept a failed run and ignored its sends, the
// failed run ends; the session's next send starts a fresh run that resumes
// the thread and delivers the message.
void test("After a failed resume, the next send starts a fresh run that delivers it", async (t) => {
  consoleLines(t, "error");
  consoleLines(t, "warn");
  let resumes = 0;
  const answers = defaultAnswers({
    "thread/resume": (params) => {
      resumes += 1;
      return resumes === 1 ? { error: "thread not loaded" } : { result: { thread: { id: String(params["threadId"]) } } };
    },
  });
  const { session, connections, emit } = await sessionWith(t, { answers, initialSessionId: "thr-old" });
  const closed = once(session, "close");
  await session.send("first try");
  await closed;
  const done = once(session, "done");
  await session.send("second try");
  const fresh = await eventually(() => connections[1], { label: "fresh connection" });
  await fresh.requested("turn/start");
  emit(fresh, turnCompleted("thr-old", { id: "turn-1", rootTurnId: "turn-1", status: "completed" }));
  await done;
  t.check({
    first: { requests: connections[0]?.requests.map((r) => r.operation), reaped: connections[0]?.closedByOwner() },
    fresh: { input: fresh.requests.find((r) => r.operation === "turn/start")?.params["input"], resumed: fresh.requests[1]?.params["threadId"] },
  }, {
    first: { requests: ["initialize", "thread/resume"], reaped: true },
    // The session prefixes its `<chat-app>` snapshot to the person's text.
    fresh: { input: [{ type: "text", text: str`${any(String)}\nsecond try`, text_elements: [] }], resumed: "thr-old" },
  });
});

// Each child item reaches the session as progress, which advances the run's
// stall clock: past the original four-hour deadline the chat is still
// working; four quiet hours later it is not.
void test("A child's progress keeps the chat working past the stall deadline; silence drops it", async (t) => {
  let clock = Date.parse("2026-11-24T20:00:00.000Z");
  const now = (): number => clock;
  const { session, connections, emit } = await sessionWith(t, { answers: defaultAnswers(), now });
  const done = once(session, "done");
  await session.send("build it");
  const connection = await eventually(() => connections[0], { label: "connection" });
  await connection.requested("turn/start");
  emit(connection,
    turnStarted(PARENT, { id: "turn-1", rootTurnId: "turn-1" }),
    spawnItem(PARENT, { turnId: "turn-1", id: "spawn-1", receivers: ["thr-child"], prompt: "Build" }),
    turnStarted("thr-child", { id: "c-1", rootTurnId: "turn-1" }),
    turnCompleted(PARENT, { id: "turn-1", rootTurnId: "turn-1", status: "completed" }),
  );
  await done;
  const working: boolean[] = [session.isWorkingInBackground()];
  for (const hours of [3, 3]) {
    clock += hours * 60 * 60 * 1000;
    const progressed = once(session, "task");
    emit(connection, agentMessage("thr-child", { turnId: "c-1", id: `c-msg-${String(clock)}`, text: "still going" }));
    await progressed;
    working.push(session.isWorkingInBackground());
  }
  clock += BACKGROUND_STALL_MS;
  working.push(session.isWorkingInBackground());
  t.check({ working, tasks: session.liveTaskList() }, {
    working: [true, true, true, false],
    tasks: [{ taskId: "thr-child", description: "Build" }],
  });
});

// Stop whose `turn/interrupt` is never answered: nothing else would end the
// turn, so the connection goes through the loss path. The person sees one
// failed result and the process is gone.
void test("An unanswered Stop ends the turn through the loss path with one failure", async (t) => {
  const errors = consoleLines(t, "error");
  const { session, connections, emit } = await sessionWith(t, { answers: defaultAnswers({ "turn/interrupt": () => "hang" }), controlTimeoutMs: 20 });
  const results: boolean[] = [];
  session.on("done", (msg: { is_error: boolean }) => { results.push(msg.is_error); });
  const closed = once(session, "close");
  await session.send("long job");
  const connection = await eventually(() => connections[0], { label: "connection" });
  await connection.requested("turn/start");
  emit(connection, turnStarted(PARENT, { id: "turn-1", rootTurnId: "turn-1" }));
  session.interrupt();
  await closed;
  await connection.exited;
  t.check({ results, requests: connection.requests.map((r) => r.operation), errors: errors().map((entry) => entry.split("\n")[0]) }, {
    results: [true],
    requests: ["initialize", "thread/start", "turn/start", "turn/interrupt"],
    errors: [
      "[codex-app-chat] Codex chat app-server exited unexpectedly (thread thr-parent): abandoned: turn/interrupt got no answer in 20 ms stderr=",
      "[codex-chat] turn failure: Codex app-server connection lost (abandoned: turn/interrupt got no answer in 20 ms)",
    ],
  });
});

// Stop with no sub-agent live: the run closes normally (the stopped turn's
// command goes with its process) and the next send resumes the thread on a
// fresh run.
void test("After Stop with no sub-agent, the run closes and the next send resumes on a fresh run", async (t) => {
  const { session, connections, emit } = await sessionWith(t, { answers: defaultAnswers() });
  const results: string[] = [];
  session.on("done", (msg: { subtype: string }) => { results.push(msg.subtype); });
  await session.send("sleep 30");
  const first = await eventually(() => connections[0], { label: "connection" });
  await first.requested("turn/start");
  emit(first, turnStarted(PARENT, { id: "turn-1", rootTurnId: "turn-1" }));
  const closed = once(session, "close");
  session.interrupt();
  await first.requested("turn/interrupt");
  emit(first, turnCompleted(PARENT, { id: "turn-1", rootTurnId: "turn-1", status: "interrupted" }));
  await closed;
  await session.send("try again");
  const fresh = await eventually(() => connections[1], { label: "fresh connection" });
  await fresh.requested("turn/start");
  t.check({
    results,
    first: { reaped: first.closedByOwner() },
    fresh: fresh.requests.map((r) => r.operation === "thread/resume" ? `${r.operation} ${String(r.params["threadId"])}` : r.operation),
  }, {
    results: ["interrupted"],
    first: { reaped: true },
    fresh: ["initialize", "thread/resume thr-parent", "thread/memoryMode/set", "turn/start"],
  });
});

// Sub-agents survive Stop by design, so with one live the process stays,
// and the stopped turn's command finishing later is expected, not warned about.
void test("After Stop with a live sub-agent, the run and the child stay and the late command is quiet", async (t) => {
  const warnings = consoleLines(t, "warn");
  const info = consoleLines(t, "info");
  const { session, connections, emit } = await sessionWith(t, { answers: defaultAnswers() });
  const done = once(session, "done");
  await session.send("build and sleep");
  const connection = await eventually(() => connections[0], { label: "connection" });
  await connection.requested("turn/start");
  emit(connection,
    turnStarted(PARENT, { id: "turn-1", rootTurnId: "turn-1" }),
    spawnItem(PARENT, { turnId: "turn-1", id: "spawn-1", receivers: ["thr-child"], prompt: "Build" }),
    turnStarted("thr-child", { id: "c-1", rootTurnId: "turn-1" }),
  );
  session.interrupt();
  await connection.requested("turn/interrupt");
  emit(connection, turnCompleted(PARENT, { id: "turn-1", rootTurnId: "turn-1", status: "interrupted" }));
  await done;
  emit(connection, commandItem(PARENT, { turnId: "turn-1", id: "cmd-1", command: "sleep 30" }));
  t.check({
    running: session.isRunning(),
    tasks: session.liveTaskList(),
    reaped: connection.closedByOwner(),
    // The backend's own lines; the session logs the interrupted turn itself.
    warnings: warnings().filter((entry) => entry.startsWith("[codex-app-chat]")),
    info: info(),
  }, {
    running: true,
    tasks: [{ taskId: "thr-child", description: "Build" }],
    reaped: false,
    warnings: [],
    info: ["[codex-app-chat] Stop ended the turn on thread thr-parent; 1 sub-agent(s) keep the process, so a command the stopped turn started may still finish"],
  });
});

/** The last text part of the `n`th turn/start input on a connection. */
function lastText(connection: FakeConnection | undefined, n: number): string {
  const input = connection?.requests.filter((r) => r.operation === "turn/start")[n]?.params["input"];
  const last: unknown = Array.isArray(input) ? input.at(-1) : undefined;
  return typeof last === "object" && last !== null && "text" in last && typeof last.text === "string" ? last.text.split("\n").at(-1) ?? "" : "";
}

// The close a childless Stop causes is decided before the stopped turn's
// result goes out, so a message queued behind that turn is not sent into the
// closing run (where it would get no result): the close handler delivers it
// to a fresh run instead, with no further action. The stopped turn's cleanup
// is held here, keeping the old run open while the message waits.
void test("A message queued behind a childless Stop goes to the fresh run, not the closing one", async (t) => {
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  const create = await backendWithCleanup(t, () => held);
  const { session, connections, emit } = await sessionWith(t, { answers: defaultAnswers(), create });
  await session.send("sleep 30");
  const first = await eventually(() => connections[0], { label: "connection" });
  await first.requested("turn/start");
  emit(first, turnStarted(PARENT, { id: "turn-1", rootTurnId: "turn-1" }));
  session.enqueue("queued behind the stop");
  const done = once(session, "done");
  session.interrupt();
  await first.requested("turn/interrupt");
  emit(first, turnCompleted(PARENT, { id: "turn-1", rootTurnId: "turn-1", status: "interrupted" }));
  await done;
  await new Promise((resolve) => setImmediate(resolve));
  const sentToFirst = first.requests.filter((r) => r.operation === "turn/start").length;
  release();
  const fresh = await eventually(() => connections[1], { label: "fresh connection" });
  await fresh.requested("turn/start");
  t.check({ sentToFirst, fresh: lastText(fresh, 0) }, { sentToFirst: 1, fresh: "queued behind the stop" });
});

// A sub-agent's result note waiting for the next parent turn survives the
// close a childless Stop causes: the resumed run's first turn carries it.
void test("A pending sub-agent note carries over a childless Stop into the resumed run", async (t) => {
  const { session, connections, emit } = await sessionWith(t, { answers: defaultAnswers() });
  await session.send("build, then wait");
  const first = await eventually(() => connections[0], { label: "connection" });
  await first.requested("turn/start");
  emit(first,
    turnStarted(PARENT, { id: "turn-1", rootTurnId: "turn-1" }),
    spawnItem(PARENT, { turnId: "turn-1", id: "spawn-1", receivers: ["thr-child"], prompt: "Build" }),
    turnStarted("thr-child", { id: "c-1", rootTurnId: "turn-1" }),
    agentMessage("thr-child", { turnId: "c-1", id: "c-msg", text: "Built it." }),
    turnCompleted("thr-child", { id: "c-1", rootTurnId: "turn-1", status: "completed" }),
  );
  await eventually(() => session.liveTaskList().length === 0, { label: "child settled" });
  const closed = once(session, "close");
  session.interrupt();
  await first.requested("turn/interrupt");
  emit(first, turnCompleted(PARENT, { id: "turn-1", rootTurnId: "turn-1", status: "interrupted" }));
  await closed;
  await session.send("what happened?");
  const fresh = await eventually(() => connections[1], { label: "fresh connection" });
  await fresh.requested("turn/start");
  const input = fresh.requests.find((r) => r.operation === "turn/start")?.params["input"];
  t.check(Array.isArray(input) ? input[0] : undefined, {
    type: "text",
    text: '<chat-app>\n<subagent-result thread="thr-child" status="completed">\nSub-agent thr-child ended (completed).\nIts last message:\nBuilt it.\n</subagent-result>\n</chat-app>',
    text_elements: [],
  });
});
