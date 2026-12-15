// A seeded particle emitter as a closed form of time: `emit(config, t)` gives
// the particles alive at `t`, each from its birth index alone, so a figure
// keeps no particles in its model and `draw` stays a function of `t`.
import { degrees, radians } from "../angles.js";
import { SketchUsageError } from "../errors.js";
import type { Vec2 } from "../paint.js";
import { hash } from "../random.js";

/** Plain settings for `emit`. Give exactly one of `rate` and `burst`. */
export interface Emitter {
  /** Picks every particle's random values; used as an integer. */
  readonly seed: number;
  /** Where each particle is born; a function of its birth time (seconds) for a moving source. */
  readonly from: Vec2 | ((born: number) => Vec2);
  /** Particles a second, born from `start` until `stop`. */
  readonly rate?: number;
  /** Or this many, all born at `start` (a whole number up to 10,000). */
  readonly burst?: number;
  /** Seconds; default 0. */
  readonly start?: number;
  /** Seconds, for a `rate`: none born at or after it; default never. */
  readonly stop?: number;
  /** How long each lives, seconds: a number, or `[min, max]` picked per particle. */
  readonly life: number | readonly [number, number];
  /** Pixels a second at birth: a number, or `[min, max]` picked per particle. */
  readonly speed: number | readonly [number, number];
  /** Direction, degrees (y points down); default -90, up. */
  readonly angle?: number;
  /** The full cone of directions around `angle`, degrees; default 360, every way. */
  readonly spread?: number;
  /** Pixels a second², added to every particle's velocity; default `[0, 0]`. */
  readonly gravity?: Vec2;
  /** Born anywhere in a disc this wide around `from`, pixels; default 0. */
  readonly radius?: number;
}

/** One particle alive at `t`. */
export interface Particle {
  /** The birth index: the same particle has the same `id` in every tick, for keys and names. */
  readonly id: number;
  readonly x: number;
  readonly y: number;
  /** Seconds since birth. */
  readonly age: number;
  /** `age / life`, 0..1: fade or shrink by it. */
  readonly u: number;
  /** The direction it is moving now, degrees. */
  readonly heading: number;
  /** A fixed random 0..1 for this particle: its size, its color pick. */
  readonly r: number;
}

/** The most candidates one call looks at, and the largest burst. */
const MAX = 10_000;

const fail = (detail: string): SketchUsageError => new SketchUsageError({ detail: `emit: ${detail}` });
const described = (v: unknown): string => (Array.isArray(v) ? `[${v.map(String).join(", ")}]` : String(v));

function checkRange(...[name, v, a]: [string, unknown, { positive: boolean }]): readonly [number, number] {
  const want = `${a.positive ? "> 0" : "≥ 0"}`;
  const ok = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x) && (a.positive ? x > 0 : x >= 0);
  if (ok(v)) return [v, v];
  if (Array.isArray(v) && v.length === 2 && ok(v[0]) && ok(v[1])) return [v[0], v[1]];
  throw fail(`${name} must be a finite number ${want} or [min, max] of them, got ${described(v)}`);
}

function checkNumber(...[name, v, min]: [string, unknown, number]): number {
  if (typeof v === "number" && Number.isFinite(v) && v >= min) return v;
  throw fail(`${name} must be a finite number${min === -Infinity ? "" : ` ≥ ${min}`}, got ${String(v)}`);
}

function checkPoint(name: string, p: unknown): Vec2 {
  if (Array.isArray(p) && p.length === 2 && typeof p[0] === "number" && typeof p[1] === "number" && Number.isFinite(p[0]) && Number.isFinite(p[1])) return [p[0], p[1]];
  throw fail(`${name} must be [x, y], two finite numbers, got ${described(p)}`);
}

interface Plan {
  readonly start: number;
  readonly life: readonly [number, number];
  readonly speed: readonly [number, number];
  readonly lo: number;
  readonly hi: number;
  readonly bornAt: (i: number) => number;
}

