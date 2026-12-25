// # Turn records
//
// `ChatSession` appends one line to `.beebox/turns.jsonl` for each attempt to
// answer: its times, tokens and list-price cost, and no message text (Track 1 of
// plan:fast-cheap-box). These tests drive a real session on the fake backend
// with a clock they set by hand, so every time below is exact.
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdir, readFile } from "node:fs/promises";
import { once } from "node:events";
import { join } from "node:path";
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { ChatSession } from "../../../../../src/core/chat/session/run/core.js";
import { createFakeChatBackend, type FakeChatBackend, type FakeChatBackendRun } from "../../../../../src/services/claude-chat/core.js";
import { invariant } from "../../../../../src/shared/invariant.js";
import { isRecord } from "../../../../../src/shared/is-record.js";
import { consoleLines } from "../../../../helpers/console-lines.js";
import { makeTmpBox } from "../../../../helpers/test-helpers.js";
import { spawnFailedLine } from "../../../../helpers/spawn-failed-log.js";
import { waitForRuns } from "../../../../helpers/chat-session-spawner-helpers.js";

const START = Date.parse("2026-12-25T12:00:00.000Z");

interface Fixture {
  root: string;
  backend: FakeChatBackend;
  session: ChatSession;
  clock: { now: number };
}

async function fixture(t: { teardown: (fn: () => Promise<void>) => void }): Promise<Fixture> {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const backend = createFakeChatBackend();
  const clock = { now: START };
  const session = new ChatSession(box.root, { backend, engine: "claude", now: () => clock.now });
  session.setModel("claude-haiku-5-5");
  t.teardown(async () => { session.stop(); });
  return { root: box.root, backend, session, clock };
}

/** The records written so far. The id is random, so it is left out. */
async function turns(root: string): Promise<unknown[]> {
  const lines = (await readFile(join(root, ".beebox/turns.jsonl"), "utf8")).trimEnd().split("\n");
  return lines.map((line) => {
    const { id: _id, ...rest }: Record<string, unknown> = JSON.parse(line);
    return rest;
  });
}

function liveRun(backend: FakeChatBackend): FakeChatBackendRun {
  const run = backend.lastRun();
  invariant(run !== null, "the send started a run");
  return run;
}

function emit(run: FakeChatBackendRun, fields: Record<string, unknown>): void {
  // eslint-disable-next-line no-restricted-syntax -- test-only: an SDK message cut to the fields the recorder reads, as the fake's own emit helpers do
  run.emitMessage({ session_id: "s1", parent_tool_use_id: null, ...fields } as unknown as SDKMessage);
}

/** Let the session take every message pushed so far, so the clock can move. */
async function delivered(session: ChatSession, run: FakeChatBackendRun): Promise<void> {
  const seen = once(session, "task-level");
  run.emitBackgroundTasks([]);
  await seen;
}

const NO_CALLS = { modelCalls: null, tokens: null, costUsd: null };

// A streamed call reports its prompt at `message_start` with a first output
// count (1), repeats that count on each block's message, and gives the final
// count (1,000) in `message_delta`. The record must hold 1,000. Haiku's price:
// (1,000 x 0.10 + 1,000 one-hour x 0.20 + 1,000 x 0.50) / 1M = 0.0008 dollars.
// The result's own total, 9 dollars, runs over the whole session and is ignored.
// `<ack>` is not text the page shows, so the first text is the "Done" at 700 ms.
void test("a normal turn records its times, tokens and cost", async (t) => {
  const { root, backend, session, clock } = await fixture(t);
  await session.send("add a furnace filter");
  const run = liveRun(backend);
  run.emitSessionInit("s1");
  const usage = { input_tokens: 1000, output_tokens: 1, cache_creation_input_tokens: 1000, cache_creation: { ephemeral_1h_input_tokens: 1000, ephemeral_5m_input_tokens: 0 } };
  const text = (value: string): Record<string, unknown> => ({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: value } } });
  emit(run, { type: "stream_event", event: { type: "message_start", message: { id: "m1", model: "claude-haiku-5-5", usage } } });
  clock.now = START + 300;
  emit(run, text("<ack kind=\"edited\"/>"));
  await delivered(session, run);
  clock.now = START + 700;
  emit(run, text("Done"));
  emit(run, { type: "assistant", message: { id: "m1", model: "claude-haiku-5-5", role: "assistant", content: [{ type: "text", text: "Done" }], stop_reason: null, usage } });
  emit(run, { type: "stream_event", event: { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1000 } } });
  // A subagent an earlier turn left running. Whose turn it belongs to is unknown, so it is not charged to this one.
  emit(run, { type: "assistant", parent_tool_use_id: "earlier", message: { id: "sub", model: "claude-haiku-5-5", role: "assistant", content: [{ type: "text", text: "busy" }], stop_reason: null, usage } });
  await delivered(session, run);
  clock.now = START + 900;
  const done = once(session, "done");
  emit(run, { type: "result", subtype: "success", is_error: false, result: "Done", duration_ms: 0, num_turns: 1, total_cost_usd: 9 });
  await done;

  t.check(await turns(root), [{
    sessionId: "s1",
    startedAt: "2026-12-25T12:00:00.000Z",
    engine: "claude",
    model: "claude-haiku-5-5",
    outcome: "result",
    queuedMs: null,
    firstTextMs: 700,
    settledMs: 900,
    modelCalls: 1,
    tokens: { input: 1000, output: 1000, cacheWrite5m: 0, cacheWrite1h: 1000, cacheRead: 0 },
    costUsd: 0.0008,
  }]);
});

