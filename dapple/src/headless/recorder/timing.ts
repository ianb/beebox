// `run --timing`: how long each tick's draw (and, for TEA, the fold) takes,
// summarized into the transcript. Wall-clock, so the summary differs between
// runs; the images do not.

function ms(start: bigint): number {
  return Number(process.hrtime.bigint() - start) / 1e6;
}

/** `samples` are [tick, ms] pairs; the worst tick is named so a spike can be found. */
function summary(label: string, { samples, unit }: { samples: readonly (readonly [number, number])[]; unit: string }): string {
  if (samples.length === 0) return `${label}: no ${unit}s`;
  const sorted = samples.map((s) => s[1]).toSorted((a, b) => a - b);
  const avg = sorted.reduce((a, b) => a + b, 0) / sorted.length;
  const p95 = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] ?? 0;
  const worst = samples.reduce((w, s) => (s[1] > w[1] ? s : w));
  return `${label} avg ${avg.toFixed(2)} ms, p95 ${p95.toFixed(2)} ms, max ${worst[1].toFixed(2)} ms (${unit} ${worst[0]})`;
}

export class TickTimer {
  #draw: [number, number][] = [];
  #update: [number, number][] = [];
  #first: number | undefined;

  /** Time one tick's draw; tick 0 (which paints caches and sprites) is reported apart. */
  draw<T>(tick: number, body: () => T): T {
    const start = process.hrtime.bigint();
    const result = body();
    if (tick === 0) this.#first = ms(start);
    else this.#draw.push([tick, ms(start)]);
    return result;
  }

  /** Time one tick's update fold (TEA). */
  update(tick: number, body: () => void): void {
    const start = process.hrtime.bigint();
    body();
    this.#update.push([tick, ms(start)]);
  }

  report(untimed?: boolean): string {
    const unit = untimed ? "input" : "tick";
    const parts = [summary("draw", { samples: this.#draw, unit })];
    if (this.#update.length > 0) parts.push(summary("update", { samples: this.#update, unit }));
    if (this.#first !== undefined) parts.push(`${unit} 0 draw ${this.#first.toFixed(1)} ms (records symbols)`);
    return `timing: ${parts.join("; ")}`;
  }
}
