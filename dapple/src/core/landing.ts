import { SketchUsageError } from "./errors.js";

/** Ordered, inclusive indices in an airborne clip. */
export interface FlightClip {
  /** Last pose of launch, shared with the start of flight. */
  readonly first: number;
  /** Last gathered pose before reaching for the surface. */
  readonly gathered: number;
  /** Pose shared with the start of the landing clip. */
  readonly contact: number;
  /** Ticks before contact at which the gathered pose should be reached. */
  readonly prepareTicks: number;
}

export interface FlightTiming {
  /** Whole ticks since leaving the first pose. */
  readonly elapsed: number;
  /** Predicted ticks to touchdown. One is the final airborne tick. */
  readonly remaining: number;
  /** Supply the previous result to ease a revised forecast. Omit when seeking. */
  readonly previous?: number;
}

/** Time a leap against the current contact prediction. Samples the whole
 * available arc, then opens the legs. A revised forecast can back up one
 * pose per tick or advance faster to meet an unexpectedly early landing. */
export function landingFrame(clip: FlightClip, timing: FlightTiming): number {
  const { first, gathered, contact, prepareTicks } = clip;
  const { elapsed, remaining, previous } = timing;
  if (
    ![first, gathered, contact, prepareTicks, elapsed, remaining].every(Number.isSafeInteger) ||
    first < 0 ||
    first > gathered ||
    gathered > contact ||
    prepareTicks < 2 ||
    elapsed < 0 ||
    remaining < 0 ||
    (previous !== undefined && (!Number.isSafeInteger(previous) || previous < first || previous > contact))
  ) {
    throw new SketchUsageError({
      detail:
        "Expected ordered nonnegative flight frames, an in-range previous frame, at least two preparation ticks and nonnegative whole tick counts.",
    });
  }
  if (remaining <= 1) return contact;
  const target =
    remaining > prepareTicks
      ? first + (gathered - first) * (elapsed / (elapsed + (remaining - prepareTicks)))
      : gathered + (contact - gathered) * ((prepareTicks - remaining) / (prepareTicks - 1));
  const frame = Math.round(target);
  if (previous === undefined) return frame;
  if (frame < previous) return previous - 1;
  // Compress the remaining gesture only if two frames per tick won't suffice.
  return previous + Math.min(frame - previous, Math.max(2, Math.ceil((frame - previous) / remaining)));
}
