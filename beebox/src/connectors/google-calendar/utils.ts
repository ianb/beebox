/**
 * Calendar utilities — parse .ics files and query events.
 *
 * Reads from local _content/calendar/*.ics files. No API calls.
 * Supports recurring events via RRULE expansion using ical.js.
 */

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { errnoCode } from "../../shared/error-guards.js";
// eslint-disable-next-line import-x/no-rename-default
import ICAL from "ical.js";
import { invariant } from "../../shared/invariant.js";

/**
 * Narrow an ical.js value to an `ICAL.Time`, or `null`. ical.js's typings both
 * oversell (`getFirstPropertyValue`/`startDate`/`iterator().next()` are declared
 * always-`Time` but return `null`/`undefined` on a malformed or exhausted
 * VEVENT) and undersell (a property's first value may be a string/number, not a
 * `Time`). A real `instanceof` check replaces every ad-hoc `as ICAL.Time | null`
 * cast with a runtime-verified narrowing.
 */
export function asIcalTime(value: unknown): ICAL.Time | null {
  return value instanceof ICAL.Time ? value : null;
}

class InvalidTimespanError extends Error {
  constructor(input: string) {
    super(`Invalid timespan: "${input}". Use days, weeks or months, e.g. "7d", "2w", "1m".`);
    this.name = "InvalidTimespanError";
  }
}

class UnknownTimespanUnitError extends Error {
  constructor(unit: string) {
    super(`Unknown timespan unit: "${unit}"`);
    this.name = "UnknownTimespanUnitError";
  }
}

export interface CalendarEvent {
  uid: string;
  summary: string;
  description?: string;
  location?: string;
  start: Date;
  end: Date;
  allDay: boolean;
  status: string;
  /** true if the event's TRANSP is OPAQUE (default), false if TRANSPARENT */
  opaque: boolean;
  /** Source calendar ID from X-BBX-CALENDAR-ID */
  calendarId?: string;
  /** Source calendar display name from X-BBX-CALENDAR-NAME */
  calendarName?: string;
  /** Source calendar access role from X-BBX-CALENDAR-ROLE (owner, writer, reader) */
  calendarRole?: string;
  /** Just the filename, e.g. "2026-02-18_abc123.ics" */
  filename: string;
  /** True if this event is from a recurring series */
  recurring?: boolean;
}

/** What span to list events for. */
export interface EventRange {
  from: Date;
  to: Date;
  /**
   * The same span as the reader's calendar days (`YYYY-MM-DD`, `to` excluded).
   * An all-day event is a date, not an instant, so when the reader may be in
   * another zone than this process it is placed by these. Without them the
   * process's own zone is the reader's.
   */
  days?: { from: string; to: string };
}

