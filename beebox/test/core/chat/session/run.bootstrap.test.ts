// # A run's bootstrap step runs first, and its failure does not stop the run
//
// `ChatSessionOptions.bootstrap` is the step a run takes before it starts the
// backend; in production the server passes the docs generator
// (plan:chat-docs-bootstrap-injection). A failing step is logged and the chat
// continues, whether the step throws before returning a promise or rejects.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { ChatSession } from "../../../../src/core/chat/session/run/core.js";
import type { ChatBootstrap } from "../../../../src/core/chat/session/options.js";
import { createFakeChatBackend } from "../../../../src/services/claude-chat/core.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";
import { consoleLines } from "../../../helpers/console-lines.js";

/** Sends one message with `bootstrap`, and reports what ran in which order. */
async function sendWith(t: Test, bootstrap: (calls: string[]) => ChatBootstrap): Promise<{ calls: string[]; log: string[] }> {
  const box = await makeTmpBox({ git: true });
  const backend = createFakeChatBackend();
  const calls: string[] = [];
  const start = backend.start.bind(backend);
  backend.start = (opts) => {
    calls.push("backend start");
    return start(opts);
  };
  const session = new ChatSession(box.root, { backend, bootstrap: bootstrap(calls) });
  t.teardown(async () => {
    session.stop();
    await box.cleanup();
  });
  // The session log is off in tests; the failure line is what this file checks.
  const previousLog = process.env["BBX_CHAT_SESSION_LOG"];
  process.env["BBX_CHAT_SESSION_LOG"] = "on";
  t.teardown(() => {
    if (previousLog === undefined) delete process.env["BBX_CHAT_SESSION_LOG"];
    else process.env["BBX_CHAT_SESSION_LOG"] = previousLog;
  });
  const lines = consoleLines(t, "log");
  await session.send("hello");
  return {
    calls: calls.map((call) => call.replace(box.root, "<box>")),
    log: lines().filter((line) => line.includes("bootstrap")),
  };
}

void test("The step runs once, with the box root, before the backend starts", async (t) => {
  t.check(
    await sendWith(t, (calls) => async (boxRoot) => {
      calls.push(`bootstrap ${boxRoot}`);
    }),
    { calls: ["bootstrap <box>", "backend start"], log: [] },
  );
});

// After an engine upgrade the step rewrites the agent guide. The run must carry
// the new text: the harness is told not to load the file itself.
void test("The run gets the instructions the step wrote", async (t) => {
  const box = await makeTmpBox({ git: true });
  await box.write("AGENTS.md", "old guide\n");
  const backend = createFakeChatBackend();
  const session = new ChatSession(box.root, { backend, engine: "claude", bootstrap: () => box.write("AGENTS.md", "new guide\n") });
  t.teardown(async () => {
    session.stop();
    await box.cleanup();
  });
  await session.send("hello");
  t.check(backend.lastRun()?.startOptions.boxInstructions?.split("\n").at(-1), "new guide");
});

void test("A step that throws before returning a promise is logged, and the run starts", async (t) => {
  t.check(
    await sendWith(t, () => () => {
      throw new Error("sync failure");
    }),
    { calls: ["backend start"], log: ["[ChatSession:start] bootstrap failed (continuing): sync failure"] },
  );
});

void test("A step that rejects is logged, and the run starts", async (t) => {
  t.check(
    await sendWith(t, () => async () => {
      throw new Error("async failure");
    }),
    { calls: ["backend start"], log: ["[ChatSession:start] bootstrap failed (continuing): async failure"] },
  );
});