// With prose hidden the page shows callouts only. The opening sentence at 100 ms
// and the callout's bare opening tag at 200 ms show no words; the whole callout does.
// With prose shown, `<speech>` alone is no words either.
void test("the first text is the first the person can see", async (t) => {
  const firstText = async (prose: string, pieces: string[]): Promise<unknown> => {
    const { root, backend, session, clock } = await fixture(t);
    await session.setFeature("prose", prose);
    await session.send("when is the vet?");
    const run = liveRun(backend);
    for (const piece of pieces) {
      clock.now += 100;
      emit(run, { type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: piece } } });
      await delivered(session, run);
    }
    const done = once(session, "done");
    run.emitResult();
    await done;
    return (await turns(root)).map((turn) => (isRecord(turn) ? turn["firstTextMs"] : null));
  };
  t.check(await firstText("off", ["I'll check the calendar.", "<callout context=\"The vet\">", "Tuesday at 9.</callout>"]), [300]);
  t.check(await firstText("on", ["<speech>", "Tuesday at 9."]), [200]);
});

// Getting ready took 3 seconds before the message was admitted, as a login check
// can. The person waited through them, so the record counts them.
void test("the clock starts when the message comes in", async (t) => {
  const { root, backend, session, clock } = await fixture(t);
  const build = session.buildBackendStartOptions.bind(session);
  session.buildBackendStartOptions = async () => {
    if (!session.isBusy()) clock.now += 3000;
    return build();
  };
  await session.send("hello");
  const done = once(session, "done");
  liveRun(backend).emitResult();
  await done;
  t.check((await turns(root)).map((turn) => (isRecord(turn) ? [turn["startedAt"], turn["queuedMs"], turn["settledMs"]] : null)), [["2026-12-25T12:00:00.000Z", null, 3000]]);
});

// The spawn throws, so nothing reached a model: no calls and no cost, which is
// known, not unknown. The chat has no id yet.
void test("a failed start records one attempt that cost nothing", async (t) => {
  const { root, backend, session } = await fixture(t);
  const errors = consoleLines(t, "error");
  backend.failNextStart = new Error("spawn EBADF");
  await session.send("hello").catch(() => null);
  t.check(errors(), [spawnFailedLine({ code: "?", message: "spawn EBADF" })]);

  t.check(await turns(root), [{
    sessionId: null,
    startedAt: "2026-12-25T12:00:00.000Z",
    engine: "claude",
    model: "claude-haiku-5-5",
    outcome: "failed-start",
    queuedMs: null,
    firstTextMs: null,
    settledMs: 0,
    modelCalls: 0,
    tokens: { input: 0, output: 0, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0 },
    costUsd: 0,
  }]);
});

// The run ends by itself mid-turn. The message went out and no usage came back,
// so the cost is unknown: null, not 0. A message queued meanwhile waited from
// 100 to 400 ms and is a turn of its own, which `stop` then interrupts.
void test("a run that closes without a result settles its turn, and the queued message opens another", async (t) => {
  const { root, backend, session, clock } = await fixture(t);
  await session.send("hello");
  const run = liveRun(backend);
  run.emitSessionInit("s1");
  await delivered(session, run);
  clock.now = START + 100;
  session.enqueue("and another thing");
  clock.now = START + 400;
  await run.close();
  await waitForRuns(backend, { count: 2, timeoutMs: 5000 });
  await session.whenStarted();
  const closed = once(session, "close");
  clock.now = START + 1000;
  session.stop();
  await closed;

  const shared = { sessionId: "s1", engine: "claude", model: "claude-haiku-5-5", firstTextMs: null, ...NO_CALLS };
  t.check(await turns(root), [
    { ...shared, startedAt: "2026-12-25T12:00:00.000Z", outcome: "closed", queuedMs: null, settledMs: 400 },
    { ...shared, startedAt: "2026-12-25T12:00:00.400Z", outcome: "interrupted", queuedMs: 300, settledMs: 600 },
  ]);
});

// A directory where the file belongs makes every append fail. The person still
// gets the answer, and the log says the record was lost.
void test("a record that cannot be written is logged and the turn still completes", async (t) => {
  const { root, backend, session } = await fixture(t);
  await mkdir(join(root, ".beebox/turns.jsonl"), { recursive: true });
  const warnings = consoleLines(t, "warn");
  await session.send("hello");
  const done = once(session, "done");
  liveRun(backend).emitResult();
  await done;
  t.check(session.isBusy(), false);
  t.check(warnings().map((line) => line.replaceAll(root, "<box>").split("\n")[0]), [
    "[ChatSession] could not record a turn in <box>/.beebox/turns.jsonl; the chat goes on: Error: EISDIR: illegal operation on a directory, open '<box>/.beebox/turns.jsonl'",
  ]);
});
