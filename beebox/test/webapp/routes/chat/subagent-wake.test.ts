// # A finished sub-agent wakes an idle chat
//
// A Codex parent gets no signal when its sub-agent finishes, so the backend
// marks the settled task `wake: true` and the chat routes start one turn
// through the self-started path (`src/webapp/routes/chat/subagent-wake.ts`,
// plan:codex-chat-app-server). A busy chat gets no wake: the next turn carries
// the result instead. A settle without the mark never wakes.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { any, str } from "@ianbicking/tap-check/check";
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

void test("An idle chat takes one wake turn whose input names the finished sub-agent", async (t) => {
  const { backend, registry, eventBus, session } = await setup(t);
  const waking = wakeForSubagent({ registry, eventBus, session, task: SETTLED });
  await waitForRuns(backend, { count: 1, timeoutMs: 3000 });
  backend.runs[0]?.emitResult();
  await waking;
  const sent = backend.runs[0]?.sent.flat().map((block) => (block.type === "text" ? block.text : block.type)).join("\n") ?? "";
  t.check(sent, str`${any(String)}<background-wake at="${any(String)}" task="Build the reading view">The Bee Box started this turn by itself: a background sub-agent you started has finished.${any(String)}</background-wake>${any(String)}`);
});

void test("A busy chat, or a settle not marked for waking, takes no wake turn", async (t) => {
  const { backend, registry, eventBus, session } = await setup(t);
  await wakeForSubagent({ registry, eventBus, session, task: UNMARKED });
  const unmarked = backend.runs.length;
  await session.send("still talking");
  await waitForRuns(backend, { count: 1, timeoutMs: 3000 });
  await wakeForSubagent({ registry, eventBus, session, task: SETTLED });
  t.check({ unmarked, whileBusy: backend.runs[0]?.sent.length }, { unmarked: 0, whileBusy: 1 });
  backend.runs[0]?.emitResult();
});
