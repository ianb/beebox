/**
 * A machine-wide semaphore around test runs: two slots for ordinary runs, both
 * slots for a `--tier careful` one, so careful tests run alone on an idle
 * machine.
 *
 * The pure decisions live here (staleness, slot choice) and the I/O that
 * applies them lives in {@link acquire} / {@link release} at the bottom — the
 * decisions are unit-testable without spawning a process or waiting a second.
 *
 * Why two slots, why a barrier, and what the ledger measured to justify both:
 * plan:change-based-test-selection, "Revision 2026-08-25
 * — test economics", mechanism A.
 */

import { linkSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { errnoCode } from "../beebox/src/shared/error-guards.js";
import { pidAlive } from "../beebox/src/hub/supervisor/child-process-utils.js";
import { bootTimeMs } from "./lib/schedules-store.js";

export type Tier = "ordinary" | "careful";

/** Slot names, fixed: the file set IS the semaphore's capacity. */
export const SLOTS = ["slot-0", "slot-1"] as const;

/** Marker a queued careful run leaves so ordinary runs stop taking freed slots. */
export const CAREFUL_WAITING = "careful-waiting";

/** Longer than any run could plausibly be, so a wedge is bounded even if its pid lives. */
export const LOCK_STALE_MS = 2 * 60 * 60 * 1000;

const POLL_MS = 1000;

export interface LockRecord {
  pid: number;
  branch: string;
  /** ISO time the lock was written. */
  at: string;
  /** The writer's boot time, or null where it is unknowable. */
  bootTimeMs: number | null;
}

export interface StaleProbe {
  nowMs: number;
  /** This machine's boot time now, or null when unknown. */
  bootTimeMs: number | null;
  isProcessAlive: (pid: number) => boolean;
  /** Age past which a record is debris even if its pid lives; default LOCK_STALE_MS. */
  maxAgeMs?: number;
}

/**
 * Is a held lock debris?
 *
 * Pid liveness alone wedges on pid reuse across a reboot — the kernel hands a
 * dead runner's pid to something unrelated and the slot is held forever. Two
 * facts about the RECORD settle that independently: a lock from before this
 * boot cannot belong to a running process, and one older than any run could be
 * is debris whatever the pid table says. Same hardening as `bin/schedules`'
 * run lock (bin/lib/schedules-store.ts).
 */
export function isLockStale(held: LockRecord, staleProbe: StaleProbe): boolean {
  const atMs = Date.parse(held.at);
  if (Number.isNaN(atMs)) return true;
  if (staleProbe.bootTimeMs !== null) {
    if (held.bootTimeMs !== null && held.bootTimeMs !== staleProbe.bootTimeMs) return true;
    if (atMs < staleProbe.bootTimeMs) return true;
  }
  if (staleProbe.nowMs - atMs >= (staleProbe.maxAgeMs ?? LOCK_STALE_MS)) return true;
  return !staleProbe.isProcessAlive(held.pid);
}

export interface SlotState {
  slot: string;
  /** The live holder, or null when the slot is free or holds only debris. */
  holder: LockRecord | null;
}

export interface Choice {
  /** Slots to claim, in order; empty when nothing can be claimed yet. */
  take: string[];
  /** Live runs already holding a slot — what the record's `concurrency` counts. */
  concurrency: number;
  /** Who to name in the one waiting line, when `take` is empty. */
  blockedBy: LockRecord | null;
}

/**
 * Which slots this run may claim right now.
 *
 * A careful run takes both or none. An ordinary run takes one free slot unless
 * a careful run is queued: while that marker stands, freed slots are reserved
 * for it, otherwise a steady stream of iteration runs starves it forever.
 */
export function chooseSlots(input: {
  tier: Tier;
  states: SlotState[];
  /** The live careful-waiting marker, if one stands (ignored for a careful run). */
  carefulWaiting: LockRecord | null;
}): Choice {
  const held = input.states.filter((s) => s.holder !== null);
  const free = input.states.filter((s) => s.holder === null).map((s) => s.slot);
  const concurrency = held.length;
  const blocked = (blockedBy: LockRecord | null): Choice => ({ take: [], concurrency, blockedBy });

  if (input.tier === "careful") {
    if (free.length < input.states.length) return blocked(held[0]?.holder ?? null);
    return { take: free, concurrency, blockedBy: null };
  }
  if (input.carefulWaiting !== null) return blocked(input.carefulWaiting);
  const first = free[0];
  if (first === undefined) return blocked(held[0]?.holder ?? null);
  return { take: [first], concurrency, blockedBy: null };
}

/** The parse boundary: a lock file may hold anything, including half a write. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Parses a lock file's contents; null when it is unreadable or the wrong shape. */
export function parseLockRecord(raw: string): LockRecord | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (_e) {
    // Absorbs a lock file caught mid-write by a concurrent claim: the reader
    // sees a truncated object. Unparseable reads as debris, which the caller
    // then reclaims.
    return null;
  }
  if (!isRecord(parsed)) return null;
  const { pid, branch, at, bootTimeMs: boot } = parsed;
  if (typeof pid !== "number" || typeof branch !== "string") return null;
  if (typeof at !== "string") return null;
  if (typeof boot !== "number" && boot !== null && boot !== undefined) return null;
  return { pid, branch, at, bootTimeMs: boot ?? null };
}

