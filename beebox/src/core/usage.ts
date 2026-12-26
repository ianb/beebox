/**
 * Usage tracking — aggregate token usage and list-price cost from agent sessions into SQLite.
 *
 * Data flow:
 *   1. createAgent() appends to _bookkeeping/usage/session-manifest.jsonl (task attribution)
 *   2. Claude Code writes session logs to ~/.claude/projects/<encoded-path>/<sessionId>.jsonl,
 *      and its subagents' to <sessionId>/subagents/*.jsonl beside it
 *   3. syncUsage() reads both, aggregates per (session, date, model), writes to SQLite
 *
 * The SQLite DB lives at .beebox/usage.db (not git-tracked). It is rebuilt from
 * the transcripts that still exist: Claude Code deletes old ones, so rows from
 * before the first schema version are kept, uncorrected, in `usage_before_v1`.
 */

import { z } from "zod";
import * as fs from "node:fs";
import * as path from "node:path";
import { errnoCode } from "../shared/error-guards.js";
import { priceCall, type CallTokens } from "../shared/model-prices.js";
import { listSessions } from "../cli/lib/session.js";
import { loadHistory } from "./chat/session/history.js";
import { claudeSessionFiles, readClaudeCalls, type UsageCall } from "./claude-usage.js";
import { CODEX_USAGE_REL_PATH, readCodexTurnUsage } from "./codex-usage.js";
import { listPiSessionFiles, readPiCalls } from "./pi-sessions.js";
import { BOX_DIRS } from "../lib/paths/core.js";
import { jsonlLines } from "../lib/jsonl-lines.js";
import { localDay } from "../shared/local-day.js";
import { boxTimeZoneOrHost } from "./box/config.js";
import { openSqlite, type SqliteDb } from "./sqlite.js";

const MANIFEST_REL_PATH = `${BOX_DIRS.usage}/session-manifest.jsonl`;
const CODEX_SYNC_KEY = "__beebox_codex_turn_ledger__";
const DB_REL_PATH = ".beebox/usage.db";

/** Bump on any change to the tables or to how rows are counted: the next open starts empty tables and the next sync fills them. A bump must also keep the rows whose transcripts are gone. */
const SCHEMA_VERSION = 1;

export const USAGE_SCHEMA_DESCRIPTION = `
Tables:

  usage — one row per (session_id, date, model); a session's subagents count in its rows
    session_id   TEXT     -- agent session id
    task         TEXT     -- agent name (e.g. "reactor-batch", "intake-triage"), "chat" for a web chat
                          -- ("web-chat" and "web-chat-subagent" on Codex), or "unknown"
    date         TEXT     -- YYYY-MM-DD, the day of each call in the box's timezone (a session can cross midnight);
                          -- rows whose transcripts were gone by 2026-12-26 keep the UTC day
    model        TEXT     -- model ID (e.g. "claude-opus-5-6")
    input_tokens           INTEGER  -- Claude and pi: neither written to nor read from the cache. Codex: includes cached input
    output_tokens          INTEGER
    cache_write_tokens     INTEGER  -- all cache writes
    cache_write_1h_tokens  INTEGER  -- the part written to the one-hour cache, which costs more
    cache_read_tokens      INTEGER
    message_count          INTEGER  -- model calls (Codex: turns)
    cost_usd               REAL     -- list-price estimate; NULL when any call in the row has no listed price.
                                    -- A box on a flat plan is not billed this amount.
    PRIMARY KEY (session_id, date, model)

  usage_before_v1 — only on a box used before cost_usd existed: the old rows, with no cost.
    Their token counts are too high (repeated lines were added up). Use them only for
    sessions whose transcripts are gone.

  sync_state — tracks which sessions have been processed
    session_id   TEXT PRIMARY KEY
    stamp        TEXT     -- the task, and the size and time of each file read, when last processed

Example queries (SUM skips NULL, so count unpriced rows beside every total):
  -- Estimated cost by task
  SELECT task, ROUND(SUM(cost_usd), 2) as est_usd, SUM(cost_usd IS NULL) as unpriced_rows
  FROM usage GROUP BY task ORDER BY est_usd DESC;

  -- Daily estimated cost
  SELECT date, ROUND(SUM(cost_usd), 2) as est_usd, SUM(cost_usd IS NULL) as unpriced_rows
  FROM usage GROUP BY date ORDER BY date DESC LIMIT 14;

  -- Token usage by model
  SELECT model, SUM(input_tokens + output_tokens + cache_write_tokens + cache_read_tokens) as total
  FROM usage GROUP BY model;

  -- Which tasks use which models
  SELECT task, model, SUM(output_tokens) as output
  FROM usage GROUP BY task, model ORDER BY task, output DESC;
`.trim();

