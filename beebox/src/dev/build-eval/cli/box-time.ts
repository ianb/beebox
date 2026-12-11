/**
 * A step's box time: an ISO time, or an offset from the start of the
 * scheduler phase. Offsets keep a scenario working on any date, and keep
 * every tick after the box copy was made, which a new watch needs (it
 * starts from the time its schedule card was created).
 */

const OFFSET = /^\+(\d+)([dhm])$/;
const UNIT_MS = { m: 60_000, h: 3_600_000, d: 86_400_000 } as const;

class BadStepTimeError extends Error {
  readonly time: string;
  constructor(time: string) {
    super(`step time "${time}" is neither an ISO time nor an offset such as +35m, +2h or +30d`);
    this.name = "BadStepTimeError";
    this.time = time;
  }
}

function isUnit(unit: string): unit is keyof typeof UNIT_MS {
  return unit in UNIT_MS;
}

/** The ISO box time for a step, or undefined for real time. */
export function resolveBoxTime(time: string | undefined, phaseStart: Date): string | undefined {
  if (time === undefined) return undefined;
  const offset = OFFSET.exec(time);
  if (offset !== null) {
    const [, amount, unit] = offset;
    if (amount === undefined || unit === undefined || !isUnit(unit)) throw new BadStepTimeError(time);
    return new Date(phaseStart.getTime() + Number(amount) * UNIT_MS[unit]).toISOString();
  }
  const parsed = new Date(time);
  if (Number.isNaN(parsed.getTime())) throw new BadStepTimeError(time);
  return parsed.toISOString();
}