// ── the I/O shell ───────────────────────────────────────────────────────────

export const lockDir = (gitCommonDir: string): string => join(gitCommonDir, "beebox-test-locks");

/** A held claim; `release` is idempotent and safe to call from a signal handler. */
export interface Held {
  concurrency: number;
  release: () => void;
}

function probe(maxAgeMs?: number): StaleProbe {
  return { nowMs: Date.now(), bootTimeMs: bootTimeMs(), isProcessAlive: pidAlive, ...(maxAgeMs === undefined ? {} : { maxAgeMs }) };
}

/** Reads one lock file, deleting it when it holds debris. Null means "free". */
function readLive(path: string, staleProbe: StaleProbe): LockRecord | null {
  let raw: string;
  try {
    raw = readFileSync(path, "utf-8");
  } catch (e) {
    if (errnoCode(e) === "ENOENT") return null;
    throw e;
  }
  const held = parseLockRecord(raw);
  if (held !== null && !isLockStale(held, staleProbe)) return held;
  // Debris: a killed run, a pre-boot leftover, or a half-written file.
  try {
    unlinkSync(path);
  } catch (_e) {
    // Absorbs the race where a sibling run reclaimed the same debris between
    // our stat-and-read and this unlink; either way it is no longer ours to mind.
  }
  return null;
}

/**
 * Writes a lock file, failing rather than overwriting — that failure IS the
 * mutex. The record is written to a private file first and hard-linked into
 * place, so the lock path never holds a half-written record that a waiter
 * would read as debris and delete.
 */
function claim(path: string, record: LockRecord): boolean {
  const staged = `${path}.${String(process.pid)}.claim`;
  writeFileSync(staged, JSON.stringify(record));
  try {
    linkSync(staged, path);
    return true;
  } catch (e) {
    // EEXIST is a concurrent claim winning the slot, not a failure: that is the
    // mutex working. Anything else is a real filesystem problem.
    if (errnoCode(e) === "EEXIST") return false;
    throw e;
  } finally {
    unlinkSync(staged);
  }
}

/** Whether `pid` holds the named lock now: its live record is in place. */
export function holdsNamed(input: { dir: string; name: string; pid: number }): boolean {
  const held = readLive(join(input.dir, input.name), probe(Number.POSITIVE_INFINITY));
  return held !== null && held.pid === input.pid;
}

/** Removes a lock file only when it is still ours — never another run's slot. */
function releaseOwn(path: string, pid: number): void {
  try {
    const held = parseLockRecord(readFileSync(path, "utf-8"));
    if (held !== null && held.pid !== pid) return;
    unlinkSync(path);
  } catch (_e) {
    // Absorbs a lock file removed by a sibling between this read and the unlink
    // (reclaimed as stale, or released twice). Nothing to undo.
  }
}

/**
 * Take a slot, waiting quietly until one is available.
 *
 * Prints exactly one line when it has to wait and nothing at all when it does
 * not: this sits in front of every `pnpm test`, and an instrument that
 * narrates itself costs agent context on every run.
 */
