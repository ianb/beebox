/**
 * Keeps one Drive service instance inside the Sheets API's request quota:
 * 60 reads a minute per user, refilled every minute
 * (https://developers.google.com/workspace/sheets/api/limits).
 *
 * The pacing is local. Another box on the same Google account, and ky's own
 * retry of a 5xx, are not counted; the margin below 60 and the wait after a
 * 429 cover those. An instance lives for one sync or one request, so a quota
 * that ran out stays run out for the rest of it and later calls fail at once.
 */

import { setTimeout as delay } from "node:timers/promises";
import { isHTTPError } from "ky";

const WINDOW_MS = 60_000;
const REQUESTS_PER_WINDOW = 50;
/** Google's schedule, 2^n seconds; together a little over the one-minute refill. */
const RETRY_WAITS_MS = [2_000, 4_000, 8_000, 16_000, 32_000];
const MAX_JITTER_MS = 1_000;
const MAX_RETRY_AFTER_MS = 64_000;
/**
 * All waiting one instance may do. A sync holds the Drive mirror lock, and
 * another Drive command gives up on that lock after 5 minutes.
 */
const TOTAL_WAIT_MS = 180_000;

/** The Sheets quota left no room for a request: Google refused it, or this instance used up its waiting time. */
export class SheetsQuotaError extends Error {
  constructor() {
    super("The Google Sheets rate limit is used up for now. Try again in a few minutes");
    this.name = "SheetsQuotaError";
  }
}

export interface SheetsQuota {
  /** Make one Sheets request, waiting as the quota needs. Throws {@link SheetsQuotaError}. */
  run<T>(request: () => Promise<T>): Promise<T>;
}

export interface SheetsQuotaClock {
  now(): number;
  wait(ms: number): Promise<void>;
  /** In [0, 1). */
  random(): number;
}

const realClock: SheetsQuotaClock = {
  now: () => Date.now(),
  wait: async (ms) => { await delay(ms); },
  random: () => Math.random(),
};

/** `Retry-After` in ms (seconds or an HTTP date), or null when absent or unreadable. */
function retryAfterMs(header: string | null, now: number): number | null {
  if (header === null || header.trim() === "") return null;
  const seconds = Number(header);
  const ms = Number.isNaN(seconds) ? Date.parse(header) - now : seconds * 1000;
  return Number.isNaN(ms) ? null : Math.max(0, ms);
}

export function createSheetsQuota(opts?: { clock?: SheetsQuotaClock }): SheetsQuota {
  const clock = opts?.clock ?? realClock;
  /** Start times of the requests in the current window, oldest first. */
  let started: number[] = [];
  let waited = 0;
  let exhausted = false;

  function stop(): never {
    exhausted = true;
    throw new SheetsQuotaError();
  }

  async function wait(ms: number): Promise<void> {
    if (waited + ms > TOTAL_WAIT_MS) stop();
    waited += ms;
    await clock.wait(ms);
  }

  async function takeSlot(): Promise<void> {
    for (;;) {
      if (exhausted) throw new SheetsQuotaError();
      const now = clock.now();
      started = started.filter((at) => at > now - WINDOW_MS);
      const oldest = started[0];
      if (oldest === undefined || started.length < REQUESTS_PER_WINDOW) {
        started.push(now);
        return;
      }
      await wait(oldest + WINDOW_MS - now);
    }
  }

  return {
    async run(request) {
      for (let attempt = 0; ; attempt++) {
        await takeSlot();
        try {
          return await request();
        } catch (e) {
          if (!isHTTPError(e) || e.response.status !== 429) throw e;
          const scheduled = RETRY_WAITS_MS[attempt];
          if (scheduled === undefined) stop();
          const asked = retryAfterMs(e.response.headers.get("retry-after"), clock.now());
          if (asked !== null && asked > MAX_RETRY_AFTER_MS) stop();
          await wait((asked ?? scheduled) + Math.round(clock.random() * MAX_JITTER_MS));
        }
      }
    },
  };
}