/** The checked config and the inclusive window of birth indices that can be alive at `t`. */
function planOf(c: Emitter, t: number): Plan {
  checkNumber("t", t, -Infinity);
  checkNumber("seed", c.seed, -Infinity);
  const start = checkNumber("start", c.start ?? 0, -Infinity);
  const life = checkRange("life", c.life, { positive: true });
  const speed = checkRange("speed", c.speed, { positive: false });
  if ((c.rate === undefined) === (c.burst === undefined)) throw fail("give exactly one of rate (particles a second) and burst (a count at start)");
  if (c.burst !== undefined) {
    if (!Number.isInteger(c.burst) || c.burst < 1 || c.burst > MAX) throw fail(`burst must be a whole number from 1 to ${MAX}, got ${String(c.burst)}`);
    if (c.stop !== undefined) throw fail("stop is for a rate; a burst is born all at once at start");
    return { start, life, speed, lo: 0, hi: t < start ? -1 : c.burst - 1, bornAt: () => start };
  }
  const rate = checkNumber("rate", c.rate, 0);
  if (rate === 0) throw fail("rate must be > 0");
  const most = Math.max(...life);
  const stop = c.stop === undefined ? undefined : checkNumber("stop", c.stop, start);
  // The live count when the emitter runs full (or all it ever births, with a stop): refused at once, not only once that many are alive.
  const full = Math.min(most, stop === undefined ? Infinity : stop - start) * rate;
  if (full > MAX) throw fail(`rate ${rate} with life up to ${most} s keeps about ${Math.ceil(full)} particles alive, over ${MAX}`);
  const lo = Math.max(0, Math.floor((t - most - start) * rate) - 1);
  let hi = Math.ceil((t - start) * rate) + 1;
  // One index past the last birth before stop, for rounding: the filter's born < stop decides.
  if (stop !== undefined) hi = Math.min(hi, Math.ceil((stop - start) * rate));
  if (!Number.isSafeInteger(lo) || !Number.isSafeInteger(hi)) throw fail(`t ${t} at rate ${rate} is past the birth indices a number holds exactly`);
  // The window is the live count plus a margin of a few indices at each end.
  if (hi - lo + 1 > MAX + 4) throw fail(`${hi - lo + 1} particles to look at, over ${MAX}`);
  return { start, life, speed, lo, hi, bornAt: (i) => start + i / rate };
}

const pick = (range: readonly [number, number], u: number): number => range[0] + (range[1] - range[0]) * u;

/**
 * The particles alive at `t` (seconds): particle `i` is born at `start + i / rate` (or at `start`, for a burst), at
 * `from` plus a random point in the `radius` disc, moving at its `speed` in a direction within `spread` of `angle`,
 * pulled by `gravity`, and lives its `life`. The same config and `t` always give the same list.
 */
export function emit(config: Emitter, t: number): Particle[] {
  const p = planOf(config, t);
  const seed = config.seed;
  const angle = radians(checkNumber("angle", config.angle ?? -90, -Infinity));
  const spread = radians(checkNumber("spread", config.spread ?? 360, 0));
  const [gx, gy] = checkPoint("gravity", config.gravity ?? [0, 0]);
  const radius = checkNumber("radius", config.radius ?? 0, 0);
  const stop = config.stop;
  const fixed = typeof config.from === "function" ? undefined : checkPoint("from", config.from);
  const out: Particle[] = [];
  for (let i = p.lo; i <= p.hi; i++) {
    const born = p.bornAt(i);
    if ((stop !== undefined && born >= stop) || born > t) continue;
    const age = t - born;
    const life = pick(p.life, hash(i, 1, seed));
    if (!(age < life)) continue;
    const speed = pick(p.speed, hash(i, 2, seed));
    const dir = angle + (hash(i, 3, seed) - 0.5) * spread;
    const d = radius * Math.sqrt(hash(i, 4, seed));
    const th = hash(i, 5, seed) * 2 * Math.PI;
    const [ox, oy] = typeof config.from === "function" ? checkPoint("from(born)", config.from(born)) : (fixed ?? [0, 0]);
    const [vx, vy] = [Math.cos(dir) * speed, Math.sin(dir) * speed];
    out.push({
      id: i,
      x: ox + Math.cos(th) * d + vx * age + 0.5 * gx * age * age,
      y: oy + Math.sin(th) * d + vy * age + 0.5 * gy * age * age,
      age,
      u: age / life,
      heading: degrees(Math.atan2(vy + gy * age, vx + gx * age)),
      r: hash(i, 6, seed),
    });
  }
  // The budget above is from rates and lives; a birth that rounding lets in at a stop is caught here.
  if (out.length > MAX) throw fail(`${out.length} particles alive at t ${t}, over ${MAX}`);
  return out;
}
