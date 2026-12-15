// The runtime's fixed tick rate, shared by the browser loop and the motion
// helpers: time in seconds is the tick count over this rate.

/** Ticks per second in the browser runtime; the headless runner uses `--tick-rate` (default the same). */
export const TICKS_PER_SECOND = 60;
