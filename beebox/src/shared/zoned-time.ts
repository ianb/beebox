/**
 * Wall-clock time in an IANA time zone, over `Intl` alone. Shared by
 * `bbx remind`, which turns a person's local time into an instant, and by
 * scheduled scripts with a `timezone` (plan:app-cards, Track 3).
 */

export interface WallTime {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

/** Whether `Intl` accepts `timeZone` as an IANA zone. Node ships no zone list to check against. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch (_e) {
    return false;
  }
}

/** One formatter per zone: making one costs far more than using it, and a schedule asks many times. */
const formatters = new Map<string, Intl.DateTimeFormat>();

function wallFormatter(zone: string): Intl.DateTimeFormat {
  const known = formatters.get(zone);
  if (known !== undefined) return known;
  const made = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  });
  formatters.set(zone, made);
  return made;
}

/** The wall-clock parts of `instant` in `zone`. */
export function wallTimeIn(instant: Date, zone: string): WallTime {
  const parts = wallFormatter(zone).formatToParts(instant);
  const part = (type: Intl.DateTimeFormatPartTypes): number => Number(parts.find((p) => p.type === type)?.value);
  return { year: part("year"), month: part("month"), day: part("day"), hour: part("hour"), minute: part("minute"), second: part("second") };
}

export function wallAsUtcMs(wall: WallTime): number {
  return Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
}

/** Minutes `zone` is ahead of UTC at `instant`. */
export function offsetMinutes(instant: Date, zone: string): number {
  const whole = Math.floor(instant.getTime() / 1000) * 1000;
  return Math.round((wallAsUtcMs(wallTimeIn(new Date(whole), zone)) - whole) / MINUTE_MS);
}

/**
 * Every instant whose wall time in `zone` is `wall`: none in a spring-forward
 * gap, two in a fall-back overlap, else one. A transition changes the offset,
 * so the offsets a day either side of the naive reading cover every candidate.
 */
export function instantsForWallTime(wall: WallTime, zone: string): Date[] {
  const naive = wallAsUtcMs(wall);
  const offsets = new Set([-DAY_MS, 0, DAY_MS].map((shift) => offsetMinutes(new Date(naive + shift), zone)));
  const found = new Set<number>();
  for (const offset of offsets) {
    const candidate = naive - offset * MINUTE_MS;
    if (offsetMinutes(new Date(candidate), zone) === offset) found.add(candidate);
  }
  return [...found].toSorted((a, b) => a - b).map((ms) => new Date(ms));
}

/** The instant's wall time in `zone`, as the UTC instant with the same clock reading. */
export function wallClockAsUtc(instant: Date, zone: string): Date {
  return new Date(wallAsUtcMs(wallTimeIn(instant, zone)));
}

/**
 * The instant a clock in `zone` shows the reading `wall` holds in UTC. A reading
 * the clocks repeat gives the first; one they skip gives the reading moved
 * forward by the skipped hour, as a clock left running would show it.
 */
export function instantOfWallClock(wall: Date, zone: string): Date {
  const [first] = instantsForWallTime(wallTimeIn(wall, "UTC"), zone);
  if (first !== undefined) return first;
  const before = offsetMinutes(new Date(wall.getTime() - DAY_MS), zone);
  return new Date(wall.getTime() - before * MINUTE_MS);
}
