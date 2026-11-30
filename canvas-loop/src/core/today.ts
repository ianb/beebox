// `u.today`: the date a sketch sees, as `YYYY-MM-DD`. A sketch cannot read the
// clock (the guards refuse `Date`), so the host gives it one date for the run:
// a browser figure the viewer's local date when it mounts, a headless run
// `--date` or the events file's `today` line, else `DEFAULT_TODAY`, so a
// transcript and a test do not change from one day to the next.
import { SketchUsageError } from "./errors.js";

/** The date a headless run uses when nothing names one. */
export const DEFAULT_TODAY = "2026-01-01";

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/u;

/** Why `value` is not a `YYYY-MM-DD` calendar date, or undefined when it is one. */
export function todayProblem(value: unknown): string | undefined {
  if (typeof value !== "string") return `a date must be a "YYYY-MM-DD" string, got ${typeof value}`;
  const match = ISO_DATE.exec(value);
  if (match === null) return `a date must be "YYYY-MM-DD", got ${JSON.stringify(value)}`;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (days === undefined || day < 1 || day > days) return `${JSON.stringify(value)} is not a calendar date`;
  return undefined;
}

/** A host's `today` option, checked (a bad value throws `SketchUsageError`), or the viewer's local date now. */
export function hostToday(value: string | undefined): string {
  if (value === undefined) return localToday();
  const problem = todayProblem(value);
  if (problem !== undefined) throw new SketchUsageError({ detail: `today: ${problem}` });
  return value;
}

/** The viewer's date in their local time zone now, as `YYYY-MM-DD`. */
export function localToday(): string {
  const now = new Date();
  const two = (n: number): string => String(n).padStart(2, "0");
  return `${String(now.getFullYear()).padStart(4, "0")}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}
