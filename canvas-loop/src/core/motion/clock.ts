// The runtime's fixed step rate, shared by the browser loop and the motion
// helpers: time in seconds is the step count over this rate.

/** Steps per second in the browser runtime; the headless runner uses `--fps` (default the same). */
export const TICKS_PER_SECOND = 60;