/** The calendar date of a local midnight, as ical.js gives an all-day DTSTART. */
export function localDate(date: Date): string {
  return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/**
 * Shared metadata extracted from a VEVENT component.
 */
interface VeventMeta {
  summary: string;
  description?: string;
  location?: string;
  status: string;
  opaque: boolean;
  calendarId?: string;
  calendarName?: string;
  calendarRole?: string;
}

function extractMeta(vevent: ICAL.Component): VeventMeta {
  const event = new ICAL.Event(vevent);
  const transp = String(vevent.getFirstPropertyValue("transp") || "OPAQUE").toUpperCase();
  const calId = vevent.getFirstPropertyValue("x-bbx-calendar-id");
  const calName = vevent.getFirstPropertyValue("x-bbx-calendar-name");
  const calRole = vevent.getFirstPropertyValue("x-bbx-calendar-role");

  const meta: VeventMeta = {
    summary: event.summary || "(no title)",
    status: String(vevent.getFirstPropertyValue("status") || "CONFIRMED"),
    opaque: transp !== "TRANSPARENT",
  };
  if (event.description) meta.description = event.description;
  if (event.location) meta.location = event.location;
  if (calId) meta.calendarId = String(calId);
  if (calName) meta.calendarName = String(calName);
  if (calRole) meta.calendarRole = String(calRole);
  return meta;
}

/**
 * Parse a single .ics file into CalendarEvent(s).
 * Non-recurring events return a single event.
 * Recurring events are expanded within the given date range.
 * Without a range, recurring events return only their first occurrence.
 */
export function parseIcsContent(
  content: string,
  opts: { filename: string; range?: EventRange },
): CalendarEvent[] {
  const { filename, range } = opts;
  try {
    const parsed = ICAL.parse(content);
    const comp = new ICAL.Component(parsed);
    const vevent = comp.getFirstSubcomponent("vevent");
    if (!vevent) return [];

    const event = new ICAL.Event(vevent);
    const meta = extractMeta(vevent);

    if (meta.status === "CANCELLED") return [];

    // Check if this is a recurring event
    if (event.isRecurring() && range) {
      return expandRecurring(event, { meta, filename, range });
    }

    // Non-recurring event (or no range given): parse directly. A missing
    // DTSTART/DTEND is a real possibility on malformed .ics input, so
    // asIcalTime narrows to Time-or-null with a runtime check.
    const dtstart = asIcalTime(vevent.getFirstPropertyValue("dtstart"));
    const dtend = asIcalTime(vevent.getFirstPropertyValue("dtend"));
    const allDay = dtstart ? dtstart.isDate : false;

    const result: CalendarEvent = {
      uid: event.uid || filename,
      summary: meta.summary,
      start: dtstart ? dtstart.toJSDate() : new Date(0),
      end: dtend ? dtend.toJSDate() : (dtstart ? dtstart.toJSDate() : new Date(0)),
      allDay,
      status: meta.status,
      opaque: meta.opaque,
      filename,
    };
    if (meta.description) result.description = meta.description;
    if (meta.location) result.location = meta.location;
    if (meta.calendarId) result.calendarId = meta.calendarId;
    if (meta.calendarName) result.calendarName = meta.calendarName;
    if (meta.calendarRole) result.calendarRole = meta.calendarRole;
    return [result];
  } catch (err: unknown) {
    console.warn(`Failed to parse ${opts.filename}:`, err);
    return [];
  }
}

/**
 * Expand a recurring event into individual occurrences within a date range.
 */
function expandRecurring(
  event: ICAL.Event,
  opts: { meta: VeventMeta; filename: string; range: EventRange },
): CalendarEvent[] {
  const { meta, filename, range } = opts;
  const results: CalendarEvent[] = [];
  const rangeStart = range.days ? ICAL.Time.fromDateString(range.days.from) : ICAL.Time.fromJSDate(range.from, false);
  const rangeEnd = range.days ? ICAL.Time.fromDateString(range.days.to) : ICAL.Time.fromJSDate(range.to, false);

  // Calculate duration from first occurrence for computing end times.
  // ical.js declares startDate/endDate as always-Time, but both getters fall
  // through to `this._firstProp(...)`, which returns undefined for a
  // malformed VEVENT missing DTSTART/DTEND — the library's own doc example
  // for RecurExpansion#next() below shows the same undersell.
  const dtstart = asIcalTime(event.startDate);
  const dtend = asIcalTime(event.endDate);
  const duration = dtend && dtstart
    ? dtend.subtractDate(dtstart)
    : null;

  const iter = event.iterator();
  let occurrence: ICAL.Time | null;
  // Two limits. Occurrences before the range are walked past, not kept, so a
  // daily series that began years ago must not use up the cap before reaching
  // the range (it used to: a 500-step limit counted them). The walk limit
  // stops a rule that never advances; the kept limit bounds the result.
  let walked = 0;
  let kept = 0;
  const MAX_WALKED = 100_000;
  const MAX_KEPT = 500;

  // RecurExpansion#next() is declared as always-Time, but returns a falsy
  // value once the iteration is exhausted (see the class's own usage example).
  while ((occurrence = asIcalTime(iter.next())) && kept < MAX_KEPT) {
    if (++walked > MAX_WALKED) {
      console.warn(`${filename}: stopped expanding a recurring event after ${String(MAX_WALKED)} occurrences without reaching the range`);
      break;
    }
    // A timed occurrence compares by instant: ical.js would read the range's
    // floating times as UTC, and drop an evening event west of it. An all-day
    // one has no instant and compares by date.
    const occStart = occurrence.toJSDate();
    // Past our range — stop iterating
    if (occurrence.isDate ? occurrence.compare(rangeEnd) >= 0 : occStart >= range.to) break;
    // Before our range — skip
    if (occurrence.isDate ? occurrence.compare(rangeStart) < 0 : occStart < range.from) continue;
    kept++;

    let occEnd: Date;
    if (duration) {
      const endTime = occurrence.clone();
      endTime.addDuration(duration);
      occEnd = endTime.toJSDate();
    } else {
      occEnd = occStart;
    }

    const allDay = occurrence.isDate;

    const result: CalendarEvent = {
      uid: event.uid || filename,
      summary: meta.summary,
      start: occStart,
      end: occEnd,
      allDay,
      status: meta.status,
      opaque: meta.opaque,
      filename,
      recurring: true,
    };
    if (meta.description) result.description = meta.description;
    if (meta.location) result.location = meta.location;
    if (meta.calendarId) result.calendarId = meta.calendarId;
    if (meta.calendarName) result.calendarName = meta.calendarName;
    if (meta.calendarRole) result.calendarRole = meta.calendarRole;
    results.push(result);
  }

  return results;
}

/**
 * Load events from the calendar directory within a date range, sorted by start time.
 * Recurring events are expanded into individual occurrences.
 */
export async function loadAllEvents(
  calendarDir: string,
  range?: EventRange,
): Promise<CalendarEvent[]> {
  let files: string[];
  try {
    files = await fs.readdir(calendarDir);
  } catch (e) {
    // Calendar dir may not exist (no calendar synced yet) — that's a normal
    // empty result. Log so a permissions/IO failure isn't mistaken for "no
    // events".
    if (errnoCode(e) !== "ENOENT") {
      console.warn(`Could not read calendar dir ${calendarDir}, returning no events:`, e);
    }
    return [];
  }

  const icsFiles = files.filter((f) => f.endsWith(".ics"));
  const events: CalendarEvent[] = [];

  for (const file of icsFiles) {
    const content = await fs.readFile(path.join(calendarDir, file), "utf-8");
    const parsed = parseIcsContent(content, { filename: file, ...(range ? { range } : {}) });
    events.push(...parsed);
  }

  events.sort((a, b) => a.start.getTime() - b.start.getTime());
  return events;
}

/**
 * Filter events to those overlapping the given date range.
 */
export function filterByDateRange(
  events: CalendarEvent[],
  range: EventRange
): CalendarEvent[] {
  const { days } = range;
  return events.filter((e) => {
    if (!e.allDay || days === undefined) return e.start < range.to && e.end > range.from;
    const start = localDate(e.start);
    // An event with no end date lasts its one day.
    return start < days.to && (start >= days.from || localDate(e.end) > days.from);
  });
}

/**
 * Format an event for terminal display.
 *
 * Format:
 *   Mon Feb 17  10:00-11:00  Weekly standup  [loc]
 *   Mon Feb 17  14:00-15:00  Team lunch  [free]
 *   Tue Feb 18  all day      Dentist
 *   Fri Feb 20  19:00-21:00  GRS Musical  (GRS School Calendar)
 *
 * Events on owned calendars: show [free] only if transparent.
 * Events on subscribed calendars: show calendar name in parens.
 */
export function formatEvent(event: CalendarEvent): string {
  const dayStr = event.start.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric",
  });

  let timeStr: string;
  if (event.allDay) {
    timeStr = "all day     ";
  } else {
    const startTime = event.start.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    const endTime = event.end.toLocaleTimeString("en-US", {
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    });
    timeStr = `${startTime}-${endTime}`;
  }

  const isOwned = !event.calendarRole || event.calendarRole === "owner" || event.calendarRole === "writer";

  const tags: string[] = [];
  // Only show [free] for events on owned calendars that are explicitly transparent
  if (isOwned && !event.opaque) tags.push("free");
  if (event.location) tags.push("loc");
  if (event.description) tags.push("desc");
  const tagStr = tags.length > 0 ? `  [${tags.join(", ")}]` : "";

  // Show calendar name for subscribed (non-owned) calendars
  const calStr = !isOwned && event.calendarName
    ? `  (${event.calendarName})`
    : "";

  return `${dayStr}  ${timeStr}  ${event.summary}${tagStr}${calStr}`;
}