const userVersionRow = z.object({ user_version: z.number() });

function hasCurrentSchema(db: SqliteDb): boolean {
  return db.prepare("PRAGMA user_version").get(userVersionRow)?.user_version === SCHEMA_VERSION;
}

function openDb(boxRoot: string): SqliteDb {
  const dbPath = path.join(boxRoot, DB_REL_PATH);
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = openSqlite(dbPath);
  if (hasCurrentSchema(db)) return db;
  db.transaction(() => {
    // Another process may have rebuilt it while this one waited for the lock.
    if (hasCurrentSchema(db)) return;
    const old = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'usage'").get(z.object({ name: z.string() }));
    if (old !== undefined) db.exec("ALTER TABLE usage RENAME TO usage_before_v1");
    db.exec(`
      DROP TABLE IF EXISTS sync_state;
      CREATE TABLE usage (
        session_id TEXT NOT NULL,
        task TEXT NOT NULL,
        date TEXT NOT NULL,
        model TEXT NOT NULL,
        input_tokens INTEGER NOT NULL,
        output_tokens INTEGER NOT NULL,
        cache_write_tokens INTEGER NOT NULL,
        cache_write_1h_tokens INTEGER NOT NULL,
        cache_read_tokens INTEGER NOT NULL,
        message_count INTEGER NOT NULL,
        cost_usd REAL,
        PRIMARY KEY (session_id, date, model)
      );
      CREATE TABLE sync_state (
        session_id TEXT PRIMARY KEY,
        stamp TEXT NOT NULL
      );
      PRAGMA user_version = ${String(SCHEMA_VERSION)};
    `);
  }, { immediate: true });
  return db;
}

interface UsageRow {
  sessionId: string;
  task: string;
  date: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  cacheWriteTokens: number;
  cacheWrite1hTokens: number;
  cacheReadTokens: number;
  messageCount: number;
  costUsd: number | null;
}

/** A priced call (or, for Codex, one turn) with the row it belongs to. */
interface PricedCall {
  sessionId: string;
  task: string;
  date: string;
  model: string;
  tokens: CallTokens;
  costUsd: number | null;
}

/** Add calls up into rows. One call with no price leaves its row's cost null, never partial. */
function usageRows(calls: PricedCall[]): UsageRow[] {
  const rows = new Map<string, UsageRow>();
  for (const { sessionId, task, date, model, tokens, costUsd } of calls) {
    const key = JSON.stringify([sessionId, date, model]);
    const row = rows.get(key) ?? {
      sessionId, task, date, model,
      inputTokens: 0, outputTokens: 0, cacheWriteTokens: 0, cacheWrite1hTokens: 0, cacheReadTokens: 0,
      messageCount: 0, costUsd: 0,
    };
    row.inputTokens += tokens.input;
    row.outputTokens += tokens.output;
    row.cacheWriteTokens += tokens.cacheWrite5m + tokens.cacheWrite1h;
    row.cacheWrite1hTokens += tokens.cacheWrite1h;
    row.cacheReadTokens += tokens.cacheRead;
    row.messageCount += 1;
    row.costUsd = row.costUsd === null || costUsd === null ? null : row.costUsd + costUsd;
    rows.set(key, row);
  }
  return [...rows.values()];
}

const manifestEntrySchema = z.object({
  sessionId: z.string(),
  task: z.string(),
  timestamp: z.string(),
});

/**
 * The session manifest's task per session id. Streamed line by line: the file
 * gets one line per session ever run and is never rotated, so reading it whole
 * and splitting held two copies of it at once.
 */
