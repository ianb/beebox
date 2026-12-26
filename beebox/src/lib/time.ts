/**
 * Stubbable time utility for testing.
 *
 * Resolution order:
 * 1. BBX_TIME environment variable (ISO string)
 * 2. Real Date.now(), plus the box clock offset when one applies: a journey
 *    walk fixture (lib/box-fixture.ts) with `.beebox/clock-offset.json`
 *    (plan:walk-simulated-time, Track 1).
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { z } from "zod";
import { errnoCode } from "../shared/error-guards.js";
import { isWalkFixture } from "./box-fixture.js";

/**
 * Get the current time, respecting test stubs.
 *
 * @param boxRoot - Box root directory (optional; needed for the walk-fixture clock offset)
 */
export function getBoxTime(boxRoot?: string): Date {
  // 1. BBX_TIME env var takes priority
  const envTime = process.env.BBX_TIME;
  if (envTime) {
    return new Date(envTime);
  }

  // 2. Real time, shifted on a walk fixture with a clock offset
  const offsetMs = boxRoot === undefined ? 0 : appliedOffsetMs(boxRoot);
  return new Date(Date.now() + offsetMs);
}

const offsetSchema = z.object({ offsetMs: z.number().int().nonnegative(), setAt: z.string().optional() });
const offsetCache = new Map<string, { mtimeMs: number; offsetMs: number }>();
const warnedOffset = new Set<string>();

/** The box clock offset file, written by a journey walk's wait (`phone.ts --wait`). */
export function clockOffsetPath(boxRoot: string): string {
  return path.join(boxRoot, ".beebox", "clock-offset.json");
}

/** The offset the file holds, ignoring whether it applies; 0 when absent or malformed. */
export function storedClockOffsetMs(boxRoot: string): number {
  const file = clockOffsetPath(boxRoot);
  let mtimeMs: number;
  try {
    mtimeMs = fs.statSync(file).mtimeMs;
  } catch (e) {
    if (errnoCode(e) !== "ENOENT") console.warn(`[time] could not inspect ${file}:`, e);
    offsetCache.delete(boxRoot);
    return 0;
  }
  const cached = offsetCache.get(boxRoot);
  if (cached?.mtimeMs === mtimeMs) return cached.offsetMs;
  let offsetMs = 0;
  try {
    const parsed = offsetSchema.safeParse(JSON.parse(fs.readFileSync(file, "utf-8")));
    if (parsed.success) offsetMs = parsed.data.offsetMs;
    else if (!warnedOffset.has(file)) {
      warnedOffset.add(file);
      console.warn(`[time] ${file} is not a clock offset (${parsed.error.message}); using no offset.`);
    }
  } catch (e) {
    if (!warnedOffset.has(file)) {
      warnedOffset.add(file);
      console.warn(`[time] could not read ${file}; using no offset:`, e);
    }
  }
  offsetCache.set(boxRoot, { mtimeMs, offsetMs });
  return offsetMs;
}

function appliedOffsetMs(boxRoot: string): number {
  const offsetMs = storedClockOffsetMs(boxRoot);
  return offsetMs > 0 && isWalkFixture(boxRoot) ? offsetMs : 0;
}

/**
 * Box now minus real now on a walk fixture, else 0. Non-zero under an applied
 * offset and under `BBX_TIME` during a wait's replay, before the offset is
 * written. The agent's simulated-clock note and commit dates key on it.
 */
export function boxClockShiftMs(boxRoot: string): number {
  if (!isWalkFixture(boxRoot)) return 0;
  const shift = getBoxTime(boxRoot).getTime() - Date.now();
  // A frozen BBX_TIME a few ms behind real time is still "now".
  return Math.abs(shift) < 60_000 ? 0 : shift;
}

/**
 * Get the current time as an ISO string, respecting test stubs.
 */
export function getBoxTimeISO(boxRoot?: string): string {
  return getBoxTime(boxRoot).toISOString();
}

/**
 * Clear the clock offset cache (for testing).
 */
export function clearTimeCache(): void {
  offsetCache.clear();
}
