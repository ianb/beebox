import { WallClock, type Grain, type ClockSample, type Reading } from "../../core/wall-clock.js";
import { SketchUsageError } from "../../core/errors.js";

export interface ClockOptions {
  /** Pin to UTC midnight. */
  today?: string | undefined;
  /** Pin to an ISO instant. Omit for live wall time. */
  clock?: string | undefined;
  /** IANA zone, fixed for the run. */
  zone?: string | undefined;
  /** With `clock`: the civil reading recorded for that instant (a replayed recording's), used as given. */
  reading?: Reading | undefined;
  /** Mount time before asynchronous device acquisition. */
  opened?: number;
}

export function clockSettings({ today, clock, zone, opened, reading }: ClockOptions): ClockOptions {
  return {
    ...(today !== undefined && { today }), ...(clock !== undefined && { clock }), ...(reading !== undefined && { reading }),
    ...(zone !== undefined && { zone }), ...(opened !== undefined && { opened }),
  };
}

/** This one-shot timer is independent of the animation and alarm scheduler. */
export class LiveClock extends WallClock {
  readonly #live: boolean;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #fire: (() => void) | undefined;
  #expires: number | undefined;
  #last = -Infinity;

  constructor(grain: Grain, options: ClockOptions) {
    const { today, clock, zone, opened, reading } = options;
    if (today !== undefined && (clock !== undefined || zone !== undefined)) throw new SketchUsageError({ detail: "today cannot be combined with clock or zone" });
    super(grain, {
      instant: today ? today + "T00:00:00Z" : clock ?? new Date(opened ?? Date.now()).toISOString(),
      zone: today ? "UTC" : zone ?? new Intl.DateTimeFormat().resolvedOptions().timeZone,
      ...(clock !== undefined && reading !== undefined && { reading }),
    });
    this.#live = today === undefined && clock === undefined;
    if (this.#live) this.#expires = this.next(Date.parse(this.initial.instant));
  }

  /** A suspended preview retains its deadline. Resume always samples again. */
  get expires(): number | undefined { return this.#expires; }

  stop(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    this.#fire = undefined;
  }

  sync(playback: { running: boolean; suspended: boolean }, fire: () => void): void {
    if (!this.#live || !playback.running) return;
    if (playback.suspended) return this.stop();
    this.#fire = fire;
    this.#last = Infinity;
    fire();
  }

  #arm(now: number): void {
    clearTimeout(this.#timer);
    if (this.#fire && this.#expires !== undefined) this.#timer = setTimeout(() => {
      this.#timer = undefined;
      this.#fire?.();
    }, Math.max(0, this.#expires - now));
  }

  poll(): ClockSample | undefined {
    if (!this.#fire) return undefined;
    const now = Date.now();
    // Pointer moves usually fall inside the last verified civil interval.
    if (now >= this.#last && this.#expires !== undefined && now < this.#expires) {
      this.#last = now;
      if (this.#timer === undefined) this.#arm(now);
      return undefined;
    }
    this.#last = now;
    const sample = this.change({ instant: new Date(now).toISOString() });
    this.#expires = this.next(now);
    this.#arm(now);
    return sample;
  }

  override restart(): void {
    super.restart();
    this.#last = Infinity;
    if (this.#live) this.#expires = this.next(Date.parse(this.initial.instant));
    this.#arm(Date.now());
  }
}
