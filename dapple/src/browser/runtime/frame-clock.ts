// The browser runtime's tick clock input: how much time an animation frame
// advances the fixed 1/60 s ticks (engine.ts).

import { TICKS_PER_SECOND } from "../../core/motion/clock.js";

/** One tick: the runtime folds a `tick` per 1/60 s. */
export const TICK_MS = 1000 / TICKS_PER_SECOND;
/** A frame interval this close to a whole number of ticks is that number: a 60 Hz display's timestamps wander by a millisecond or two. */
const SNAP_MS = 2;
/** A longer gap (a background tab, a debugger) counts as one tick. */
const MAX_DT_MS = 250;

/**
 * The time a frame advances. Within `SNAP_MS` of a whole number of ticks it
 * is exactly that many: otherwise a 15.2 ms frame after a short remainder runs
 * no tick (no draw) and the 18.2 ms frame after it runs two, a visible stutter
 * on a 60 Hz display. Other rates (120 Hz, 144 Hz) are not near a whole tick
 * and keep their exact time.
 */
export function frameTime(dt: number): number {
  const whole = Math.round(dt / TICK_MS);
  return whole >= 1 && Math.abs(dt - whole * TICK_MS) <= SNAP_MS ? whole * TICK_MS : dt;
}

/** Frame intervals in, tick-clock time out: snapped (`frameTime`), with what snapping took or gave added back once it reaches half a tick, so a 55 Hz display still runs 60 ticks a second. */
export class FrameClock {
  #drift = 0;

  advance(raw: number): number {
    if (raw > MAX_DT_MS) {
      this.#drift = 0;
      return TICK_MS;
    }
    let dt = frameTime(raw);
    this.#drift += raw - dt;
    if (Math.abs(this.#drift) >= TICK_MS / 2) {
      dt += this.#drift;
      this.#drift = 0;
    }
    return dt;
  }

  reset(): void {
    this.#drift = 0;
  }
}
