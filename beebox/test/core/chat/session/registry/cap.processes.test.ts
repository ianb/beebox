// # Idle eviction leaves no process behind
//
// The real Agent SDK runs a stub in place of the Claude Code binary: it starts
// child processes, as a turn's background commands do, answers one message,
// and then goes idle. After the idle sweep, neither it nor a child may remain.
// No model is called. Detached children are not covered: nothing here or in
// the SDK signals a process group.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { readFile, writeFile } from "node:fs/promises";
import { once } from "node:events";
import { query, type SDKMessage, type SDKUserMessage } from "@anthropic-ai/claude-agent-sdk";
import { ChatSessionRegistry } from "../../../../../src/core/chat/session/registry/core.js";
import { buildQueryOptions, createFakeChatBackend } from "../../../../../src/services/claude-chat/core.js";
import { buildRunFromQuery } from "../../../../../src/services/claude-chat/claude-run.js";
import { createAsyncIterableQueue } from "../../../../../src/services/claude-chat-queue.js";
import type { ChatBackend } from "../../../../../src/services/claude-chat-types.js";
import { plainTestPrompt } from "../../../../helpers/chat-session-spawner-helpers.js";
import { makeTmpBox } from "../../../../helpers/test-helpers.js";

/** `onEndOfInput` is what the stub does when its input closes: the one thing a real harness may or may not do. */
function stubHarness(pidFile: string, onEndOfInput: string): string {
  return `
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { createInterface } from "node:readline";

const children = [1, 2].map(() => spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" }));
writeFileSync(${JSON.stringify(pidFile)}, JSON.stringify([process.pid, ...children.map((child) => child.pid)]));
const finish = () => { for (const child of children) child.kill("SIGKILL"); process.exit(0); };
process.on("SIGTERM", finish);
setInterval(() => {}, 1000);

// The SDK ends a session unless the harness confirms what the initialize request set.
const applied = Object.fromEntries(["hooks", "plugins", "managed_settings", "settings", "disallowed_tools", "additional_directories", "code_running_mcp_tools"].map((name) => [name + "_applied", true]));
const session_id = "00000000-0000-4000-8000-000000000001";
const send = (message) => process.stdout.write(JSON.stringify(message) + "\\n");
const lines = createInterface({ input: process.stdin });
lines.on("line", (line) => {
  const message = JSON.parse(line);
  if (message.type === "control_request") {
    send({ type: "control_response", response: { subtype: "success", request_id: message.request_id, response: { commands: [], agents: [], models: [], ...applied } } });
  }
  if (message.type === "user") {
    send({ type: "system", subtype: "init", session_id });
    send({ type: "result", subtype: "success", session_id, is_error: false, result: "done" });
  }
});
lines.on("close", () => { ${onEndOfInput} });
`;
}

function stubBackend(executable: string): ChatBackend {
  return {
    ...createFakeChatBackend(),
    load: async () => {},
    prewarm: async () => {},
    start(opts) {
      const inputQueue = createAsyncIterableQueue<SDKUserMessage>();
      const messageQueue = createAsyncIterableQueue<SDKMessage>();
      const { queryOptions, sessionIdFilePath } = buildQueryOptions(opts);
      const q = query({ prompt: inputQueue.iterable, options: { ...queryOptions, pathToClaudeCodeExecutable: executable } });
      return buildRunFromQuery({ q, opts, inputQueue, messageQueue, sessionIdFilePath });
    },
  };
}

function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (_e) {
    return false;
  }
}

/** Pids still alive once all are gone or the wait runs out. */
async function survivors(pids: number[]): Promise<number[]> {
  for (let i = 0; i < 300 && pids.some(isAlive); i += 1) await new Promise((r) => setTimeout(r, 50));
  return pids.filter(isAlive);
}

async function evictAfterOneTurn(t: Test, onEndOfInput: string) {
  const box = await makeTmpBox({ git: true });
  const pidFile = box.path(".beebox-stub-pids.json");
  const executable = box.path("stub-harness.mjs");
  await writeFile(executable, stubHarness(pidFile, onEndOfInput));
  let clock = 1_000;
  const registry = new ChatSessionRegistry(box.root, {
    backend: stubBackend(executable),
    idleTimeoutMs: 10_000,
    buildSessionOptions: () => ({ systemPrompt: plainTestPrompt, closeGraceMs: 500 }),
    now: () => clock,
  });
  let pids: number[] = [];
  t.teardown(async () => {
    for (const pid of pids.filter(isAlive)) process.kill(pid, "SIGKILL");
    await registry.shutdown();
    await box.cleanup();
  });

  const session = registry.createNew();
  const done = once(session, "done");
  await session.send("hello");
  await done;
  pids = JSON.parse(await readFile(pidFile, "utf8"));
  t.check([pids.length, pids.every(isAlive)], [3, true]);

  clock = 60_000;
  registry.sweepIdle();
  t.check(registry.size(), 0);
  t.check(await survivors(pids), []);
}

void test("A harness that exits when its input closes leaves no process", async (t) => {
  await evictAfterOneTurn(t, "finish();");
});

void test("A harness that stays after its input closes is ended, with its children", async (t) => {
  await evictAfterOneTurn(t, "");
});