async function readManifestTasks(boxRoot: string): Promise<Map<string, string>> {
  const manifestPath = path.join(boxRoot, MANIFEST_REL_PATH);
  const tasks = new Map<string, string>();
  const stream = fs.createReadStream(manifestPath, { encoding: "utf-8" });
  try {
    for await (const line of jsonlLines(stream)) {
      if (!line.trim()) continue;
      try {
        const entry = manifestEntrySchema.parse(JSON.parse(line));
        tasks.set(entry.sessionId, entry.task);
      } catch (_e) {
        // skip malformed lines
      }
    }
  } catch (e) {
    // No manifest yet (ENOENT) — sessions attribute as "chat" or "unknown".
    // Any other read failure degrades the same way, but visibly.
    if (errnoCode(e) !== "ENOENT") console.warn(`usage: could not read ${MANIFEST_REL_PATH}, treating as empty:`, e);
  } finally {
    stream.close();
  }
  return tasks;
}

/** One session's files, and how to read the calls in them. */
interface SessionSource {
  sessionId: string;
  files: string[];
  read: (files: string[]) => Promise<UsageCall[]>;
}

/**
 * Every Claude and pi session of the box. Claude's come from every context root
 * (box root + landmark subdirs), newest first; an improbable same-id file in
 * two roots is counted once, the fresher copy winning. pi's session files carry
 * their own usage and are read in place, as Claude's are.
 */
async function listSessionSources(boxRoot: string): Promise<SessionSource[]> {
  const sources: SessionSource[] = [];
  const seenIds = new Set<string>();
  for (const { sessionId, path: transcriptPath } of await listSessions(boxRoot)) {
    if (seenIds.has(sessionId)) continue;
    seenIds.add(sessionId);
    sources.push({ sessionId, files: claudeSessionFiles(transcriptPath), read: readClaudeCalls });
  }
  for (const { sessionId, path: filePath } of await listPiSessionFiles(boxRoot)) {
    sources.push({ sessionId, files: [filePath], read: async () => readPiCalls(filePath) });
  }
  return sources;
}

/** The day in `timeZone` each call falls on. Calls come many to a minute, so the day is worked out once for each. */
function dayReader(timeZone: string): (at: string) => string {
  const days = new Map<number, string>();
  return (at) => {
    const instant = new Date(at);
    if (Number.isNaN(instant.getTime())) return at.slice(0, 10) || "unknown";
    // The instant and not the text: two texts with the same minute can have different offsets.
    const minute = Math.floor(instant.getTime() / 60_000);
    const known = days.get(minute);
    if (known !== undefined) return known;
    const day = localDay(instant, timeZone);
    days.set(minute, day);
    return day;
  };
}

/** What a session's rows were built from; any difference makes the session stale. Null when a file is gone. */
function sessionStamp({ timeZone, task, files }: { timeZone: string; task: string; files: string[] }): string | null {
  try {
    return JSON.stringify([timeZone, task, ...files.map((file) => {
      const { size, mtimeMs } = fs.statSync(file);
      return [path.basename(file), size, mtimeMs];
    })]);
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return null;
    throw e;
  }
}

/**
 * The Codex ledger's turns. They carry no cost: a row is a whole turn's total,
 * its input includes the cached part, and no Codex model has a listed price.
 */
async function readCodexTurns(boxRoot: string, dayOf: (at: string) => string): Promise<PricedCall[]> {
  return (await readCodexTurnUsage(boxRoot)).map(({ sessionId, task, timestamp, model, usage }) => ({
    sessionId,
    task,
    date: dayOf(timestamp),
    model,
    tokens: {
      input: usage.inputTokens,
      output: usage.outputTokens,
      cacheWrite5m: usage.cacheWriteInputTokens,
      cacheWrite1h: 0,
      cacheRead: usage.cachedInputTokens,
    },
    costUsd: null,
  }));
}

export interface SyncResult {
  sessionsProcessed: number;
  sessionsSkipped: number;
  /** Processed sessions with no known task: in neither the manifest nor the chat history. */
  sessionsMissing: number;
}

