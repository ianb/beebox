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
// It uses the real `~/.codex` (the suite's isolated Codex home has no login),
// as a dev box does, and skips the plugin install so it leaves that home's
// config alone. Expect two to four minutes on the cheapest Codex tier.

import { test, type Test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, containing, eventually } from "@ianbicking/tap-check/check";
import { existsSync } from "node:fs";
import { randomInt } from "node:crypto";
import { userInfo } from "node:os";
import { join } from "node:path";
import Sharp from "sharp";
import { createCodexAppChatBackend } from "../../../../src/services/codex-app-server/chat/backend.js";
import type { ChatBackendRun, ChatContentBlock } from "../../../../src/services/claude-chat-types.js";
import { buildScriptEnv } from "../../../../src/core/script-env/core.js";
import { resolveProcedureModel } from "../../../../src/shared/agent-models.js";
import { makeTmpBox, type TmpBox } from "../../../helpers/test-helpers.js";
import { line } from "./harness.js";

const realCodexHome = join(userInfo().homedir, ".codex");
const skipReason = process.env["BBX_TEST_REAL_CODEX"] !== "1"
  ? "set BBX_TEST_REAL_CODEX=1 to run real Codex calls"
  : existsSync(join(realCodexHome, "auth.json")) ? null : `no Codex login at ${realCodexHome}`;
const skip = skipReason === null ? false : `codex-chat-real: ${skipReason}`;

const MODEL = resolveProcedureModel({ engine: "codex", model: "efficient" });
const TURN_MS = 120_000;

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
    systemPrompt: "This is an automated test. Follow the person's instructions exactly and keep replies short.",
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

async function closeChat(chat: RealChat): Promise<void> {
  await chat.run.close();
  await chat.ended;
}

const text = (value: string): ChatContentBlock => ({ type: "text", text: value });

// ## A sub-agent outlives its parent's turn and settles; its reply reaches the next turn
//
// The parent starts a sub-agent and ends its turn at once. The strip's task
// starts, then settles `completed`, and the level empties. The sub-agent's
// last message is a note the backend puts before the next turn, so the parent
// can quote a word only the sub-agent produced.
void test("A sub-agent outlives its parent's turn and settles; its reply reaches the next turn", { skip, timeout: 600_000 }, async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const chat = await startRealChat(t, { box });
  const word = `heron${String(randomInt(1000, 9999))}`;

  await chat.turn([text(
    `Use spawn_agent to start one sub-agent whose whole task is: reply with exactly the word ${word} and nothing else. ` +
    "Do not wait for it and do not tell me the word; end your turn right after starting it with one short line.",
  )]);
  // The task starts during the parent's turn; its id is the child thread's.
  t.check(chat.lines, containing([any(String).matches(/^task started \S+ running /)]));
  const taskId = chat.lines.find((l) => l.startsWith("task started "))?.split(" ")[2] ?? "";

  await chat.waitFor((lines) => lines.at(-1) === "level []", { label: "the sub-agent settled and the level emptied", timeoutMs: 240_000 });
  t.check(chat.lines.filter((l) => l.startsWith(`task settled ${taskId} `)), [any(String).startsWith(`task settled ${taskId} completed `)]);

  const reply = await chat.turn([text("What exact word did the sub-agent reply with? Answer from what you were told; do not run anything.")]);
  t.check(reply, any(String).includes(word));
  await closeChat(chat);
});

// ## A fresh run that resumes the thread still knows what was said
//
// The fact is only in the conversation, never in the instructions, so the
// second run can quote it only by resuming the first run's thread.
void test("A fresh run that resumes the thread still knows what was said", { skip, timeout: 600_000 }, async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const codeWord = `periwinkle-${String(randomInt(1000, 9999))}`;

  const first = await startRealChat(t, { box });
  await first.turn([text(`Remember this: the code word is ${codeWord}. Reply only OK.`)]);
  const threadId = first.sessionId();
  await closeChat(first);

  const second = await startRealChat(t, { box, resumeSessionId: threadId });
  const reply = await second.turn([text("What is the code word I gave you? Reply with only the code word.")]);
  t.check(second.sessionId(), threadId);
  t.check(reply, any(String).includes(codeWord));
  await closeChat(second);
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
