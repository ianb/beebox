/**
 * Schedule state tracking for scheduled scripts.
 *
 * State is machine-local (gitignored) — last-run timestamps
 * aren't meaningful across machines.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { z } from "zod";
import {
  acquireLock as acquireFileLock,
  releaseLock as releaseFileLock,
  scanLocks,
  LockHeldError,
} from "../../lib/file-lock.js";
import { errnoCode } from "../../shared/error-guards.js";
import { getBoxDir } from "../../lib/paths/core.js";
import { DEFER_REASONS, foundNothingToDo, type DeferReason } from "./defer-reason.js";
import { ALERTED_FOR, latchSurvivesRun, TICK_SKIP_REASONS, type AlertedFor, type SkippedEpisode } from "./skip.js";

class ScriptAlreadyRunningError extends Error {
  constructor(scriptName: string, pid: number) {
    super(`Script "${scriptName}" is already running (pid ${pid})`);
    this.name = "ScriptAlreadyRunningError";
  }
}

export interface RunRecord {
  ts: string;
  durationMs: number;
  sleepAffected?: boolean | undefined;
}

/** Default window for pruning a script's run history (recordRun). */
export const DEFAULT_RUN_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface ScriptState {
  /** When a run was last attempted (set on success AND failure). */
  lastRun: string | null;
  /** "deferred" = the run failed because the engine was unavailable
   * (deferred-recoverable, e.g. quota-exhausted) — not the task's fault,
   * so it neither increments nor resets `consecutiveFailures`.
   * "inconclusive" = the run's work completed but its check reached no
   * verdict (a review out of turns, a timeout). Also outside the failure
   * counter: nothing failed, and nothing was confirmed either. */
  lastResult: "success" | "failure" | "deferred" | "inconclusive" | null;
  lastError: string | null;
  lastDurationMs: number | null;
  /** When a run last succeeded — diverges from lastRun while failing. */
  lastSuccess: string | null;
  /** Failures since the last success; 0 after any success. */
  consecutiveFailures: number;
  /** The last run failed in a way another run cannot fix (a reminder no
   * channel could try: no device, no subscription), so a one-shot is not
   * retried. Absent after any other outcome. */
  lastFailureFinal?: true;
  /** Episode latch: when the current unhealthy episode was recorded
   * (`failing`/`overdue`/`invalid`, cleared on success), or when a
   * boxholder-requested schedule said it could not run (`skipped:<reason>`,
   * see `skip.ts` for when each clears). */
  alertedAt: string | null;
  alertedFor: AlertedFor | null;
  /** The tick held this due schedule back (missing connector, engine quota); cleared by any run. */
  skipped: SkippedEpisode | null;
  runCount: number;
  /** Schedule memory: the box HEAD at this schedule's last run (`BBX_SINCE_COMMIT`). */
  lastCommit: string | null;
  /** Schedule memory: the value the last run left for the next (`BBX_CARRY_IN`), at most 4 KB. */
  carry: string | null;
  /** Why the last run deferred, from its defer marker; null unless `lastResult` is a marker deferral. */
  lastDeferReason: DeferReason | null;
  recentRuns?: RunRecord[];
}

const RunRecordSchema = z.object({
  ts: z.string(),
  durationMs: z.number(),
  sleepAffected: z.boolean().optional(),
});
const ScriptStatePartialSchema = z
  .object({
    lastRun: z.string().nullable(),
    lastResult: z.enum(["success", "failure", "deferred", "inconclusive"]).nullable(),
    lastError: z.string().nullable(),
    lastDurationMs: z.number().nullable(),
    lastSuccess: z.string().nullable(),
    consecutiveFailures: z.number(),
    lastFailureFinal: z.literal(true),
    alertedAt: z.string().nullable(),
    alertedFor: z.enum(ALERTED_FOR).nullable(),
    skipped: z.object({ reason: z.enum(TICK_SKIP_REASONS), since: z.string() }).nullable(),
    runCount: z.number(),
    lastCommit: z.string().nullable(),
    carry: z.string().nullable(),
    lastDeferReason: z.enum(DEFER_REASONS).nullable(),
    recentRuns: z.array(RunRecordSchema).optional(),
  })
  .partial();
