import type { AcceptsDecl } from "./tea.js";
import { todayProblem } from "./today.js";
import { SketchUsageError } from "./errors.js";

export type Grain = NonNullable<AcceptsDecl["clock"]>;
export type Reading = Readonly<{ date: string; hour?: number; minute?: number; second?: number }>;
export interface ClockSample { instant: string; reading: Reading }
export interface ClockStart extends ClockSample { zone: string }

function invalid(detail: string): never {
  throw new SketchUsageError({ detail: "clock: " + detail });
}

export function instantMs(value: unknown): number {
  if (typeof value !== "string" || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/u.test(value)
    || todayProblem(value.slice(0, 10)) || !Number.isFinite(Date.parse(value))) {
    invalid("expected an ISO instant with Z or a numeric offset, got " + JSON.stringify(value));
  }
  return Date.parse(value);
}

function formatter(zone: string): Intl.DateTimeFormat {
  if (typeof zone !== "string" || /^[+-]/u.test(zone)) invalid("expected an IANA time zone");
  try {
    return new Intl.DateTimeFormat("en-US", {
      timeZone: zone, calendar: "gregory", hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit",
    });
  } catch (error) {
    void error;
    return invalid("unknown IANA time zone " + JSON.stringify(zone));
  }
}

/** Rebuild the exact public fields. A recording may have used different zone rules. */
export function checkedReading(value: unknown, grain?: Grain): Reading {
  if (!value || typeof value !== "object" || !("date" in value) || typeof value.date !== "string" || todayProblem(value.date)) invalid("invalid reading date");
  const result: { date: string; hour?: number; minute?: number; second?: number } = { date: value.date };
  let last = "date";
  for (const field of ["hour", "minute", "second"] as const) {
    if (!Object.hasOwn(value, field)) break;
    const n: unknown = Reflect.get(value, field);
    if (typeof n !== "number" || !Number.isInteger(n) || n < 0 || n > (field === "hour" ? 23 : 59)) invalid("invalid " + field);
    result[field] = n;
    last = field;
  }
  if (Object.keys(result).length !== Object.keys(value).length || (grain && last !== grain)) invalid("reading must match the declared grain");
  return Object.freeze(result);
}

function same(a: Reading, b: Reading): boolean {
  return a.date === b.date && a.hour === b.hour && a.minute === b.minute && a.second === b.second;
}

/** One run, one zone. Only the frozen reading crosses into figure code. */
export class WallClock {
  readonly #format: Intl.DateTimeFormat;
  readonly #grain: Grain;
  readonly initial: ClockStart;
  #reading: Reading;

  constructor(grain: Grain, start: { instant: string; zone: string; reading?: Reading }) {
    this.#grain = grain;
    this.#format = formatter(start.zone);
    this.initial = { zone: start.zone, ...this.sample(start) };
    this.#reading = this.initial.reading;
  }

  get reading(): Reading { return this.#reading; }
  restart(): void { this.#reading = this.initial.reading; }

  #civil(ms: number) {
    const parts: Record<string, string> = {};
    for (const { type, value } of this.#format.formatToParts(ms)) parts[type] = value;
    const date = [parts["year"]?.padStart(4, "0"), parts["month"], parts["day"]].join("-");
    return { date, hour: Number(parts["hour"]), minute: Number(parts["minute"]), second: Number(parts["second"]) };
  }

  #at(ms: number): Reading {
    const { date, hour, minute, second } = this.#civil(ms);
    const grain = this.#grain;
    return Object.freeze({ date, ...(grain !== "date" && { hour }), ...((grain === "minute" || grain === "second") && { minute }), ...(grain === "second" && { second }) });
  }

  sample(input: { instant: string; reading?: Reading }): ClockSample {
    const ms = instantMs(input.instant);
    return { instant: input.instant, reading: input.reading === undefined ? this.#at(ms) : checkedReading(input.reading, this.#grain) };
  }

  change(input: { instant: string; reading?: Reading }): ClockSample | undefined {
    const sample = this.sample(input);
    if (same(this.#reading, sample.reading)) return undefined;
    this.#reading = sample.reading;
    return sample;
  }

  /** Bracket the first observable change in local time. A shorter day
   * crosses early, a longer day or repeated hour can require another probe. */
  next(now: number): number {
    const unit = { date: 86400, hour: 3600, minute: 60, second: 1 }[this.#grain];
    let lo = Math.floor(now / 1000);
    const reading = this.#at(now);
    for (;;) {
      const { hour, minute, second } = this.#civil(lo * 1000);
      let hi = lo + unit - ((hour * 3600 + minute * 60 + second) % unit);
      if (same(reading, this.#at(hi * 1000))) {
        lo = hi;
        continue;
      }
      while (hi - lo > 1) {
        const mid = Math.floor((lo + hi) / 2);
        if (same(reading, this.#at(mid * 1000))) lo = mid;
        else hi = mid;
      }
      return hi * 1000;
    }
  }
}

/** An ordered change, with the reading included only for replay. */
export function clockInput(raw: Record<string, unknown>): { instant: string; reading?: Reading } {
  const { instant, reading } = raw;
  if (typeof instant !== "string" || Object.keys(raw).some(k => !["type", "tick", "instant", "reading"].includes(k))) {
    invalid("expected an instant and optional recorded reading");
  }
  instantMs(instant);
  return { instant, ...(reading !== undefined && { reading: checkedReading(reading) }) };
}
