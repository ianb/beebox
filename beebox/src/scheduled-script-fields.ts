/**
 * Field-level Zod validators for scheduled-script timing fields. Split out
 * of scheduled-script.tsx to keep that file under the line limit.
 *
 * `at`/`until`/`cron`/`rrule` are only parse-checked lazily at evaluation
 * time otherwise — a malformed value passes card validation and then does
 * nothing at runtime (see
 * issues/closed/bugs/2026-08-10-invalid-schedule-dates-silently-inert.md).
 */

import { z } from "zod";
import { CronExpressionParser } from "cron-parser";
import rrulePkg from "rrule";
import { LOUDNESS, targetStringSchema } from "./core/notification/intent.js";
import { resolveRefPath } from "./shared/ref-path/core.js";
import { err, ok, type Result } from "./shared/result.js";
import { instantOfWallClock, instantsForWallTime, isValidTimeZone, wallClockAsUtc } from "./shared/zoned-time.js";

const { rrulestr } = rrulePkg;

/** A schedule's repeat rule, answering in real instants. `date` itself never counts. */
interface ScheduleRule {
  after: (date: Date) => Date | null;
  before: (date: Date) => Date | null;
  toText: () => string;
}

/**
 * Parse a scheduled script's `rrule`. rrule takes the parse time as the start
 * of a rule with no DTSTART, and the scheduler parses on every check, so a rule
 * like `FREQ=WEEKLY;BYDAY=MO` had a fresh occurrence "now" on every tick of a
 * Monday (issues/closed/bugs/2026-10-27-rrule-without-dtstart-is-due-on-every-tick.md).
 * Such a rule instead starts at midnight UTC of `anchor`'s day: the day of the
 * last run (or the baseline) for a due or missed-occurrence check, so its
 * occurrences are stable times on matching days. The DTSTART goes into the
 * text, not rrulestr's `dtstart` option, which a multi-line rule (EXDATE,
 * RDATE) ignores. A rule with its own DTSTART is parsed as written.
 *
 * With a `timezone` the rule repeats on that zone's clock, so 9:00 stays 9:00
 * across a clock change. rrule reads a start with no `Z` as if it were UTC, so
 * the rule runs on clock readings and each result is turned into its instant.
 * `zonedRruleProblem` says which rules that works for.
 */
export function parseScheduleRrule(value: string, { anchor, timezone }: { anchor: Date; timezone: string | undefined }): ScheduleRule {
  if (timezone !== undefined) return zonedRule(rrulestr(value), timezone);
  const rule = rrulestr(withDtstart(value, anchor));
  return { after: (date) => rule.after(date, false), before: (date) => rule.before(date, false), toText: () => rule.toText() };
}

function withDtstart(value: string, anchor: Date): string {
  if (/\bDTSTART\b/iu.test(value)) return value;
  const day = anchor.toISOString().slice(0, 10).replaceAll("-", "");
  const lines = value.split(/\r?\n/u).map((line) => line.trim()).filter((line) => line !== "");
  // A bare `FREQ=...` line is the RRULE; a multi-line value names its lines.
  const named = lines.map((line) => (/^[A-Z-]+[:;]/iu.test(line) ? line : `RRULE:${line}`));
  return [`DTSTART:${day}T000000Z`, ...named].join("\n");
}

/** Wider than any clock change, so readings this far apart are in the same order as their instants. */
const CLOCK_CHANGE_MARGIN_MS = 3 * 60 * 60 * 1000;

function zonedRule(rule: ReturnType<typeof rrulestr>, timezone: string): ScheduleRule {
  const readingBeside = (date: Date, shift: number): Date => new Date(wallClockAsUtc(date, timezone).getTime() + shift);
  /** The instants of the readings around `date`, where a clock change can put them out of order. */
  const near = (date: Date): Date[] =>
    rule.between(readingBeside(date, -CLOCK_CHANGE_MARGIN_MS), readingBeside(date, CLOCK_CHANGE_MARGIN_MS), true).map((reading) => instantOfWallClock(reading, timezone));
  const earliest = (dates: Date[]): Date | null => dates.toSorted((a, b) => a.getTime() - b.getTime())[0] ?? null;
  const latest = (dates: Date[]): Date | null => dates.toSorted((a, b) => b.getTime() - a.getTime())[0] ?? null;
  const instant = (reading: Date | null): Date | null => (reading === null ? null : instantOfWallClock(reading, timezone));
  // Each search finds a candidate near the date, else beyond that range, then looks around the candidate for one a clock change moved ahead of it.
  return {
    after: (date) => {
      const later = (around: Date): Date | null => earliest(near(around).filter((at) => at > date));
      const found = later(date) ?? instant(rule.after(readingBeside(date, CLOCK_CHANGE_MARGIN_MS), false));
      return found === null ? null : later(found);
    },
    before: (date) => {
      const earlier = (around: Date): Date | null => latest(near(around).filter((at) => at < date));
      const found = earlier(date) ?? instant(rule.before(readingBeside(date, -CLOCK_CHANGE_MARGIN_MS), false));
      return found === null ? null : earlier(found);
    },
    toText: () => rule.toText(),
  };
}

