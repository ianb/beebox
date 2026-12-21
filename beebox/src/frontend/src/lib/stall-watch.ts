/**
 * A deadline that resets on progress: it ends work that has stopped, never
 * work that is only slow.
 *
 * Only time the tab is visible counts. Mobile browsers suspend timers and
 * throttle transfers when the page is hidden, so counting that as a stall
 * would abort healthy uploads the moment the person glances at another app.
 * A tab that comes back starts a fresh window.
 */

/**
 * How often the watchdog compares now against the last progress. Finer than
 * the windows in use, so the abort lands promptly once one trips.
 */
const STALL_CHECK_INTERVAL_MS = 2_000;

export interface StallWatch {
  /** Something moved: start the window again, with a new length if one is given. */
  touch: (windowMs?: number) => void;
  stop: () => void;
}

/** Calls `onStall` once if `windowMs` of visible time passes without a `touch`. */
export function startStallWatch(opts: { windowMs: number; onStall: () => void }): StallWatch {
  let { windowMs } = opts;
  let lastProgressAt = Date.now();

  const handleVisibility = (): void => {
    if (document.visibilityState === "visible") lastProgressAt = Date.now();
  };
  const stop = (): void => {
    window.clearInterval(timer);
    document.removeEventListener("visibilitychange", handleVisibility);
  };
  const timer = window.setInterval(() => {
    if (document.visibilityState === "hidden") {
      lastProgressAt = Date.now();
      return;
    }
    if (Date.now() - lastProgressAt < windowMs) return;
    stop();
    opts.onStall();
  }, STALL_CHECK_INTERVAL_MS);
  document.addEventListener("visibilitychange", handleVisibility);

  return {
    touch: (nextWindowMs) => {
      lastProgressAt = Date.now();
      if (nextWindowMs !== undefined) windowMs = nextWindowMs;
    },
    stop,
  };
}
