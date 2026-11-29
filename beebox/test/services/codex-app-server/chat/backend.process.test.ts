// # The Codex chat backend against an app-server process
//
// The same backend the chat uses, over the real stdio transport, against the
// fake app-server process (`fake-app-server.ts`, `script` mode). Frame order
// is exercised in the in-process tests (`chat-run*.test.ts`); these show the
// process path: one turn end to end, and a failed start followed by a fresh
// run.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { eventually } from "@ianbicking/tap-check/check";
import { createCodexAppChatBackend } from "../../../../src/services/codex-app-server/chat/backend.js";
import type { ChatBackendRun } from "../../../../src/services/claude-chat-types.js";
import { makeTmpBox, type TmpBox } from "../../../helpers/test-helpers.js";
import { consoleLines } from "../../../helpers/console-lines.js";
import { line } from "./harness.js";
import { fakeScriptEnv, installFakeCodexAppServer, type FakeScript } from "../fake-app-server.js";
import { agentMessage, threadResponse, tokenUsage, turnCompleted, turnResponse, turnStarted } from "./frames.js";

async function withFakeBinary(t: Test): Promise<TmpBox> {
  const box = await makeTmpBox();
  const previous = installFakeCodexAppServer(box.root);
  t.teardown(async () => {
    if (previous === undefined) delete process.env["BBX_CODEX_BINARY"];
    else process.env["BBX_CODEX_BINARY"] = previous;
    await box.cleanup();
  });
  return box;
}

function start(t: Test, { box, env }: { box: TmpBox; env: Record<string, string> }): { run: ChatBackendRun; lines: Promise<string[]>; seen: string[] } {
  const backend = createCodexAppChatBackend({ ensurePlugin: async () => {} });
  const run = backend.start({ cwd: box.root, systemPrompt: "Be brief.", model: "gpt-test", env: { ...env, CODEX_HOME: process.env["CODEX_HOME"] } });
  t.teardown(() => run.abort());
  const seen: string[] = [];
  const lines = (async () => {
    for await (const message of run.messages) if ("provider" in message) seen.push(line(message.message));
    return seen;
  })();
  return { run, lines, seen };
}

const P = "thr-parent";
const oneTurn: FakeScript = {
  "thread/start": [{ result: threadResponse(P) }],
  "turn/start": [{
    result: turnResponse("turn-1"),
    followUps: [
      turnStarted(P, { id: "turn-1", rootTurnId: "turn-1" }),
      agentMessage(P, { turnId: "turn-1", id: "m-1", text: "Hello from the fake" }),
      tokenUsage(P, { turnId: "turn-1", input: 10, output: 2 }),
      turnCompleted(P, { id: "turn-1", rootTurnId: "turn-1", status: "completed" }),
    ],
  }],
};

void test("One turn end to end through an app-server process", async (t) => {
  consoleLines(t, "warn");
  const box = await withFakeBinary(t);
  const { run, lines } = start(t, { box, env: fakeScriptEnv(oneTurn) });
  run.send([{ type: "text", text: "hi" }]);
  await run.close();
  t.check(await lines, ["init thr-parent", "user hi", "assistant Hello from the fake", "result completed error=false"]);
});

// The process exits during startup: one session-start failure, the run ends,
// and a second run (what the session starts on the next send) works.
void test("A process that dies during startup fails the run; the next run starts fresh", async (t) => {
  const errors = consoleLines(t, "error");
  consoleLines(t, "warn");
  const box = await withFakeBinary(t);
  const failed = start(t, { box, env: { FAKE_APP_SERVER_MODE: "exit-on-request" } });
  failed.run.send([{ type: "text", text: "lost" }]);
  t.check(await failed.lines, [
    "result failed error=true phase=session-start: Could not start codex session: Codex app-server connection lost (code=3 signal=null)",
  ]);
  // Which of the two paths sees the loss first varies; the log holds both lines.
  t.check(errors().map((entry) => entry.split("\n")[0]).toSorted(), [
    "[codex-app-chat] Codex chat app-server exited unexpectedly (thread not started): code=3 signal=null stderr=",
    "[codex-chat] session-start failure: Codex app-server connection lost (code=3 signal=null)",
  ]);
  const fresh = start(t, { box, env: fakeScriptEnv(oneTurn) });
  fresh.run.send([{ type: "text", text: "again" }]);
  await fresh.run.close();
  t.check(await fresh.lines, ["init thr-parent", "user again", "assistant Hello from the fake", "result completed error=false"]);
});

// `turn/interrupt` ends the turn but not a command it started; with no
// sub-agent live the run closes normally, so the process (and the command)
// goes away. `messages` ends only after the process has exited, and no
// failure frame is published: the result is the turn's own.
void test("Stop with no sub-agent ends the run and its process, with no failure frame", async (t) => {
  consoleLines(t, "warn");
  const box = await withFakeBinary(t);
  const stopped: FakeScript = {
    "thread/start": [{ result: threadResponse(P) }],
    "turn/start": [{ result: turnResponse("turn-1"), followUps: [turnStarted(P, { id: "turn-1", rootTurnId: "turn-1" })] }],
    "turn/interrupt": [{ result: {}, followUps: [turnCompleted(P, { id: "turn-1", rootTurnId: "turn-1", status: "interrupted" })] }],
  };
  const { run, lines, seen } = start(t, { box, env: fakeScriptEnv(stopped) });
  run.send([{ type: "text", text: "sleep 30" }]);
  // Stop once the turn is running (before its id is known, the interrupt waits for it).
  await eventually(() => seen.includes("user sleep 30"), { label: "turn running" });
  await run.interrupt();
  t.check({ lines: await lines, closed: run.closed }, {
    lines: ["init thr-parent", "user sleep 30", "result interrupted error=true: Codex turn was interrupted"],
    closed: true,
  });
});
