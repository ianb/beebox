// # Condensing a quiet chat, and what ends it
//
// `ChatSessionRegistry` condenses a large chat that has been quiet for 50
// minutes (`src/core/chat/session/condense/`, Track 3 of plan:fast-cheap-box).
// Two processes on one engine session would each write their own continuation,
// so a message ends a running condense and waits for its process to exit.
//
// The clock is moved by hand. The fake backend's compaction ends only when the
// test says its process is gone.
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { eventually } from "@ianbicking/tap-check/check";
import { once } from "node:events";
import { appendFile, mkdir, readFile, stat, utimes, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { ChatSessionRegistry } from "../../../../../src/core/chat/session/registry/core.js";
import { getSessionLogPath } from "../../../../../src/core/chat/session/transcript-paths.js";
import { createFakeChatBackend, type FakeChatBackend, type FakeChatBackendRun } from "../../../../../src/services/claude-chat/core.js";
import type { CompactionOutcome } from "../../../../../src/services/claude-chat-types.js";
import { plainTestPrompt } from "../../../../helpers/chat-session-spawner-helpers.js";
import { consoleLines } from "../../../../helpers/console-lines.js";
import { makeTmpBox } from "../../../../helpers/test-helpers.js";

const ID = "11111111-1111-4111-8111-111111111111";
const MINUTE = 60_000;
const COMPACTED: CompactionOutcome = { kind: "compacted", beforeTokens: 150_000, afterTokens: 5_000 };
const STOPPED: CompactionOutcome = { kind: "not-compacted", detail: "Claude Code process exited with code 143" };
/** When the person's last turn was written, as the chat lists read it. */
const LAST_ACTIVITY = new Date("2026-12-24T10:00:00.000Z");

/** The main agent's call: 150,000 prompt tokens, nearly all from the cache. */
function modelCall(): SDKMessage {
  // eslint-disable-next-line no-restricted-syntax -- test-only: the fields the context reader and the chat adapter take, of the SDK's large union
  return {
    type: "assistant", session_id: ID, parent_tool_use_id: null,
    message: { id: "m1", role: "assistant", model: "claude-opus-5-6", content: [], usage: {
      input_tokens: 2, output_tokens: 9, cache_read_input_tokens: 149_000, cache_creation_input_tokens: 998,
      cache_creation: { ephemeral_1h_input_tokens: 998, ephemeral_5m_input_tokens: 0 },
    } },
  } as unknown as SDKMessage;
}

/** A registry with one large chat, its turn just over and its transcript on disk. */
async function quietChat(t: { teardown: (fn: () => Promise<void>) => void }) {
  const box = await makeTmpBox();
  const transcript = getSessionLogPath(box.root, ID);
  await mkdir(dirname(transcript), { recursive: true });
  await writeFile(transcript, "{}\n");
  const clock = { minutes: 0 };
  const backend = createFakeChatBackend();
  const registry = new ChatSessionRegistry(box.root, {
    backend, now: () => clock.minutes * MINUTE, buildSessionOptions: () => ({ systemPrompt: plainTestPrompt }),
  });
  t.teardown(async () => {
    for (const compaction of backend.compactions) compaction.finish(STOPPED);
    await registry.shutdown();
    await box.cleanup();
  });
  /** The next run the backend opens, answered. */
  const answer = async (run: FakeChatBackendRun | undefined): Promise<void> => {
    const done = once(registry.getOrCreate(ID), "done");
    run?.emitMessage(modelCall());
    run?.emitResult();
    await done;
  };
  await registry.getOrCreate(ID).send("first");
  await answer(backend.runs[0]);
  await utimes(transcript, LAST_ACTIVITY, LAST_ACTIVITY);
  /** Sweep at this minute, as the registry's timer does. */
  const sweepAt = (minutes: number): void => { clock.minutes = minutes; registry.sweepIdle(); };
  /** Counts engine loads from here on. A condense that starts always loads, even if it is stopped at once. */
  const loads = { count: 0 };
  backend.load = async () => { loads.count += 1; };
  return { box, registry, backend, transcript, sweepAt, answer, loads };
}

/** The text of every message a run was sent, without the snapshot in front. */
function sentTo(run: FakeChatBackendRun | undefined): string[] {
  return (run?.sent ?? []).map((blocks) => blocks.map((block) => (block.type === "text" ? block.text.split("\n").slice(1).join("\n") : "")).join(""));
}

void test("a quiet chat is condensed once, and nothing says it was active", async (t) => {
  const { box, registry, backend, transcript, sweepAt, loads } = await quietChat(t);
  sweepAt(11);
  sweepAt(51);
  const compaction = await eventually(() => backend.compactions[0] ?? false, { label: "the condense starts" });
  // The chat's own session, on the model that wrote its cache.
  const { engine, cwd, model } = compaction.startOptions;
  t.check({ session: compaction.sessionId, engine, cwd, model }, { session: ID, engine: "claude", cwd: box.root, model: backend.runs[0]?.startOptions.model });
  await appendFile(transcript, "{}\n");
  compaction.finish(COMPACTED);
  await eventually(async () => (await stat(transcript)).mtime.getTime() === LAST_ACTIVITY.getTime(), { label: "the chat keeps its last activity" });
  sweepAt(52);
  sweepAt(54);
  await registry.shutdown();
  // One condense, no chat run for it, and no turn recorded beyond the person's own.
  const turns = (await readFile(join(box.root, ".beebox/turns.jsonl"), "utf8")).trim().split("\n");
  t.check({ condenses: loads.count, runs: backend.runs.length, turns: turns.length }, { condenses: 1, runs: 1, turns: 1 });
});

void test("a chat with a live background task is left alone", async (t) => {
  const { registry, backend, sweepAt, loads } = await quietChat(t);
  backend.runs[0]?.emitBackgroundTasks(["Index the photos"]);
  await eventually(() => registry.peek(ID)?.isWorkingInBackground() === true, { label: "the task is live" });
  sweepAt(11);
  sweepAt(51);
  // Waits for a condense, had one started; it always loads the engine first.
  await registry.condenser.endAll();
  t.check(loads.count, 0);
  backend.runs[0]?.emitBackgroundTasks([]);
  await eventually(() => registry.peek(ID)?.isWorkingInBackground() === false, { label: "the task is over" });
});

void test("a deleted chat is left alone", async (t) => {
  const { registry, sweepAt, loads } = await quietChat(t);
  sweepAt(11);
  registry.deletion.begin(ID);
  sweepAt(51);
  await registry.shutdown();
  t.check(loads.count, 0);
});

void test("messages sent while the condense closes wait for its exit, then arrive once and in order", async (t) => {
  const { registry, backend, sweepAt, answer } = await quietChat(t);
  sweepAt(11);
  sweepAt(51);
  const compaction = await eventually(() => backend.compactions[0] ?? false, { label: "the condense starts" });
  const session = registry.getOrCreate(ID);
  const sent = session.send("second");
  await eventually(() => compaction.stopped, { label: "the message stops the condense" });
  t.check(session.isBusy(), true);
  session.enqueue("third");
  // Still closing: no second process on this session.
  t.check(backend.runs[1], undefined);

  compaction.finish(STOPPED);
  t.check(await sent, true);
  await answer(backend.runs[1]);
  await eventually(() => backend.runs[1]?.sent.length === 2, { label: "the queued message goes out" });
  t.check({ first: sentTo(backend.runs[0]), next: sentTo(backend.runs[1]), runs: backend.runs.length }, { first: ["first"], next: ["second", "third"], runs: 2 });
});

/** Hold the condense at its first engine load. The chat's own run loads after it. */
function holdOpening(backend: FakeChatBackend): { opening: () => boolean; open: () => void } {
  let release: (() => void) | null = null;
  backend.load = () => (release !== null ? Promise.resolve() : new Promise<void>((resolve) => { release = resolve; }));
  return { opening: () => release !== null, open: () => { release?.(); } };
}

void test("a message sent while the condense is still opening does not wait for it", async (t) => {
  const { registry, backend, sweepAt } = await quietChat(t);
  const { opening, open } = holdOpening(backend);
  sweepAt(11);
  sweepAt(51);
  await eventually(opening, { label: "the condense is opening" });
  t.check(await registry.getOrCreate(ID).send("second"), true);
  open();
  await registry.shutdown();
  t.check({ next: sentTo(backend.runs[1]), compactions: backend.compactions.length }, { next: ["second"], compactions: 0 });
});

void test("a condense whose cache expired while it was opening does not start", async (t) => {
  const { registry, backend, sweepAt } = await quietChat(t);
  const { opening, open } = holdOpening(backend);
  const warnings = consoleLines(t, "warn");
  sweepAt(11);
  sweepAt(55);
  await eventually(opening, { label: "the condense is opening" });
  // The machine slept.
  sweepAt(90);
  open();
  const lines: string[] = [];
  await eventually(() => { lines.push(...warnings()); return lines.length > 0; }, { label: "the skip is logged" });
  await registry.shutdown();
  t.check(lines, [`[ChatCondense] ${ID} was not condensed and keeps its full memory: its cache expired while the condense was prepared`]);
  t.check(backend.compactions, []);
});

void test("a chat whose last process has not ended is left alone", async (t) => {
  const { registry, backend, sweepAt, loads } = await quietChat(t);
  const run = backend.runs[0];
  const exit = run?.close.bind(run);
  // The idle sweep drops the entry, but its process hangs on the way out.
  if (run !== undefined) { run.close = () => Promise.resolve(); run.abort = () => Promise.resolve(); }
  sweepAt(11);
  t.check(registry.peek(ID), null);
  sweepAt(51);
  await registry.condenser.endAll();
  t.check(loads.count, 0);
  await exit?.();
});

void test("a chat used again starts a new wait, even if that turn never reached the model", async (t) => {
  const { registry, sweepAt } = await quietChat(t);
  t.check(registry.condenser.hasWork(), true);
  sweepAt(11);
  sweepAt(38);
  await registry.getOrCreate(ID).send("second");
  t.check(registry.condenser.hasWork(), false);
});

void test("deleting a chat stops its condense and waits for the process", async (t) => {
  const { registry, backend, sweepAt } = await quietChat(t);
  sweepAt(11);
  sweepAt(51);
  const compaction = await eventually(() => backend.compactions[0] ?? false, { label: "the condense starts" });
  registry.deletion.begin(ID);
  let removed = false;
  const removing = registry.deletion.stopAndRemove(ID).then(() => { removed = true; });
  await eventually(() => compaction.stopped, { label: "the deletion stops the condense" });
  t.check(removed, false);
  compaction.finish(STOPPED);
  await removing;
});

void test("a condense that fails says so once and is not tried again", async (t) => {
  const { registry, backend, sweepAt, loads } = await quietChat(t);
  const warnings = consoleLines(t, "warn");
  sweepAt(11);
  sweepAt(51);
  const compaction = await eventually(() => backend.compactions[0] ?? false, { label: "the condense starts" });
  compaction.finish({ kind: "not-compacted", detail: "API Error: 529 overloaded" });
  const lines: string[] = [];
  await eventually(() => { lines.push(...warnings()); return lines.length > 0; }, { label: "the failure is logged" });
  sweepAt(52);
  await registry.shutdown();
  t.check(lines, [`[ChatCondense] ${ID} was not condensed and keeps its full memory: API Error: 529 overloaded`]);
  t.check(loads.count, 1);
});