type ScriptStatePartial = z.infer<typeof ScriptStatePartialSchema>;

const EMPTY_STATE: ScriptState = {
  lastRun: null,
  lastResult: null,
  lastError: null,
  lastDurationMs: null,
  lastSuccess: null,
  consecutiveFailures: 0,
  alertedAt: null,
  alertedFor: null,
  skipped: null,
  runCount: 0,
  lastCommit: null,
  carry: null,
  lastDeferReason: null,
};

/** Fill in health fields missing from state files written before they
 * existed. Best-effort backfill: a state whose last run succeeded gets
 * lastSuccess = lastRun; one whose last run failed counts as 1 failure
 * (we can't know how many preceded it). */
export function normalizeScriptState(raw: ScriptStatePartial): ScriptState {
  // Field-by-field (not `{ ...EMPTY_STATE, ...raw }`) so a `raw` value of
  // `undefined` (never produced by JSON.parse, but allowed by the type) falls
  // back to the default instead of overwriting it — satisfies
  // `exactOptionalPropertyTypes` without a cast.
  const state: ScriptState = {
    lastRun: raw.lastRun ?? EMPTY_STATE.lastRun,
    lastResult: raw.lastResult ?? EMPTY_STATE.lastResult,
    lastError: raw.lastError ?? EMPTY_STATE.lastError,
    lastDurationMs: raw.lastDurationMs ?? EMPTY_STATE.lastDurationMs,
    lastSuccess: raw.lastSuccess ?? EMPTY_STATE.lastSuccess,
    consecutiveFailures: raw.consecutiveFailures ?? EMPTY_STATE.consecutiveFailures,
    alertedAt: raw.alertedAt ?? EMPTY_STATE.alertedAt,
    alertedFor: raw.alertedFor ?? EMPTY_STATE.alertedFor,
    skipped: raw.skipped ?? EMPTY_STATE.skipped,
    runCount: raw.runCount ?? EMPTY_STATE.runCount,
    lastCommit: raw.lastCommit ?? EMPTY_STATE.lastCommit,
    carry: raw.carry ?? EMPTY_STATE.carry,
    lastDeferReason: raw.lastDeferReason ?? EMPTY_STATE.lastDeferReason,
    ...(raw.lastFailureFinal === true ? { lastFailureFinal: true } : {}),
    ...(raw.recentRuns !== undefined ? { recentRuns: raw.recentRuns } : {}),
  };
  if (raw.lastSuccess === undefined && state.lastResult === "success") {
    state.lastSuccess = state.lastRun;
  }
  if (raw.consecutiveFailures === undefined && state.lastResult === "failure") {
    state.consecutiveFailures = 1;
  }
  return state;
}

export function stateDir(boxRoot: string): string {
  return path.join(getBoxDir(boxRoot, "schedules"), ".state");
}

function stateFile(boxRoot: string, scriptName: string): string {
  return path.join(stateDir(boxRoot), `${scriptName}.json`);
}

/**
 * Load the run state for a script, or return empty state if none exists.
 */
export async function loadScriptState(boxRoot: string, scriptName: string): Promise<ScriptState> {
  try {
    const content = await fs.readFile(stateFile(boxRoot, scriptName), "utf-8");
    return normalizeScriptState(ScriptStatePartialSchema.parse(JSON.parse(content)));
  } catch (e) {
    if (errnoCode(e) !== "ENOENT") {
      console.warn(`Could not load schedule state for "${scriptName}", using empty state:`, e);
    }
    return { ...EMPTY_STATE };
  }
}

export interface SaveStateOptions {
  boxRoot: string;
  scriptName: string;
  state: ScriptState;
}

/**
 * Save the run state for a script.
 */
export async function saveScriptState(opts: SaveStateOptions): Promise<void> {
  const dir = stateDir(opts.boxRoot);
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(
    stateFile(opts.boxRoot, opts.scriptName),
    JSON.stringify(opts.state, null, 2) + "\n"
  );
}

