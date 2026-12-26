// # What `syncUsage` counts and what it costs
//
// Prices are the list prices in `src/shared/model-prices.ts`, in dollars per
// million tokens: Haiku 5.5 is 0.10 in and 0.50 out, and five times that for a
// call whose prompt is over 100,000 tokens; Opus 5.6 is 4 in and 20 out, with a
// five-minute cache write at 1.25 times the input price, a one-hour write at 2
// times, and a cache read at 0.05 times.
import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { appendFile, mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { appendHistory } from "../../src/core/chat/session/history.js";
import { getSessionDir } from "../../src/core/chat/session/transcript-paths.js";
import { openSqlite } from "../../src/core/sqlite.js";
import { clearBoxConfigCache } from "../../src/core/box/config.js";
import { queryUsage, syncUsage } from "../../src/core/usage.js";
import { makeTmpBox } from "../helpers/test-helpers.js";

interface Line { id?: string; model?: string; at?: string; usage: Record<string, unknown> }

/** One assistant line as Claude Code writes it, cut to the fields the sync reads. */
function assistantLine({ id, model, at, usage }: Line): string {
  return `${JSON.stringify({
    type: "assistant",
    timestamp: at ?? "2026-12-25T12:00:00.000Z",
    message: { ...(id === undefined ? {} : { id }), model: model ?? "claude-haiku-5-5", usage },
  })}\n`;
}

/** A box whose Claude transcripts live in the test's own HOME. */
async function boxWithSession(t: { teardown: (fn: () => Promise<void>) => void }, lines: Line[]): Promise<{ root: string; transcript: string; subagent: string }> {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const dir = getSessionDir(box.root);
  const transcript = join(dir, "s1.jsonl");
  const subagent = join(dir, "s1", "subagents", "agent-a1.jsonl");
  await mkdir(dirname(subagent), { recursive: true });
  await writeFile(transcript, lines.map(assistantLine).join(""));
  return { root: box.root, transcript, subagent };
}

const COUNTS = "SELECT model, input_tokens, output_tokens, message_count FROM usage ORDER BY model";
/** Rounded to a millionth of a cent, because the sum is floating point. */
const COSTS = "SELECT model, ROUND(cost_usd, 8) AS cost_usd FROM usage ORDER BY model";

// Claude Code writes one line per content block, each with the whole call's
// usage, and an early line can hold a lower output count. m1 is one call with
// its last count, 40; adding the lines up would give 3 calls and 55.
void test("the lines of one message id count as one call, the last one winning", async (t) => {
  const { root } = await boxWithSession(t, [
    { id: "m1", usage: { input_tokens: 10, output_tokens: 5 } },
    { id: "m1", usage: { input_tokens: 10, output_tokens: 40 } },
    { id: "m2", usage: { input_tokens: 1, output_tokens: 10 } },
  ]);
  await syncUsage(root);
  t.check(queryUsage(root, COUNTS), [{ model: "claude-haiku-5-5", input_tokens: 11, output_tokens: 50, message_count: 2 }]);
});

// Nothing says two lines without an id are the same call, so both count, even
// when they are identical.
void test("lines with no message id each count", async (t) => {
  const { root } = await boxWithSession(t, [
    { usage: { input_tokens: 10, output_tokens: 5 } },
    { usage: { input_tokens: 10, output_tokens: 5 } },
  ]);
  await syncUsage(root);
  t.check(queryUsage(root, COUNTS), [{ model: "claude-haiku-5-5", input_tokens: 20, output_tokens: 10, message_count: 2 }]);
});

// The long call's prompt is 1,000 + 100,000 cached = 101,000 tokens, over the
// limit: 5 x (1,000 x 0.10 + 100,000 x 0.01) / 1M = 0.0055. The small call is
// 1,000 x 0.10 / 1M = 0.0001. Pricing the row's total at the long rate would
// give 0.006, and at the short rate 0.0012.
void test("the long-prompt price applies to the long call only", async (t) => {
  const { root } = await boxWithSession(t, [
    { id: "long", usage: { input_tokens: 1000, output_tokens: 0, cache_read_input_tokens: 100_000 } },
    { id: "small", usage: { input_tokens: 1000, output_tokens: 0 } },
  ]);
  await syncUsage(root);
  t.check(queryUsage(root, COSTS), [{ model: "claude-haiku-5-5", cost_usd: 0.0056 }]);
});

// Opus: 1M five-minute tokens cost 5 dollars and 1M one-hour tokens cost 8. The
// second call has no split, so its 1M count as five-minute: 5 + 8 + 5 = 18. The
// total column keeps all 3M.
void test("cache writes split into five-minute and one-hour", async (t) => {
  const { root } = await boxWithSession(t, [
    { id: "split", model: "claude-opus-5-6", usage: { cache_creation_input_tokens: 2_000_000, cache_creation: { ephemeral_5m_input_tokens: 1_000_000, ephemeral_1h_input_tokens: 1_000_000 } } },
    { id: "unsplit", model: "claude-opus-5-6", usage: { cache_creation_input_tokens: 1_000_000 } },
  ]);
  await syncUsage(root);
  t.check(
    queryUsage(root, "SELECT cache_write_tokens, cache_write_1h_tokens, cost_usd FROM usage"),
    [{ cache_write_tokens: 3_000_000, cache_write_1h_tokens: 1_000_000, cost_usd: 18 }],
  );
});

// A made-up model has no row in the price table, so its cost is unknown. 0 would
// read as free. Claude Code's own "<synthetic>" messages called no model and get no row.
void test("a model with no listed price has a null cost", async (t) => {
  const { root } = await boxWithSession(t, [
    { id: "m1", model: "some-unlisted-model", usage: { input_tokens: 10, output_tokens: 5 } },
    { id: "m2", model: "<synthetic>", usage: { input_tokens: 0, output_tokens: 0 } },
  ]);
  await syncUsage(root);
  t.check(queryUsage(root, COSTS), [{ model: "some-unlisted-model", cost_usd: null }]);
});

// A subagent can write after its parent's last line. The parent's 1M input is
// 0.50 dollars at the long-prompt price, and the subagent's 1,000 output tokens
// add 0.0005. The second sync finds nothing changed and adds nothing.
void test("a change to a subagent's file alone is counted, once", async (t) => {
  const { root, subagent } = await boxWithSession(t, [{ id: "m1", usage: { input_tokens: 1_000_000 } }]);
  await syncUsage(root);
  t.check(queryUsage(root, COSTS), [{ model: "claude-haiku-5-5", cost_usd: 0.5 }]);

  // The copy of m1 is what a forked subagent's transcript opens with; it is the same call.
  await appendFile(subagent, assistantLine({ id: "m1", usage: { input_tokens: 1_000_000 } }) + assistantLine({ id: "sub", usage: { output_tokens: 1000 } }));
  t.check(await syncUsage(root), { sessionsProcessed: 1, sessionsSkipped: 0, sessionsMissing: 1 });
  t.check(await syncUsage(root), { sessionsProcessed: 0, sessionsSkipped: 1, sessionsMissing: 0 });
  t.check(queryUsage(root, COSTS), [{ model: "claude-haiku-5-5", cost_usd: 0.5005 }]);
});

// `bbx usage` shows the date as a day, so it is the box's day: 03:00Z on the
// 26th is the evening of the 25th in Chicago (issue
// 2026-11-12-date-bugs-found-by-temporal-census). A new timezone moves the rows
// of a transcript that did not change.
void test("a call counts on the day it was in the box's timezone", async (t) => {
  const { root } = await boxWithSession(t, [
    { id: "evening", at: "2026-12-26T03:00:00.000Z", usage: { input_tokens: 1 } },
    { id: "morning", at: "2026-12-26T15:00:00.000Z", usage: { input_tokens: 2 } },
  ]);
  const daysIn = async (timezone: string): Promise<unknown[]> => {
    await mkdir(join(root, "_config"), { recursive: true });
    await writeFile(join(root, "_config/box.json"), JSON.stringify({ timezone }));
    clearBoxConfigCache(root);
    await syncUsage(root);
    return queryUsage(root, "SELECT date, input_tokens FROM usage ORDER BY date");
  };
  t.check(await daysIn("America/Chicago"), [{ date: "2026-12-25", input_tokens: 1 }, { date: "2026-12-26", input_tokens: 2 }]);
  t.check(await daysIn("Europe/Berlin"), [{ date: "2026-12-26", input_tokens: 3 }]);
});

// The two times read the same up to the minute, but the first is in UTC and is the
// evening before in Chicago.
void test("two times that differ only in their offset count on their own days", async (t) => {
  const { root } = await boxWithSession(t, [
    { id: "utc", at: "2026-12-26T00:05:00Z", usage: { input_tokens: 1 } },
    { id: "chicago", at: "2026-12-26T00:05:00-06:00", usage: { input_tokens: 2 } },
  ]);
  await mkdir(join(root, "_config"), { recursive: true });
  await writeFile(join(root, "_config/box.json"), JSON.stringify({ timezone: "America/Chicago" }));
  clearBoxConfigCache(root);
  await syncUsage(root);
  t.check(queryUsage(root, "SELECT date, input_tokens FROM usage ORDER BY date"), [{ date: "2026-12-25", input_tokens: 1 }, { date: "2026-12-26", input_tokens: 2 }]);
});

// The manifest names agent runs; the chat history names web chats. Both can be
// written after a sync has seen the session, with the transcript unchanged.
void test("a session's task follows the chat history and then the manifest", async (t) => {
  const { root } = await boxWithSession(t, [{ id: "m1", usage: { input_tokens: 1 } }]);
  const task = async (): Promise<unknown[]> => {
    await syncUsage(root);
    return queryUsage(root, "SELECT task FROM usage");
  };
  t.check(await task(), [{ task: "unknown" }]);
  await appendHistory(root, { sessionId: "s1", engine: "claude" });
  t.check(await task(), [{ task: "chat" }]);
  const manifest = join(root, "_bookkeeping/usage/session-manifest.jsonl");
  await mkdir(dirname(manifest), { recursive: true });
  await writeFile(manifest, `${JSON.stringify({ sessionId: "s1", task: "reactor-batch", timestamp: "2026-12-25T12:00:00.000Z" })}\n`);
  t.check(await task(), [{ task: "reactor-batch" }]);
});

// The table as it was before `cost_usd`, holding a row the old counting got
// wrong. It has no version, so the open sets it aside; the sync reads the transcript.
// The old row stays readable, because its transcript may since be deleted.
void test("a database from an older schema is rebuilt", async (t) => {
  const { root } = await boxWithSession(t, [{ id: "m1", usage: { input_tokens: 7, output_tokens: 3 } }]);
  await mkdir(join(root, ".beebox"), { recursive: true });
  const old = openSqlite(join(root, ".beebox/usage.db"));
  old.exec(`
    CREATE TABLE usage (session_id TEXT, task TEXT, date TEXT, model TEXT, input_tokens INTEGER);
    CREATE TABLE sync_state (session_id TEXT PRIMARY KEY, file_size INTEGER NOT NULL);
    INSERT INTO usage VALUES ('s1', 'unknown', '2026-12-25', 'claude-haiku-5-5', 999);
  `);
  old.close();
  await syncUsage(root);
  t.check(queryUsage(root, COUNTS), [{ model: "claude-haiku-5-5", input_tokens: 7, output_tokens: 3, message_count: 1 }]);
  t.check(queryUsage(root, "SELECT session_id, input_tokens FROM usage_before_v1"), [{ session_id: "s1", input_tokens: 999 }]);
});

// Claude Code records the call that compacts a chat in a file of its own, not
// in a transcript. One line names the model when the call is sent, another has
// the usage when the answer comes; a stopped call has only the first. These are
// the lines Claude Code 2.1.357 wrote, cut to the fields the sync reads.
// Haiku: 1,000 output tokens at 0.50 per million is 0.0005.
void test("the call that compacts a chat is counted", async (t) => {
  const { root, subagent } = await boxWithSession(t, [{ id: "m1", usage: { input_tokens: 0 } }]);
  const calls = join(dirname(subagent), "model-calls", "calls.jsonl.record");
  await mkdir(dirname(calls), { recursive: true });
  const sent = { sent: { model: "claude-haiku-5-5" } };
  await writeFile(calls, [sent, sent, { came: { usage: { output_tokens: 1000 } } }].map((part) => `${JSON.stringify({
    type: "attachment", timestamp: "2026-12-25T12:00:00.000Z", attachment: { type: "model_call", source: "compact", ...part },
  })}\n`).join(""));
  await syncUsage(root);
  t.check(queryUsage(root, COSTS), [{ model: "claude-haiku-5-5", cost_usd: 0.0005 }]);
});