/**
 * Validate that non-all-day events in an ICS file have timezone info (TZID on DTSTART).
 * Returns null if valid, or an error message string if invalid.
 */
export function validateIcsTimezone(content: string): string | null {
  try {
    const parsed = ICAL.parse(content);
    const comp = new ICAL.Component(parsed);
    const vevent = comp.getFirstSubcomponent("vevent");
    if (!vevent) return "No VEVENT component found";

    const dtstart = vevent.getFirstProperty("dtstart");
    if (!dtstart) return "No DTSTART property found";

    const dtValue = asIcalTime(dtstart.getFirstValue());
    if (dtValue && dtValue.isDate) return null; // All-day event — no timezone needed

    const tzid = dtstart.getParameter("tzid");
    if (!tzid) {
      return "Non-all-day event missing TZID on DTSTART. Include a VTIMEZONE component and TZID parameter (e.g., DTSTART;TZID=America/Chicago:20260401T140000).";
    }

    return null;
  } catch (err: unknown) {
    return `Failed to parse ICS: ${err}`;
  }
}

/**
 * Parse a timespan string like "3d", "2w", "1m" into milliseconds from now.
 * Supports: Nd (days), Nw (weeks), Nm (months, approximated as 30d).
 * Plain number treated as days.
 */
export function parseTimespan(input: string): number {
  const match = input.match(/^(\d+)\s*([dmw]?)$/i);
  if (!match) {
    throw new InvalidTimespanError(input);
  }
  invariant(match[1] !== undefined, "capture group 1 is non-optional in the timespan regex");
  const n = parseInt(match[1], 10);
  const unit = (match[2] || "d").toLowerCase();
  const DAY = 24 * 60 * 60 * 1000;
  switch (unit) {
    case "d": return n * DAY;
    case "w": return n * 7 * DAY;
    case "m": return n * 30 * DAY;
    default:
      // The regex above only admits d/w/m (empty defaulted to "d"), so this is
      // unreachable — but throw rather than silently treat an unknown unit as
      // days, matching the throwing duration parsers elsewhere.
      throw new UnknownTimespanUnitError(unit);
  }
}
