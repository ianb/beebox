// # Codex chat backend against the real binary — opt-in
//
// Every other backend test drives a fake connection. This file runs the real
// `codex app-server` with the developer's Codex login, because only the real
// binary shows whether a sub-agent is announced and settles, whether a resumed
// thread keeps what was said, and whether an image reaches the model
// (plan:codex-chat-app-server, Track 4).
//
// **Skipped by default**: real calls cost money and change their answers
// (docs/testing/real-models.md). Run it with
// `BBX_TEST_REAL_CODEX=1 pnpm exec tap test/services/codex-app-server/chat/backend.real-codex.test.ts`.
// It uses Bee Box's own Codex home (the suite's isolated one has no login), as a
// dev box does, and skips the plugin install so it leaves that home's config
// alone. It never uses `~/.codex`, whose threads the ChatGPT app lists. Expect three to six minutes on the cheapest Codex tier.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, eventually, str } from "@ianbicking/tap-check/check";
import { isRecord } from "../../../../src/shared/is-record.js";
import { existsSync } from "node:fs";
import { randomInt } from "node:crypto";
import { userInfo } from "node:os";
import { join } from "node:path";
import Sharp from "sharp";
import { createCodexAppChatBackend } from "../../../../src/services/codex-app-server/chat/backend.js";
import type { ChatBackendRun, ChatContentBlock } from "../../../../src/services/claude-chat-types.js";
import { buildScriptEnv } from "../../../../src/core/script-env/core.js";
import { dedicatedCodexHome } from "../../../../src/lib/codex-home.js";
import { resolveProcedureModel } from "../../../../src/shared/agent-models.js";
import { makeTmpBox, type TmpBox } from "../../../helpers/test-helpers.js";
import { line } from "./harness.js";
import { ChatSessionRegistry } from "../../../../src/core/chat/session/registry/core.js";
import { createEventBus } from "../../../../src/core/event-bus/core.js";
import type { ChatMessage, ChatMessageResult, TaskEvent } from "../../../../src/core/chat/message-types.js";
import { wakeOnSettledSubagents } from "../../../../src/webapp/routes/chat/subagent-wake.js";
import { AppServerTransport, type ConnectAppServer } from "../../../../src/services/codex-app-server/transport.js";
import { createCodexSdkSession } from "../../../../src/services/codex-sdk-session/core.js";

const realCodexHome = dedicatedCodexHome(userInfo().homedir);
const skipReason = process.env["BBX_TEST_REAL_CODEX"] !== "1"
  ? "set BBX_TEST_REAL_CODEX=1 to run real Codex calls"
  : existsSync(join(realCodexHome, "auth.json")) ? null : `no Codex login at ${realCodexHome} (setup: docs/server/configuration.md, "A separate Codex home")`;
const skip = skipReason === null ? false : `codex-chat-real: ${skipReason}`;

const MODEL = resolveProcedureModel({ engine: "codex", model: "efficient" });
const TURN_MS = 120_000;
const SYSTEM_PROMPT = "This is an automated test. Follow the person's instructions exactly and keep replies short.";

interface RealChat {
  run: ChatBackendRun;
  lines: string[];
  ended: Promise<void>;
  /** Send, wait for this turn's result, and return the turn's assistant text. */
  turn(content: ChatContentBlock[]): Promise<string>;
  waitFor(pred: (lines: string[]) => boolean, wait: { label: string; timeoutMs: number }): Promise<void>;
  sessionId(): string;
}