/**
 * Remove run records older than the given window (in ms).
 * Returns a new array (or undefined if empty).
 */
export function pruneRecentRuns(
  runs: RunRecord[] | undefined,
  opts: { windowMs: number; now: Date },
): RunRecord[] | undefined {
  if (!runs || runs.length === 0) return undefined;
  const cutoff = opts.now.getTime() - opts.windowMs;
  const kept = runs.filter((r) => new Date(r.ts).getTime() >= cutoff);
  return kept.length > 0 ? kept : undefined;
}

/**
 * Record a run and prune old entries.
 */
export function recordRun(
  state: ScriptState,
  opts: { record: RunRecord; windowMs: number; now: Date },
): void {
  const runs = state.recentRuns ?? [];
  runs.push(opts.record);
  const pruned = pruneRecentRuns(runs, { windowMs: opts.windowMs, now: opts.now });
  if (pruned) {
    state.recentRuns = pruned;
  } else {
    delete state.recentRuns;
  }
}

export interface RecordOutcomeOptions {
  result: NonNullable<ScriptState["lastResult"]>;
  /** The defer marker's reason, for a `deferred` run that wrote one. */
  deferReason?: DeferReason | null | undefined;
  error: string | null;
  /** A `failure` another run cannot fix: a one-shot is not retried. */
  final?: boolean | undefined;
  durationMs: number;
  sleepAffected: boolean;
  windowMs: number;
  now: Date;
}

/**
 * Mutate script state to reflect a completed run: last-run fields,
 * success/failure health tracking, and the windowed run history.
 * The single outcome-recording path for every trigger (tick, wakeup,
 * webapp) — callers persist with saveScriptState afterwards.
 */
export function recordOutcome(state: ScriptState, opts: RecordOutcomeOptions): void {
  const { result, error, durationMs, sleepAffected, windowMs, now } = opts;
  state.lastRun = now.toISOString();
  state.lastResult = result;
  state.lastDeferReason = result === "deferred" ? (opts.deferReason ?? null) : null;
  state.lastError = error;
  if (result === "failure" && opts.final === true) state.lastFailureFinal = true;
  else delete state.lastFailureFinal;
  state.lastDurationMs = durationMs;
  state.runCount++;
  state.skipped = null;
  if (!latchSurvivesRun(state.alertedFor, { result, deferReason: state.lastDeferReason })) {
    state.alertedAt = null;
    state.alertedFor = null;
  }
  if (result === "success") {
    state.lastSuccess = now.toISOString();
    state.consecutiveFailures = 0;
  } else if (result === "failure") {
    state.consecutiveFailures++;
  } else if (result === "deferred" && foundNothingToDo(state.lastDeferReason)) {
    // The run looked and found no work left, so nothing from an earlier
    // failure is outstanding. Without this, health kept saying "failing ×2"
    // under weeks of healthy "nothing to do" runs.
    state.consecutiveFailures = 0;
  }
  // Other deferrals and "inconclusive" both freeze the failure counter: neither
  // must accrue (nothing failed — the engine was unavailable, or the checker
  // never decided) and neither must reset it (a genuinely broken task doesn't
  // get its counter laundered by a quota episode or an undecided review).
  // `lastSuccess` stays put for the same reason: an unjudged run is not a
  // confirmed one.
  recordRun(state, {
    record: { ts: now.toISOString(), durationMs, ...(sleepAffected ? { sleepAffected: true } : {}) },
    windowMs,
    now,
  });
}

// --- Lock files for running script tracking ---

export interface ScriptLock {
  pid: number;
  startedAt: string;
  triggeredBy: string;
  lockGroup?: string;
}

const LOCK_SUFFIX = ".lock";

function lockFilePath(boxRoot: string, scriptName: string): string {
  return path.join(stateDir(boxRoot), `${scriptName}${LOCK_SUFFIX}`);
}

