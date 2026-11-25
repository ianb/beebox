// # A finished sub-agent wakes an idle chat
//
// A Codex parent gets no signal when its sub-agent finishes, so the backend
// marks the settled task `wake: true` and the chat routes start one turn
// through the self-started path (`src/webapp/routes/chat/subagent-wake.ts`,
// plan:codex-chat-app-server). A busy chat gets no wake: the next turn carries
// the result instead. A settle without the mark never wakes.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, eventually, str } from "@ianbicking/tap-check/check";
import { once } from "node:events";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import { wakeForSubagent } from "../../../../src/webapp/routes/chat/subagent-wake.js";
import { ChatSessionRegistry } from "../../../../src/core/chat/session/registry/core.js";
import { createFakeChatBackend } from "../../../../src/services/claude-chat/core.js";
import { createEventBus } from "../../../../src/core/event-bus/core.js";
import { getSessionLogPath } from "../../../../src/core/chat/session/transcript-paths.js";
import type { TaskEvent } from "../../../../src/core/chat/message-types.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";
import { waitForRuns, plainTestPrompt } from "../../../helpers/chat-session-spawner-helpers.js";

const SESSION = "22222222-2222-4222-8222-222222222222";
const UNMARKED: TaskEvent = { phase: "settled", taskId: "child-1", status: "completed", description: "Build the reading view" };
const SETTLED: TaskEvent = { ...UNMARKED, wake: true };

async function setup(t: { teardown(fn: () => Promise<void> | void): void }) {
  const box = await makeTmpBox({ git: true });
  const backend = createFakeChatBackend();
  const registry = new ChatSessionRegistry(box.root, { backend, buildSessionOptions: () => ({ systemPrompt: plainTestPrompt, skipBootstrap: true }) });
  const eventBus = createEventBus(box.root);
  t.teardown(async () => { await registry.shutdown(); eventBus.close(); await box.cleanup(); });
  const logPath = getSessionLogPath(box.root, SESSION);
  await fs.mkdir(path.dirname(logPath), { recursive: true });
  await fs.writeFile(logPath, "{}\n");
  return { backend, registry, eventBus, session: registry.getOrCreate(SESSION) };
}

/** Text sent into a run, one block per line. */
function sentText(run: { sent: { type: string; text?: string }[][] } | undefined): string[] {
  return (run?.sent ?? []).map((content) => content.map((block) => block.text ?? block.type).join("\n"));
}

/** A chat whose run is live and ready: one turn has completed. */
async function readyChat(t: Parameters<typeof setup>[0]) {
  const chat = await setup(t);
  const done = once(chat.session, "done");
  await chat.session.send("hello");
  await waitForRuns(chat.backend, { count: 1, timeoutMs: 3000 });
  chat.backend.runs[0]?.emitResult();
  await done;
  return chat;
}

void test("An idle chat takes one wake turn whose input names the finished sub-agent", async (t) => {
  const { backend, registry, eventBus, session } = await readyChat(t);
  const waking = wakeForSubagent({ registry, eventBus, session, task: SETTLED });
  await eventually(() => (backend.runs[0]?.sent.length ?? 0) > 1, { label: "wake sent" });
  backend.runs[0]?.emitResult();
  await waking;
  t.check(sentText(backend.runs[0])[1], str`${any(String)}<background-wake at="${any(String)}" task="Build the reading view">The Bee Box started this turn by itself: a background sub-agent you started has finished.${any(String)}</background-wake>${any(String)}`);
});

void test("A busy chat, or a settle not marked for waking, takes no wake turn", async (t) => {
  const { backend, registry, eventBus, session } = await readyChat(t);
  await wakeForSubagent({ registry, eventBus, session, task: UNMARKED });
  const unmarked = backend.runs[0]?.sent.length;
  await session.send("still talking");
  await wakeForSubagent({ registry, eventBus, session, task: SETTLED });
  t.check({ unmarked, whileBusy: backend.runs[0]?.sent.length }, { unmarked: 1, whileBusy: 2 });
  backend.runs[0]?.emitResult();
});

// A turn's result starts draining the person's queued message: the drain
// takes it out of the queue, then waits for admission, while the session does
// not yet read as busy. A sub-agent settling in that gap must not wake the
// chat ahead of the person's message, which carries the result instead.
void test("A wake does not overtake the person's message while it is being drained", async (t) => {
  const { backend, registry, eventBus, session } = await readyChat(t);
  await session.send("build it");
  session.enqueue("the person's next message");
  let waking: Promise<void> | null = null;
  session.once("done", () => { queueMicrotask(() => { waking = wakeForSubagent({ registry, eventBus, session, task: SETTLED }); }); });
  backend.runs[0]?.emitResult();
  await eventually(() => waking !== null && (backend.runs[0]?.sent.length ?? 0) >= 3, { label: "queued message delivered" });
  await waking;
  t.check(sentText(backend.runs[0]).map((text) => text.split("\n").at(-1)), ["hello", "build it", "the person's next message"]);
  backend.runs[0]?.emitResult();
});