async function startRealChat(t: Test, opts: { box: TmpBox; resumeSessionId?: string }): Promise<RealChat> {
  const { box, resumeSessionId } = opts;
  const backend = createCodexAppChatBackend({ ensurePlugin: async () => {} });
  const env = { ...await buildScriptEnv(box.root), CODEX_HOME: realCodexHome };
  const run = backend.start({
    engine: "codex",
    cwd: box.root,
    systemPrompt: SYSTEM_PROMPT,
    model: MODEL,
    env,
    ...(resumeSessionId === undefined ? {} : { resumeSessionId }),
  });
  t.teardown(() => run.abort());
  const lines: string[] = [];
  const ended = (async () => {
    for await (const message of run.messages) {
      if (!("provider" in message)) throw new TypeError("the Codex backend published an SDK message");
      lines.push(line(message.message));
    }
  })();
  const waitFor = async (pred: (lines: string[]) => boolean, wait: { label: string; timeoutMs: number }): Promise<void> => {
    await eventually(() => pred(lines), { ...wait, intervalMs: 200 });
  };
  const results = (): number => lines.filter((l) => l.startsWith("result ")).length;
  return {
    run, lines, ended, waitFor,
    turn: async (content) => {
      const from = lines.length;
      const before = results();
      run.send(content);
      await waitFor(() => results() > before, { label: "the turn's result", timeoutMs: TURN_MS });
      const turnLines = lines.slice(from);
      const result = turnLines.find((l) => l.startsWith("result "));
      if (result !== "result completed error=false") throw new Error(`turn failed: ${String(result)}`);
      return turnLines.filter((l) => l.startsWith("assistant ")).map((l) => l.slice("assistant ".length)).join("\n");
    },
    sessionId: () => {
      const init = lines.find((l) => l.startsWith("init "));
      if (init === undefined) throw new Error("no init line");
      return init.slice("init ".length);
    },
  };
}

/** The text parts of a `turn/start` input, joined. */
function inputText(params: object): string {
  const input = isRecord(params) ? params["input"] : undefined;
  return Array.isArray(input) ? input.map((part: unknown) => (isRecord(part) && typeof part["text"] === "string" ? part["text"] : "")).join("\n") : "";
}

/** A real connection that also records the text of each `turn/start` input. */
function recordingTurnInputs(turnInputs: string[]): ConnectAppServer {
  return (options) => {
    const transport = new AppServerTransport(options);
    return {
      exited: transport.exited,
      initialize: (clientInfo) => transport.initialize(clientInfo),
      notify: (method, params) => { transport.notify(method, params); },
      onNotification: (listener) => transport.onNotification(listener),
      onLoss: (listener) => transport.onLoss(listener),
      close: () => { transport.close(); },
      abandon: (reason) => { transport.abandon(reason); },
      request: (request) => {
        if (request.operation === "turn/start") turnInputs.push(inputText(request.params));
        return transport.request(request);
      },
    };
  };
}

async function closeChat(chat: RealChat): Promise<void> {
  await chat.run.close();
  await chat.ended;
}

const text = (value: string): ChatContentBlock => ({ type: "text", text: value });

