import { FrameClock, TICK_MS } from "./frame-clock.js";

/** One scheduling slot per mount. Intentional sleep uses real elapsed time.
 * Only successive animation frames use the display drift / long-gap filter. */
export class Playback {
  readonly #frame = new FrameClock();
  #raf: number | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;
  #running = false;
  #hidden = false;
  #paused = false;
  #last: number | undefined;
  #continuous = false;
  #acc = 0;
  readonly #run: (now: number) => void;
  readonly #work: () => { dirty: boolean; delay: number };

  constructor(run: (now: number) => void, work: () => { dirty: boolean; delay: number }) {
    this.#run = run;
    this.#work = work;
  }

  get running(): boolean { return this.#running; }
  get paused(): boolean { return this.#paused; }
  get suspended(): boolean { return this.#hidden || this.#paused; }

  start(): void {
    this.#running = true;
    this.schedule();
  }

  #cancel(): void {
    if (this.#raf !== undefined) cancelAnimationFrame(this.#raf);
    clearTimeout(this.#timer);
    this.#timer = this.#raf = undefined;
  }

  stop(): void {
    this.#running = false;
    this.#cancel();
  }

  reset(): void {
    this.#cancel();
    this.#frame.reset();
    this.#last = undefined;
    this.#acc = 0;
  }

  freeze(change: { hidden?: boolean; paused?: boolean }): void {
    const before = this.suspended;
    if (!before && (change.paused || change.hidden) && !this.#continuous && this.#running) {
      const now = performance.now();
      this.#sample(now);
      // Commit elapsed silence before a paused input can change the alarm.
      if (this.available) this.#run(now);
    }
    this.#hidden = change.hidden ?? this.#hidden;
    this.#paused = change.paused ?? this.#paused;
    const after = this.#hidden || this.#paused;
    if (after !== before) this.#last = undefined;
    this.#cancel();
    this.schedule();
  }

  #sample(now: number): void {
    const dt = Math.max(0, now - (this.#last ?? now));
    this.#last = now;
    this.#acc += this.#continuous ? this.#frame.advance(dt) : dt;
  }

  /** Account for real sleep before stamping an independent wall input.
   * Drain only elapsed positions, never advance to force a clock delivery. */
  settleSleep(): void {
    if (this.suspended || this.#continuous || !this.#running || this.#last === undefined) return;
    const now = performance.now();
    this.#sample(now);
    if (this.available) this.#run(now);
  }

  get available(): number {
    return Math.floor(this.#acc / TICK_MS + 1e-8);
  }

  /** An input arriving during sleep comes after elapsed silent positions,
   * even when the timer callback for an earlier alarm is late. */
  get elapsed(): number {
    if (this.#continuous || this.suspended || this.#last === undefined) return 0;
    return Math.floor((this.#acc + Math.max(0, performance.now() - this.#last)) / TICK_MS + 1e-8);
  }

  /** Advance through the earlier of the next input, alarm or audio onset.
   * Bound catch-up by actual deliveries, never by the length of a sleep. */
  drain<T>(o: {
    start: number; untimed: boolean; pending: { at: number; intent: T }[];
    next: () => number; dispatch: (tick: number, intents: T[]) => boolean;
  }): number {
    const { pending, start, dispatch } = o;
    if (o.untimed) {
      for (const e of pending.splice(0)) dispatch(start, [e.intent]);
      return start;
    }
    if (this.#paused) {
      if (pending.length > 0) dispatch(start, pending.splice(0).map(e => e.intent));
      return start;
    }
    const end = start + this.available;
    let cursor = start;
    let deliveries = 0;
    while (cursor < end && deliveries < 5) {
      const next = Math.max(cursor, Math.min(end, pending[0]?.at ?? Infinity, o.next()));
      cursor = next;
      if (next === end) break;
      const batch: T[] = [];
      while ((pending[0]?.at ?? Infinity) <= cursor) {
        const entry = pending.shift();
        if (entry) batch.push(entry.intent);
      }
      if (dispatch(cursor, batch)) deliveries++;
      cursor++;
    }
    this.#acc -= (cursor - start) * TICK_MS;
    return cursor;
  }

  readonly #fire = (now: number): void => {
    this.#timer = this.#raf = undefined;
    if (!this.suspended) this.#sample(now);
    this.#run(now);
    this.schedule();
  };

  schedule(): void {
    if (!this.#running || this.#hidden || this.#raf !== undefined) return;
    clearTimeout(this.#timer);
    this.#timer = undefined;
    const { dirty, delay } = this.#work();
    const next = this.#paused ? Infinity : delay;
    if (next !== 0 && !this.#paused) this.#last ??= performance.now();
    this.#continuous = next === 0;
    if (dirty || this.#continuous) this.#raf = requestAnimationFrame(this.#fire);
    else if (Number.isFinite(next)) {
      const ms = (next + 1) * TICK_MS - this.#acc - (performance.now() - (this.#last ?? 0));
      this.#timer = setTimeout(() => this.#fire(performance.now()), Math.min(2_147_483_647, Math.max(0, Math.ceil(ms))));
    }
  }
}