/**
 * Why an `rrule` cannot run in a `timezone`, or null when it can. The start is
 * required, so the due check and the health check count from the same day.
 */
export function zonedRruleProblem(value: string): string | null {
  if (/\bTZID\b/iu.test(value) || /\d{8}T\d{6}Z/iu.test(value)) {
    return "with a timezone, write the rrule's times as local time, with no Z and no TZID (DTSTART=20261102T090000)";
  }
  if (!/\bDTSTART\b/iu.test(value)) return "with a timezone, an rrule needs its first time as local time: add ;DTSTART=<yyyymmdd>T<hhmmss>";
  return null;
}

const LOCAL_DATETIME = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?)?$/;

/**
 * An `at` or `until` as an instant. A value with an offset is read as written; one
 * without is a clock time in `timezone`. A clock time that is skipped or comes
 * twice when the clocks change has no single instant, and is refused.
 */
export function zonedDatetime(value: string, timezone: string): Result<Date> {
  const match = LOCAL_DATETIME.exec(value);
  if (match === null) return ok(new Date(value));
  const [, year, month, day, hour, minute, second] = match;
  const wall = { year: Number(year), month: Number(month), day: Number(day), hour: Number(hour ?? "0"), minute: Number(minute ?? "0"), second: Number(second ?? "0") };
  const instants = instantsForWallTime(wall, timezone);
  const [first] = instants;
  if (first === undefined) return err(`${value} does not exist in ${timezone} (the clocks skip it); add an offset`);
  if (instants.length > 1) return err(`${value} happens twice in ${timezone} (the clocks fall back); add an offset to pick one`);
  return ok(first);
}

// `new Date()` alone is far too permissive ("5" parses as May 2001), so
// require an ISO 8601 shape first: date, optionally time, optionally zone.
const ISO_DATETIME_SHAPE = /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/;

/** An ISO 8601 datetime that also parses to a real date. Used for `at`/`until`. */
export const DatetimeField = z.string().refine(
  (value) => ISO_DATETIME_SHAPE.test(value) && !isNaN(new Date(value).getTime()),
  { message: "must be an ISO 8601 datetime (e.g. 2026-09-01T14:30:00)" }
);

export const CronField = z.string().refine(
  (value) => {
    try {
      // Exercise prev(), not just parse — it's what isCronDue calls, and an
      // expression can construct but still fail to produce an occurrence.
      CronExpressionParser.parse(value).prev();
      return true;
    } catch (_e) {
      return false;
    }
  },
  { message: "invalid cron expression" }
);

/** The IANA zone a schedule's times are written in. */
export const TimezoneField = z.string().refine(isValidTimeZone, { message: "must be an IANA time zone (e.g. America/Chicago)" });

export const RruleField = z.string().refine(
  (value) => {
    try {
      parseScheduleRrule(value, { anchor: new Date(), timezone: undefined });
      return true;
    } catch (_e) {
      return false;
    }
  },
  { message: "invalid RRULE" }
);

/** A card path inside the box, resolved like every other ref (fails closed on `..`). */
const ContextRefField = z.string().refine(
  (value) => resolveRefPath({ fromPath: undefined, ref: value, kind: "card" }) !== null,
  { message: "must be a card path inside the box (e.g. _content/pets/pepper-shots.todo.card)" }
);

/** `notify:` on a scheduled script: the notification the tick sends in place of running a command. */
export const NotifyField = z.strictObject({
  title: z.string().regex(/\S/, { message: "a notification needs a title" }),
  body: z.string().optional(),
  loudness: z.enum(LOUDNESS).optional(),
  target: targetStringSchema.optional(),
  context: ContextRefField.optional(),
});
export type ScheduleNotify = z.infer<typeof NotifyField>;