const syncStateRow = z.object({ stamp: z.string() });

/**
 * Sync session logs into the usage SQLite database. A session is read again
 * when its transcript, any subagent's transcript, its task, or the box's timezone
 * changed since the last sync; its rows are then replaced, never added to.
 */
export async function syncUsage(boxRoot: string): Promise<SyncResult> {
  const db = openDb(boxRoot);
  try {
    const getSyncState = db.prepare("SELECT stamp FROM sync_state WHERE session_id = ?");
    const deleteUsage = db.prepare("DELETE FROM usage WHERE session_id = ?");
    const insertUsage = db.prepare(`
      INSERT OR REPLACE INTO usage (session_id, task, date, model, input_tokens, output_tokens, cache_write_tokens, cache_write_1h_tokens, cache_read_tokens, message_count, cost_usd)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const upsertSync = db.prepare("INSERT OR REPLACE INTO sync_state (session_id, stamp) VALUES (?, ?)");
    const isCurrent = (key: string, stamp: string): boolean => getSyncState.get(syncStateRow, key)?.stamp === stamp;
    const replaceRows = ({ key, stamp, sessionIds, calls }: { key: string; stamp: string; sessionIds: Iterable<string>; calls: PricedCall[] }): void => {
      db.transaction(() => {
        for (const sessionId of sessionIds) deleteUsage.run(sessionId);
        for (const row of usageRows(calls)) {
          insertUsage.run(
            row.sessionId, row.task, row.date, row.model,
            row.inputTokens, row.outputTokens,
            row.cacheWriteTokens, row.cacheWrite1hTokens, row.cacheReadTokens,
            row.messageCount, row.costUsd,
          );
        }
        upsertSync.run(key, stamp);
      });
    };

    const result: SyncResult = { sessionsProcessed: 0, sessionsSkipped: 0, sessionsMissing: 0 };
    const manifestTasks = await readManifestTasks(boxRoot);
    const chatIds = new Set(await loadHistory(boxRoot));
    const timeZone = await boxTimeZoneOrHost(boxRoot);
    const dayOf = dayReader(timeZone);

    for (const { sessionId, files, read } of await listSessionSources(boxRoot)) {
      const task = manifestTasks.get(sessionId) ?? (chatIds.has(sessionId) ? "chat" : "unknown");
      // Taken before the read, so a line appended during it makes the session stale again.
      const stamp = sessionStamp({ timeZone, task, files });
      if (stamp === null) continue;
      if (isCurrent(sessionId, stamp)) {
        result.sessionsSkipped++;
        continue;
      }
      const calls = (await read(files)).map(({ at, ...call }) => ({ ...call, date: dayOf(at), sessionId, task, costUsd: priceCall(call.model, call.tokens) }));
      replaceRows({ key: sessionId, stamp, sessionIds: [sessionId], calls });
      result.sessionsProcessed++;
      if (task === "unknown") result.sessionsMissing++;
    }

    // A box that has never run Codex has no Codex ledger.
    const codexStamp = sessionStamp({ timeZone, task: "", files: [path.join(boxRoot, CODEX_USAGE_REL_PATH)] });
    if (codexStamp !== null && !isCurrent(CODEX_SYNC_KEY, codexStamp)) {
      const calls = await readCodexTurns(boxRoot, dayOf);
      const sessionIds = new Set(calls.map((call) => call.sessionId));
      replaceRows({ key: CODEX_SYNC_KEY, stamp: codexStamp, sessionIds, calls });
      result.sessionsProcessed += sessionIds.size;
    }
    return result;
  } finally {
    db.close();
  }
}

/**
 * Run an arbitrary SQL query against the usage database. Read-only: a write
 * fails, and a statement that returns no rows (ATTACH, PRAGMA assignments)
 * is refused before it runs.
 */
export function queryUsage(boxRoot: string, sql: string): unknown[] {
  const db = openDb(boxRoot);
  try {
    db.exec("PRAGMA query_only = ON");
    return db.prepare(sql).allUnchecked();
  } finally {
    db.close();
  }
}
