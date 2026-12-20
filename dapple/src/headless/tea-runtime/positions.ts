import type { Schedule } from "../../core/wake.js";
import { CliError } from "../errors.js";
import { bucketTeaByTick, isTimeline, type ScriptEntry, type TeaScriptInput } from "../tea-inputs.js";

/** What a plan is made from; `from` continues a timeline at a later position (a browser seek), with the inputs from there on. */
export interface PositionOptions {
  readonly inputs: readonly ScriptEntry[];
  /** Exact simulated horizon. Omit for the mode's default. */
  readonly ticks?: number | undefined;
  /** Maximum deliveries per automatic or explicit wait for rest. */
  readonly restLimit?: number | undefined;
  readonly tickRate: number;
  readonly from?: number;
}

export interface Position {
  at: number;
  actions: TeaScriptInput[];
}

/** Resume after each fold, with the request for the next position. Observations
 * attach to the still-open position. The recorder closes it at the next yield. */
export function* positions(options: PositionOptions, { schedule, snapshot }: { schedule: Schedule; snapshot: (label?: string) => void }): Generator<Position> {
  const { inputs, ticks, restLimit = 36000 } = options;
  let cursor = options.from ?? 0;
  function* visit(at: number, actions?: TeaScriptInput[]): Generator<Position> {
    if (!Number.isSafeInteger(at + 1) || at >= (ticks ?? Infinity)) throw new CliError({ detail: `sequence needs tick ${at} outside the run. Extend --ticks or shorten the sequence.` });
    cursor = at + 1;
    yield { at, actions: actions ?? [] };
  }

  // Jump over silence. Leave the last position open even if its tick isn't due.
  function* until(end: number): Generator<Position> {
    while (cursor < end) yield* visit(cursor === 0 ? 0 : Math.min(end - 1, schedule.due(cursor)));
  }

  function* settle(): Generator<Position> {
    let delivered = 0;
    while (schedule.wake !== "never") {
      if (delivered >= restLimit || schedule.mode === "always" || cursor >= (ticks ?? Infinity)) {
        throw new CliError({ detail: `did not reach rest after ${delivered} deliveries at position ${cursor} (${cursor / options.tickRate} s), wake = ${JSON.stringify(schedule.wake)}. Use a timeline with --ticks for ongoing motion, advance for a partial transition, or increase --rest-limit (${restLimit}).` });
      }
      const due = schedule.due(cursor);
      if (cursor === 0 && due > 0) yield* visit(0);
      delivered++;
      yield* visit(due);
    }
  }

  const autoSettle = schedule.mode === "request" && ticks === undefined;
  function* sequence(): Generator<Position> {
    for (let i = 0; i < inputs.length; i++) {
      const e = inputs[i];
      if (!e) continue;
      switch (e.type) {
        case "snapshot":
          if (!cursor) yield* visit(0);
          snapshot(e.label);
          break;
        case "advance":
          yield* until(cursor + e.ticks);
          snapshot(e.label);
          break;
        case "rest":
          yield* settle();
          if (!cursor) yield* visit(0);
          snapshot(e.label);
          break;
        case "mousedown": case "mouseup": case "mousemove": case "mouseleave":
        case "wheel": case "pinch": case "keydown": case "keyup":
        case "clock": case "button": case "param": case "html": {
          const start = cursor;
          yield* visit(start, [{ ...e, tick: start }]);
          const next = inputs[i + 1];
          if (next?.type === "advance") {
            yield* until(start + next.ticks);
            snapshot(next.label);
            i++;
          } else if (autoSettle && next?.type !== "rest") yield* settle();
          break;
        }
      }
    }
  }

  if (schedule.mode === "none") {
    yield* visit(0);
    for (const e of inputs) {
      if (e.type === "snapshot" || e.type === "rest") snapshot(e.label);
      else if (e.type !== "advance") yield* visit(cursor, [{ ...e, tick: cursor }]);
    }
    return;
  }

  if (isTimeline(inputs)) {
    for (const [tick, actions] of [...bucketTeaByTick(inputs)].toSorted(([a], [b]) => a - b)) {
      if (cursor === 0 && tick > 0) yield* visit(0);
      while (schedule.due(cursor) < tick) yield* visit(schedule.due(cursor));
      yield* visit(tick, actions);
    }
  } else {
    yield* sequence();
  }
  if (ticks !== undefined) yield* until(ticks);
  else if (schedule.mode === "always") yield* until(120);
  else {
    yield* settle();
    if (!cursor) yield* visit(0);
  }
}
