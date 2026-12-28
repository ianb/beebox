// # Codex chat over app-server: turns, thread setup, and usage per thread
//
// The chat backend keeps one `codex app-server` per run
// (plan:codex-chat-app-server, Track 3). These tests drive it against an
// in-process fake connection (`fake-connection.ts`) with frames shaped like
// the probe recordings (`frames.ts`), and read what it published one line per
// message (`chat-harness.ts`).

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, str, uuid, isoDate } from "@ianbicking/tap-check/check";
import { readCodexTurnUsage } from "../../../../src/core/codex-usage.js";
import { clearBoxConfigCache } from "../../../../src/core/box/config.js";
import { codexCliArgs } from "../../../../src/services/codex-binary.js";
import type * as Backend from "../../../../src/services/codex-app-server/chat/backend.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";
import { consoleLines } from "../../../helpers/console-lines.js";
import { defaultAnswers, PARENT, startChat } from "./harness.js";
import { agentMessage, commandItem, spawnItem, threadStatus, tokenUsage, turnCompleted, turnResponse, turnStarted } from "./frames.js";

const CHILD = "thr-child";

// A turn maps the parent's items the way the SDK backend did: a command
// becomes a Bash step, an agent message becomes assistant text, and the
// result frame closes the turn. The person's message is echoed before the
// first assistant message.
void test("One turn publishes init, the person's message, the steps, the reply and the result", async (t) => {
  const warnings = consoleLines(t, "warn");
  const chat = await startChat(t, {});
  chat.send("hello");
  await chat.connection.requested("turn/start");
  chat.emit(
    turnStarted(PARENT, { id: "turn-1", rootTurnId: "turn-1" }),
    commandItem(PARENT, { turnId: "turn-1", id: "cmd-1", command: "ls" }),
    agentMessage(PARENT, { turnId: "turn-1", id: "item-msg-1", text: "Hi there" }),
    tokenUsage(PARENT, { turnId: "turn-1", input: 100, output: 5 }),
    threadStatus(PARENT, "idle"),
    turnCompleted(PARENT, { id: "turn-1", rootTurnId: "turn-1", status: "completed" }),
  );
  await chat.waitForLines(5);
  t.check(chat.lines, [
    "init thr-parent",
    "user hello",
    'assistant tool Bash {"command":"ls","actions":[{"type":"unknown"}]}',
    "assistant Hi there",
    "result completed error=false",
  ]);
  t.check(warnings(), ["[codex-app-chat:usage] No Codex rollout found for thread thr-parent; its model is unknown."]);

  // The thread gets the developer instructions as their own field, the box
  // sandbox, no approvals, and the fixed config plus the telemetry choice.
  t.check(chat.connection.requests.map((r) => ({ operation: r.operation, params: r.params })), [
    { operation: "initialize", params: { clientInfo: { name: "beebox-chat", title: "Bee Box Chat", version: "1" } } },
    {
      operation: "thread/start",
      params: {
        model: "gpt-test",
        cwd: chat.box.root,
        approvalPolicy: "never",
        sandbox: "danger-full-access",
        developerInstructions: str`Be brief.${any(String)}`,
        config: { analytics: { enabled: false }, features: { apps: false }, feedback: { enabled: false }, check_for_update_on_startup: false, memories: { generate_memories: false, use_memories: false } },
      },
    },
    { operation: "turn/start", params: { threadId: "thr-parent", input: [{ type: "text", text: "hello", text_elements: [] }] } },
  ]);

  await chat.run.close();
  await chat.ended;
  t.check({ closed: chat.run.closed, reaped: chat.connection.closedByOwner() }, { closed: true, reaped: true });
});

// Resume reads back only the thread id, so it asks for no history. A thread
// keeps the memory mode it was made with, so resume also turns memory off.
void test("A resumed chat resumes its thread with the same settings and without its history", async (t) => {
  const chat = await startChat(t, { resumeSessionId: "thr-old" });
  await chat.waitForLines(1);
  t.check({ lines: chat.lines, resume: chat.connection.requests[1], memory: chat.connection.requests[2] }, {
    lines: ["init thr-old"],
    memory: { operation: "thread/memoryMode/set", params: { threadId: "thr-old", mode: "disabled" } },
    resume: {
      operation: "thread/resume",
      params: {
        threadId: "thr-old", model: "gpt-test", cwd: chat.box.root, approvalPolicy: "never", sandbox: "danger-full-access",
        developerInstructions: str`Be brief.${any(String)}`,
        config: { analytics: { enabled: false }, features: { apps: false }, feedback: { enabled: false }, check_for_update_on_startup: false, memories: { generate_memories: false, use_memories: false } },
        excludeTurns: true,
      },
    },
  });
});

