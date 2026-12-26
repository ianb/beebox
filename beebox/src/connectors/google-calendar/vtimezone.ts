/**
 * VTIMEZONE blocks for `.ics` files, built from an IANA zone name with the
 * Intl API. The change dates come from the zone itself: every offset change in
 * a span of years around now, found by search, then written as one yearly rule
 * when the years agree on one. Zones differ (the United States changes on the
 * second Sunday of March, Europe on the last), so no rule is assumed.
 */

// eslint-disable-next-line import-x/no-rename-default
import ICAL from "ical.js";

const MINUTE_MS = 60_000;
/** Enough years for a rule to land on every weekday alignment, so "last" and "fourth" are told apart. */
const YEARS_BEFORE = 2;
const YEARS_AFTER = 10;
const WEEKDAYS = ["SU", "MO", "TU", "WE", "TH", "FR", "SA"] as const;

/** One formatter per zone: building one costs far more than using it, and a block needs hundreds of readings. */
const wallFormats = new Map<string, Intl.DateTimeFormat>();

function wallFormat(timeZone: string): Intl.DateTimeFormat {
  const known = wallFormats.get(timeZone);
  if (known !== undefined) return known;
  const format = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  });
  wallFormats.set(timeZone, format);
  return format;
}

/** Wall-clock time of `instant` in the IANA zone `timeZone`, as "2026-04-01T14:00:00". */
export function wallTimeIn(instant: Date, timeZone: string): string {
  const parts = wallFormat(timeZone).formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes): string => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}`;
}

/** Minutes `tzid` is ahead of UTC at `ms`, a whole second. */
function offsetMinutes(ms: number, tzid: string): number {
  return Math.round((Date.parse(`${wallTimeIn(new Date(ms), tzid)}Z`) - ms) / MINUTE_MS);
}

/** One change of the zone's offset. */
interface OffsetChange {
  ms: number;
  from: number;
  to: number;
  /** Wall time of the change on the clock before it, its fields read as UTC. */
  wall: Date;
}

/** Found once per zone and span: a sync writes one block for every event. */
const foundChanges = new Map<string, readonly OffsetChange[]>();

/** Every offset change of `tzid` from the start of `firstYear` to the end of `lastYear`. */
function offsetChanges(tzid: string, span: { firstYear: number; lastYear: number }): readonly OffsetChange[] {
  const key = `${tzid} ${String(span.firstYear)}`;
  const changes = foundChanges.get(key) ?? findOffsetChanges(tzid, span);
  foundChanges.set(key, changes);
  return changes;
}

function findOffsetChanges(tzid: string, { firstYear, lastYear }: { firstYear: number; lastYear: number }): OffsetChange[] {
  const changes: OffsetChange[] = [];
  let start = Date.UTC(firstYear, 0, 1);
  let from = offsetMinutes(start, tzid);
  // Half-month steps: some zones change twice about a month apart (Morocco, around Ramadan).
  for (let half = 1; half <= (lastYear - firstYear + 1) * 24; half++) {
    const end = Date.UTC(firstYear, Math.floor(half / 2), half % 2 === 0 ? 1 : 16);
    const to = offsetMinutes(end, tzid);
    if (to !== from) {
      let before = start;
      let after = end;
      while (after - before > MINUTE_MS) {
        const middle = before + Math.floor((after - before) / 2 / MINUTE_MS) * MINUTE_MS;
        if (offsetMinutes(middle, tzid) === from) before = middle;
        else after = middle;
      }
      changes.push({ ms: after, from, to, wall: new Date(after + from * MINUTE_MS) });
    }
    start = end;
    from = to;
  }
  return changes;
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

/** The yearly rule all of `changes` (one each year) follow, with its first date in 1970, or null when there is none. */
function yearlyRule(changes: readonly OffsetChange[]): { rrule: string; dtstart: string } | null {
  const [first] = changes;
  if (first === undefined) return null;
  const month = first.wall.getUTCMonth();
  const weekday = first.wall.getUTCDay();
  const time = first.wall.toISOString().slice(11, 19);
  const same = changes.every(({ wall, from, to }) => wall.getUTCMonth() === month && wall.getUTCDay() === weekday
    && wall.toISOString().slice(11, 19) === time && from === first.from && to === first.to);
  if (!same) return null;
  const nth = Math.ceil(first.wall.getUTCDate() / 7);
  const isNth = changes.every(({ wall }) => Math.ceil(wall.getUTCDate() / 7) === nth);
  const isLast = changes.every(({ wall }) => wall.getUTCDate() + 7 > daysInMonth(wall.getUTCFullYear(), month));
  if (!isNth && !isLast) return null;
  const firstDay = 1 + ((weekday - new Date(Date.UTC(1970, month, 1)).getUTCDay() + 7) % 7);
  const nthDay = firstDay + (nth - 1) * 7;
  const lastDay = firstDay + Math.floor((daysInMonth(1970, month) - firstDay) / 7) * 7;
  const date = new Date(Date.UTC(1970, month, isNth ? nthDay : lastDay)).toISOString().slice(0, 10);
  return {
    rrule: `FREQ=YEARLY;BYMONTH=${String(month + 1)};BYDAY=${isNth ? String(nth) : "-1"}${WEEKDAYS[weekday] ?? ""}`,
    dtstart: `${date}T${time}`,
  };
}

/**
 * ical.js's utc-offset property type expects input in the colon-separated
 * form "+HH:MM" (it strips the colon on serialization via slice(0,3)+slice(4,6)).
 * Passing "+HHMM" without the colon produces a truncated "+HH0" in the .ics output.
 */
function formatOffset(minutes: number): string {
  const sign = minutes >= 0 ? "+" : "-";
  const abs = Math.abs(minutes);
  const h = String(Math.floor(abs / 60)).padStart(2, "0");
  const m = String(abs % 60).padStart(2, "0");
  return `${sign}${h}:${m}`;
}

/** The zone's short name at `ms`, such as "GMT-5". */
function zoneName(ms: number, tzid: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tzid, timeZoneName: "shortOffset", hour: "numeric" }).formatToParts(new Date(ms));
  return parts.find((p) => p.type === "timeZoneName")?.value ?? tzid;
}

/**
 * Add a STANDARD or DAYLIGHT part.
 *
 * Note: ICAL.Time.fromDateTimeString requires ISO 8601 "extended" format
 * (YYYY-MM-DDTHH:MM:SS, 19+ chars) — it rejects the iCal "basic" format
 * (YYYYMMDDTHHMMSS). The serialized output in the .ics file still uses the
 * basic format per RFC 5545; only the parser input needs the separators.
 */
function addObservance(
  vtimezone: ICAL.Component,
  opts: { dtstart: string; rrule?: string; from: number; to: number; name: string },
): void {
  const part = new ICAL.Component(opts.to > opts.from ? "daylight" : "standard");
  part.updatePropertyWithValue("dtstart", ICAL.Time.fromDateTimeString(opts.dtstart));
  if (opts.rrule !== undefined) part.updatePropertyWithValue("rrule", ICAL.Recur.fromString(opts.rrule));
  part.updatePropertyWithValue("tzoffsetfrom", formatOffset(opts.from));
  part.updatePropertyWithValue("tzoffsetto", formatOffset(opts.to));
  part.updatePropertyWithValue("tzname", opts.name);
  vtimezone.addSubcomponent(part);
}

/** Generate a VTIMEZONE component for an IANA timezone name, right for the years around `aroundYear` (default: this one). */
export function generateVtimezone(tzid: string, aroundYear?: number): ICAL.Component {
  const year = aroundYear ?? new Date().getUTCFullYear();
  const vtimezone = new ICAL.Component("vtimezone");
  vtimezone.updatePropertyWithValue("tzid", tzid);

  const years = YEARS_BEFORE + YEARS_AFTER + 1;
  const firstYear = year - YEARS_BEFORE;
  const changes = offsetChanges(tzid, { firstYear, lastYear: year + YEARS_AFTER });
  if (changes.length === 0) {
    const now = Date.UTC(year, 0, 15);
    const offset = offsetMinutes(now, tzid);
    addObservance(vtimezone, { dtstart: "1970-01-01T00:00:00", from: offset, to: offset, name: zoneName(now, tzid) });
    return vtimezone;
  }

  const toStandard = changes.filter((c) => c.to < c.from);
  const toDaylight = changes.filter((c) => c.to > c.from);
  const rules = [toStandard, toDaylight].map((group) => ({ last: group.at(-1), rule: group.length === years ? yearlyRule(group) : null }));
  if (rules.every(({ rule }) => rule !== null)) {
    for (const { last, rule } of rules) {
      if (last !== undefined && rule !== null) addObservance(vtimezone, { ...rule, from: last.from, to: last.to, name: zoneName(last.ms, tzid) });
    }
    return vtimezone;
  }
  // No yearly rule fits (Morocco follows Ramadan): name each change. The part
  // for the span's start comes first; readers use it for anything earlier.
  const spanStart = Date.UTC(firstYear, 0, 1);
  const startOffset = offsetMinutes(spanStart, tzid);
  addObservance(vtimezone, { dtstart: "1970-01-01T00:00:00", from: startOffset, to: startOffset, name: zoneName(spanStart, tzid) });
  for (const change of changes) {
    addObservance(vtimezone, { dtstart: change.wall.toISOString().slice(0, 19), from: change.from, to: change.to, name: zoneName(change.ms, tzid) });
  }
  return vtimezone;
}

/**
 * Serialized VTIMEZONE block for an IANA timezone name — for embedding in
 * generated .ics examples (e.g. the box calendar skill), so an agent can copy
 * a correct block for the box's own zone instead of hand-writing DST rules.
 */
export function vtimezoneBlock(tzid: string, year?: number): string {
  return generateVtimezone(tzid, year).toString();
}