export async function acquireScriptLock(
  opts: { boxRoot: string; scriptName: string; triggeredBy: string; lockGroup?: string },
): Promise<void> {
  const dir = stateDir(opts.boxRoot);
  await fs.mkdir(dir, { recursive: true });
  const metadata: Record<string, unknown> = { triggeredBy: opts.triggeredBy };
  if (opts.lockGroup) metadata["lockGroup"] = opts.lockGroup;
  try {
    await acquireFileLock(lockFilePath(opts.boxRoot, opts.scriptName), metadata);
  } catch (err) {
    if (err instanceof LockHeldError) {
      throw new ScriptAlreadyRunningError(opts.scriptName, err.holder.pid);
    }
    throw err;
  }
}

export async function releaseScriptLock(
  opts: { boxRoot: string; scriptName: string },
): Promise<void> {
  await releaseFileLock(lockFilePath(opts.boxRoot, opts.scriptName));
}

/**
 * Returns a map of scriptName → ScriptLock for currently running scripts.
 * Stale locks (dead PID, post-reboot) are cleaned up as a side effect.
 */
export async function loadRunningScripts(boxRoot: string): Promise<Map<string, ScriptLock>> {
  const holders = await scanLocks(stateDir(boxRoot), { suffix: LOCK_SUFFIX, profile: "default" });
  const running = new Map<string, ScriptLock>();
  for (const [scriptName, holder] of holders) {
    const triggeredBy = holder.metadata["triggeredBy"];
    const lockGroup = holder.metadata["lockGroup"];
    const lock: ScriptLock = {
      pid: holder.pid,
      startedAt: holder.acquiredAt,
      triggeredBy: typeof triggeredBy === "string" ? triggeredBy : "unknown",
      ...(typeof lockGroup === "string" ? { lockGroup } : {}),
    };
    running.set(scriptName, lock);
  }
  return running;
}

// --- Chat-active locks ---
//
// Chat sessions in the webapp acquire a lock around each SDK run so that
// other processes (notably `bbx tick`) can detect a chat is actively
// producing a response and defer housekeeping work that would otherwise
// race with mid-response writes from the agent's tools.

const CHAT_LOCK_DIR_NAME = ".beebox/active-chats";
const CHAT_LOCK_SUFFIX = ".lock";

export interface ChatLock {
  pid: number;
  startedAt: string;
  /** SDK session id when assigned, otherwise null (new chat hasn't gotten one yet). */
  sessionId: string | null;
}

function chatLockDir(boxRoot: string): string {
  return path.join(boxRoot, CHAT_LOCK_DIR_NAME);
}

export interface AcquireChatLockOptions {
  boxRoot: string;
  /** Stable identifier for the lock filename — typically a per-run uuid. */
  lockId: string;
  sessionId?: string | null;
}

export async function acquireChatActiveLock(options: AcquireChatLockOptions): Promise<string> {
  const dir = chatLockDir(options.boxRoot);
  await fs.mkdir(dir, { recursive: true });
  const lockPath = path.join(dir, `${options.lockId}${CHAT_LOCK_SUFFIX}`);
  const metadata: Record<string, unknown> = {};
  if (options.sessionId !== undefined && options.sessionId !== null) {
    metadata["sessionId"] = options.sessionId;
  }
  await acquireFileLock(lockPath, metadata);
  return lockPath;
}

export async function releaseChatActiveLock(lockPath: string): Promise<void> {
  await releaseFileLock(lockPath);
}

/**
 * Returns active chat-run locks keyed by lockId. Stale locks (dead PID)
 * are cleaned up as a side effect.
 */
export async function loadActiveChats(boxRoot: string): Promise<Map<string, ChatLock>> {
  const holders = await scanLocks(chatLockDir(boxRoot), { suffix: CHAT_LOCK_SUFFIX, profile: "default" });
  const result = new Map<string, ChatLock>();
  for (const [lockId, holder] of holders) {
    const sessionId = holder.metadata["sessionId"];
    result.set(lockId, {
      pid: holder.pid,
      startedAt: holder.acquiredAt,
      sessionId: typeof sessionId === "string" ? sessionId : null,
    });
  }
  return result;
}