// The chat's app-server follows the box's `codexTelemetry` and
// `codexConnectedApps` on its command line, where the process-level settings
// live; the history client and other direct calls keep both off.
void test("The chat process follows the box's settings on its command line", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  await box.write("_config/box.json", JSON.stringify({ codexTelemetry: "on", codexConnectedApps: "on" }));
  clearBoxConfigCache(box.root);
  const chat = await startChat(t, { box });
  await chat.waitForLines(1);
  t.check({
    connection: [chat.connection.options.analytics, chat.connection.options.connectedApps],
    chatArgs: codexCliArgs(["app-server"], { analytics: true, connectedApps: true }).slice(0, 4),
    otherArgs: codexCliArgs(["plugin", "list"]).slice(0, 4),
  }, {
    connection: [true, true],
    chatArgs: ["-c", "analytics.enabled=true", "-c", "features.apps=true"],
    otherArgs: ["-c", "analytics.enabled=false", "-c", "features.apps=false"],
  });
});

// Stop pressed before `turn/start` answered still stops the turn: the
// interrupt goes out as soon as the turn id is known.
void test("Stop before the turn id is known interrupts the turn once it is", async (t) => {
  let answer: (value: unknown) => void = () => {};
  const later = new Promise<unknown>((resolve) => { answer = resolve; });
  const answers = defaultAnswers();
  const chat = await startChat(t, {
    answer: (operation, params) => operation === "turn/start" ? { later } : answers(operation, params),
  });
  chat.send("long job");
  await chat.connection.requested("turn/start");
  await chat.run.interrupt();
  const before = chat.connection.requests.filter((r) => r.operation === "turn/interrupt");
  answer(turnResponse("turn-1"));
  await chat.connection.requested("turn/interrupt");
  t.check({ before, after: chat.connection.requests.filter((r) => r.operation === "turn/interrupt") }, {
    before: [],
    after: [{ operation: "turn/interrupt", params: { threadId: "thr-parent", turnId: "turn-1" } }],
  });
});

// An RPC error answer to `turn/start` fails that turn and leaves the run usable.
void test("A turn/start error fails the turn and the next send still runs", async (t) => {
  const errors = consoleLines(t, "error");
  let first = true;
  const answers = defaultAnswers();
  const chat = await startChat(t, {
    answer: (operation, params) => {
      if (operation === "turn/start" && first) { first = false; return { error: "input too large" }; }
      return answers(operation, params);
    },
  });
  chat.send("too much");
  await chat.waitForLines(3);
  chat.send("again");
  await chat.connection.requested("turn/start", 2);
  chat.emit(turnCompleted(PARENT, { id: "turn-1", rootTurnId: "turn-1", status: "completed" }));
  await chat.waitForLines(5);
  t.check(chat.lines, [
    "init thr-parent",
    "user too much",
    "result failed error=true phase=turn: Codex turn threw before completing: Codex app-server request failed (turn/start): input too large",
    "user again",
    "result completed error=false",
  ]);
  t.check(errors().map((entry) => entry.split("\n")[0]), [
    "[codex-chat] turn failure: Codex app-server request failed (turn/start): input too large",
  ]);
});