export async function acquire(input: {
  dir: string;
  tier: Tier;
  branch: string;
  /** Prefix on the one waiting line, so each wrapper names itself. */
  label?: string;
}): Promise<Held> {
  mkdirSync(input.dir, { recursive: true });
  const self = process.pid;
  const markerPath = join(input.dir, CAREFUL_WAITING);
  let announced = false;
  let ownsMarker = false;

  for (;;) {
    const staleProbe = probe();
    const states = SLOTS.map((slot) => ({
      slot,
      holder: readLive(join(input.dir, slot), staleProbe),
    }));
    const marker = readLive(markerPath, staleProbe);
    const choice = chooseSlots({
      tier: input.tier,
      states,
      carefulWaiting: marker,
    });

    if (choice.take.length > 0) {
      const record: LockRecord = {
        pid: self,
        branch: input.branch,
        at: new Date().toISOString(),
        bootTimeMs: staleProbe.bootTimeMs,
      };
      const taken: string[] = [];
      for (const slot of choice.take) {
        if (!claim(join(input.dir, slot), record)) break;
        taken.push(slot);
      }
      if (taken.length === choice.take.length) {
        if (ownsMarker) releaseOwn(markerPath, self);
        return {
          concurrency: choice.concurrency,
          release: () => {
            for (const slot of taken) releaseOwn(join(input.dir, slot), self);
            if (ownsMarker) releaseOwn(markerPath, self);
          },
        };
      }
      // Lost a race for the second slot; give back the first and look again.
      for (const slot of taken) releaseOwn(join(input.dir, slot), self);
    } else if (input.tier === "careful" && marker === null) {
      // Queue the barrier before sleeping, so ordinary runs stop taking slots.
      ownsMarker = claim(markerPath, {
        pid: self,
        branch: input.branch,
        at: new Date().toISOString(),
        bootTimeMs: staleProbe.bootTimeMs,
      });
      continue;
    }

    if (!announced && choice.blockedBy !== null) {
      const by = choice.blockedBy;
      console.error(
        `${input.label ?? "test-ledger"}: waiting for slot (held by pid ${by.pid}, branch ${by.branch}, since ${by.at})`,
      );
      announced = true;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}

// ── the full-run lock ───────────────────────────────────────────────────────

/**
 * One lock file for "a FULL suite is running on this machine", beside the
 * slots. The slots cap concurrent runs at two; this keeps those two from both
 * being full suites. 2026-09-25: the hourly schedule and a worktree's own
 * `pnpm test` ran together on a 16 GB host and exhausted swap.
 */
export const FULL_RUN = "full-run";

/**
 * Set by the process that already holds the full-run lock (the full-suite
 * schedule, which must decide to defer before it creates a checkout) so the
 * ledger wrapper it spawns does not queue behind its own parent.
 */
export const FULL_RUN_HELD_ENV = "BBX_FULL_RUN_LOCK_HELD";

/** Longest a worktree's own full run queues behind another full run before giving up. */
export const FULL_RUN_WAIT_MS = 45 * 60 * 1000;

export type FullRunClaim = { held: Held; blockedBy: null } | { held: null; blockedBy: LockRecord };

/**
 * Claim the full-run lock, waiting at most `waitMs` (0 = one look, then give
 * up). Same stale rules and exclusive-create mutex as the slots. The caller
 * decides what a refusal means: the schedule defers its tick, a worktree run
 * exits non-zero.
 */
export function acquireFullRun(input: {
  dir: string;
  branch: string;
  waitMs: number;
  /** Prefix on the one waiting line, so each caller names itself. */
  label?: string;
}): Promise<FullRunClaim> {
  return acquireNamed({ ...input, name: FULL_RUN, waitingFor: "another full run", label: input.label ?? "test-ledger" });
}

/**
 * Claim one named exclusive lock file in `dir`, waiting at most `waitMs`
 * (0 = one look; Infinity = until it is free). The full-run lock and the GPU
 * lock (bin/with-gpu) are both this.
 */
export async function acquireNamed(input: {
  dir: string;
  name: string;
  branch: string;
  waitMs: number;
  /** What the one waiting line says it waits for. */
  waitingFor: string;
  /** Prefix on the one waiting line, so each caller names itself. */
  label: string;
  /** Age past which a live holder's record counts as debris; default LOCK_STALE_MS. */
  maxAgeMs?: number;
}): Promise<FullRunClaim> {
  mkdirSync(input.dir, { recursive: true });
  const path = join(input.dir, input.name);
  const deadline = Date.now() + input.waitMs;
  let announced = false;
  for (;;) {
    const staleProbe = probe(input.maxAgeMs);
    const holder = readLive(path, staleProbe);
    if (holder === null) {
      const record: LockRecord = {
        pid: process.pid,
        branch: input.branch,
        at: new Date().toISOString(),
        bootTimeMs: staleProbe.bootTimeMs,
      };
      if (claim(path, record)) {
        return { held: { concurrency: 0, release: () => releaseOwn(path, process.pid) }, blockedBy: null };
      }
      continue;
    }
    if (Date.now() >= deadline) return { held: null, blockedBy: holder };
    if (!announced && input.waitMs > 0) {
      console.error(
        `${input.label}: waiting for ${input.waitingFor} (held by pid ${String(holder.pid)}, branch ${holder.branch}, since ${holder.at})`,
      );
      announced = true;
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
  }
}