// ## A sub-agent outlives its parent's turn, and its result wakes the chat
//
// Through a real chat session with the chat routes' own wake wiring
// (`wakeOnSettledSubagents`, which `register.ts` calls). The parent starts a
// sub-agent and ends its turn; its result comes first. The sub-agent waits,
// then writes a number of its own choosing to a file and replies with it.
// With no further message, the chat takes one turn by itself. That turn's
// input to Codex, recorded at the connection, carries the sub-agent's note
// with the number the test reads from the file, so the note is the source;
// and the reply names it.
void test("A sub-agent outlives its parent's turn, and its result wakes the chat with a value only it knew", { skip, timeout: 600_000 }, async (t) => {
  const box = await makeTmpBox({ git: true });
  const previousHome = process.env["CODEX_HOME"];
  // The session's preflight checks the Codex login in this process's Codex home.
  process.env["CODEX_HOME"] = realCodexHome;
  const turnInputs: string[] = [];
  const backend = createCodexAppChatBackend({ ensurePlugin: async () => {}, connect: recordingTurnInputs(turnInputs) });
  const registry = new ChatSessionRegistry(box.root, {
    backend,
    buildSessionOptions: () => ({ systemPrompt: async () => SYSTEM_PROMPT, extraEnv: { CODEX_HOME: realCodexHome } }),
  });
  const eventBus = createEventBus(box.root);
  t.teardown(async () => {
    await registry.shutdown();
    eventBus.close();
    if (previousHome === undefined) delete process.env["CODEX_HOME"];
    else process.env["CODEX_HOME"] = previousHome;
    await box.cleanup();
  });
  const session = registry.createNew({ engine: "codex", model: MODEL });
  const events: string[] = [];
  const replies: string[] = [];
  let turnText = "";
  session.on("message", (msg: ChatMessage) => {
    if (msg.type === "assistant") turnText += msg.message.content.map((block) => block.text ?? "").join("");
  });
  session.on("done", (msg: ChatMessageResult) => { events.push(`result ${msg.subtype}`); replies.push(turnText); turnText = ""; });
  session.on("task", (task: TaskEvent) => { events.push(`task ${task.phase}${task.status === undefined ? "" : ` ${task.status}`}`); });
  wakeOnSettledSubagents({ registry, eventBus, session });

  await session.send(
    "Use spawn_agent to start one sub-agent whose whole task is: run `sleep 20`, then choose a random 8-digit number, " +
    "write exactly that number to the file subagent-result.txt in the current directory, and reply with only that number. " +
    "Do not wait for it and do not guess the number; end your turn right after starting it with one short line.",
  );
  await eventually(() => replies.length >= 2, { label: "the parent's result, then one turn the chat took by itself", timeoutMs: 360_000, intervalMs: 500 });
  const number = (await box.read("subagent-result.txt")).trim();
  t.check(number, any(String).matches(/^\d{8}$/));
  // The parent's own result came before the sub-agent settled; the wake turn after.
  t.check(events.filter((event) => event.startsWith("result") || event.startsWith("task started") || event.startsWith("task settled")), [
    "task started running", "result completed", "task settled completed", "result completed",
  ]);
  // The wake turn's input opens with the sub-agent's note, which holds the number.
  t.check(turnInputs[1], str`<chat-app>\n<subagent-result thread="${any(String)}" status="completed">${any(String)}${number}${any(String)}`);
  t.check(replies[1], any(String).includes(number));
});

// ## A thread made by `codex exec` continues in the app-server backend
//
// Existing Codex chats were made by `codex exec` (the SDK path batch runs
// still use). The fact is only in that thread's conversation, never in the
// instructions, so the app-server run can quote it only by resuming it.
void test("A thread made by codex exec continues in the app-server backend", { skip, timeout: 600_000 }, async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const codeWord = `periwinkle-${String(randomInt(1000, 9999))}`;
  const env = { ...await buildScriptEnv(box.root), CODEX_HOME: realCodexHome };
  const exec = createCodexSdkSession({ cwd: box.root, systemPrompt: SYSTEM_PROMPT, model: MODEL, env, turnTimeoutMs: TURN_MS, analytics: false, connectedApps: false });
  const first = await exec.run({ input: `Remember this: the code word is ${codeWord}. Reply only OK.` });
  t.check(first.status, "completed");

  const resumed = await startRealChat(t, { box, resumeSessionId: first.sessionId });
  const reply = await resumed.turn([text("What is the code word I gave you? Reply with only the code word.")]);
  t.check(resumed.sessionId(), first.sessionId);
  t.check(reply, any(String).includes(codeWord));
  await closeChat(resumed);
});

// ## An image reaches the model
void test("An image reaches the model", { skip, timeout: 600_000 }, async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const png = await Sharp({ create: { width: 64, height: 64, channels: 3, background: { r: 255, g: 0, b: 0 } } }).png().toBuffer();

  const chat = await startRealChat(t, { box });
  const reply = await chat.turn([
    { type: "image", source: { type: "base64", media_type: "image/png", data: png.toString("base64") } },
    text("What single color fills this image? Answer with one lowercase word."),
  ]);
  t.check(reply.toLowerCase(), any(String).includes("red"));
  await closeChat(chat);
});