// Each thread's usage delta is taken against that thread's own ledger rows:
// the child's turn is written under the child's thread id, so the parent's
// next delta is not reduced by it; a later run resuming the parent continues
// from the parent's rows.
void test("Usage is recorded per thread: parent, then child, then the resumed parent", async (t) => {
  consoleLines(t, "warn");
  const chat = await startChat(t, {});
  chat.send("build it");
  await chat.connection.requested("turn/start");
  chat.emit(
    turnStarted(PARENT, { id: "turn-1", rootTurnId: "turn-1" }),
    spawnItem(PARENT, { turnId: "turn-1", id: "spawn-1", receivers: [CHILD], prompt: "Build the view" }),
    turnStarted(CHILD, { id: "child-turn-1", rootTurnId: "turn-1" }),
    tokenUsage(PARENT, { turnId: "turn-1", input: 100, output: 5 }),
    turnCompleted(PARENT, { id: "turn-1", rootTurnId: "turn-1", status: "completed" }),
  );
  await chat.waitForLines(6);
  chat.emit(
    tokenUsage(CHILD, { turnId: "child-turn-1", input: 50, output: 2 }),
    turnCompleted(CHILD, { id: "child-turn-1", rootTurnId: "turn-1", status: "completed" }),
  );
  await chat.waitForLines(8);
  chat.send("status?");
  await chat.connection.requested("turn/start", 2);
  chat.emit(
    tokenUsage(PARENT, { turnId: "turn-2", input: 180, output: 9 }),
    turnCompleted(PARENT, { id: "turn-2", rootTurnId: "turn-2", status: "completed" }),
  );
  await chat.waitForLines(10);
  await chat.run.close();

  const resumed = await startChat(t, { box: chat.box, resumeSessionId: PARENT });
  resumed.send("and now?");
  await resumed.connection.requested("turn/start");
  resumed.emit(
    tokenUsage(PARENT, { turnId: "turn-1", input: 250, output: 12 }),
    turnCompleted(PARENT, { id: "turn-1", rootTurnId: "turn-1", status: "completed" }),
  );
  await resumed.waitForLines(3);
  await resumed.run.close();

  const row = (sessionId: string, { task, input, output }: { task: string; input: number; output: number }) => ({
    sessionId, turnId: uuid(), task, timestamp: isoDate(), model: "gpt-test",
    usage: { inputTokens: input, cachedInputTokens: 0, cacheWriteInputTokens: 0, outputTokens: output, reasoningOutputTokens: 0 },
  });
  t.check(await readCodexTurnUsage(chat.box.root), [
    row(PARENT, { task: "web-chat", input: 100, output: 5 }),
    row(CHILD, { task: "web-chat-subagent", input: 50, output: 2 }),
    row(PARENT, { task: "web-chat", input: 80, output: 4 }),
    row(PARENT, { task: "web-chat", input: 70, output: 3 }),
  ]);
});

// A lost run's usage row is reserved when its turn completes, and the run's
// messages end only once it is written. A resumed run on the same thread
// then reads it: its row is the delta from it (100, then 40), not a second
// 140 against an empty ledger.
void test("A resumed run's usage follows the lost run's row even when that row was slow to write", async (t) => {
  consoleLines(t, "warn");
  consoleLines(t, "error");
  let release: () => void = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  const usage = await import("../../../../src/core/codex-usage.js");
  const { createCodexAppChatBackend: create } = await t.mockImport<typeof Backend>("../../../../src/services/codex-app-server/chat/backend.ts", {
    "../../../../src/core/codex-usage.ts": {
      ...usage,
      appendCodexTurnUsage: async (...args: Parameters<typeof usage.appendCodexTurnUsage>) => { await held; await usage.appendCodexTurnUsage(...args); },
    },
  });
  const lost = await startChat(t, { create });
  lost.send("first");
  await lost.connection.requested("turn/start");
  lost.emit(tokenUsage(PARENT, { turnId: "turn-1", input: 100, output: 1 }), turnCompleted(PARENT, { id: "turn-1", rootTurnId: "turn-1", status: "completed" }));
  lost.connection.lose("code=1 signal=null");
  let endedEarly = false;
  void lost.ended.then(() => { endedEarly = true; });
  await new Promise((resolve) => setImmediate(resolve));
  const endedBeforeWrite = endedEarly;
  release();
  await lost.ended;

  const resumed = await startChat(t, { create, box: lost.box, resumeSessionId: PARENT });
  resumed.send("second");
  await resumed.connection.requested("turn/start");
  resumed.emit(tokenUsage(PARENT, { turnId: "turn-1", input: 140, output: 2 }), turnCompleted(PARENT, { id: "turn-1", rootTurnId: "turn-1", status: "completed" }));
  await resumed.waitForLines(3);
  await resumed.run.close();
  t.check({ endedBeforeWrite, rows: (await readCodexTurnUsage(lost.box.root)).map((row) => row.usage.inputTokens) }, { endedBeforeWrite: false, rows: [100, 40] });
});
