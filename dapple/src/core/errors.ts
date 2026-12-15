// Errors raised by the shared drawing engine (both runtimes). The preset bans
// literal messages passed to `*Error(...)`, so each class owns its template and
// callers pass structured detail.

/** Thrown when a figure misuses the drawing API (for example, a bad brush field). */
export class SketchUsageError extends Error {
  name = "SketchUsageError";
  constructor(options: { detail: string }) {
    super(`Figure API misuse: ${options.detail}`);
  }
}

/** Throw unless `value` is a finite number in 0..1; `what` names it in the message. */
export function assertUnit(value: number, what: string): void {
  if (!Number.isFinite(value) || value < 0 || value > 1) {
    throw new SketchUsageError({ detail: `${what} must be a number in 0..1, got ${value}` });
  }
}
