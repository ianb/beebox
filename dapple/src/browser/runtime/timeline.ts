// The browser runtime's recording as a timeline: every input of the run in
// order, how much of it the state now has folded, and checkpoints to return
// to. A start script (a moment) and a seek fold positions without drawing,
// in the order the headless runner visits them (`positions`), so the state
// they reach is the one a straight run reaches. A seek keeps the whole
// recording; a new input at an earlier tick drops what came after it.
import type { Vec2 } from "../../core/paint.js";
import { TICKS_PER_SECOND } from "../../core/motion/clock.js";
import type { ClickMsg, Msg } from "../../core/tea.js";
import type { Schedule } from "../../core/wake.js";
import type { WallClock } from "../../core/wall-clock.js";
import type { ScriptEntry, TeaScriptInput } from "../../headless/tea-inputs.js";
import { aimAt } from "../../headless/tea-runtime/aim.js";
import { positions, type Position } from "../../headless/tea-runtime/positions.js";
import type { Checkpoint, EmittedEvent, FigureRecording, ParamOverrides } from "./engine-types.js";
import type { HitScenes } from "./hit-scene.js";
import type { Intent, LiveInputs } from "./live-inputs.js";

/** Ticks between checkpoints, at first; doubled each time there are `MAX_CHECKPOINTS`. */
const CHECKPOINT_TICKS = 120;
const MAX_CHECKPOINTS = 128;
const NO_SNAPSHOT = (): void => {};

/** What the timeline folds through: the runtime's state and steps. */
export interface TimelineHost {
  readonly schedule: Schedule;
  readonly actions: LiveInputs;
  readonly hits: HitScenes;
  readonly clock: WallClock | undefined;
  /** False for a figure with a clock or sound: their state is not all in the model, so a seek back replays from the start. */
  readonly checkpoints: boolean;
  fold(msg: Msg | ClickMsg): boolean;
  refresh(): void;
  commit(): void;
  collectSound(): void;
  /** The run's first state again. */
  reset(): void;
  /** Run a seek: a figure error stops the runtime and is reported once. */
  guard(run: () => void): void;
  /** The inputs still waiting for a frame, taken: one batch, or one each for a figure without time (each is its own position). */
  takePending(): Intent[][];
  /** After a seek: stop sound, forget frame pacing, report the tick and draw once. */
  show(): void;
  /** A start script has run: the host's count of completed ticks begins where it ended. */
  started(): void;
  emit(event: EmittedEvent): void;
  /** The run's settings, for a recording: its seed, starting params, and the inputs file's first lines (clock or date, motion). */
  run(): { seed: number; params: ParamOverrides | undefined; header: readonly unknown[] };
  /** Completed ticks. */
  tick(): number;
  /** A seek or a start script is at position `tick`: nothing of it folded yet. */
  moveTo(tick: number): void;
  /** Position `tick - 1` is folded: the count moves on, and what follows (sound, logs) still belongs to that position. */
  completed(tick: number): void;
  /** Play reached recorded inputs at `tick`: their folds belong to it, and the figure draws again. */
  replaying(tick: number): void;
  state(): Pick<Checkpoint, "model" | "params" | "random">;
  restore(state: Pick<Checkpoint, "model" | "params" | "random">): void;
}

/** What a host may do with a runtime's timeline; the rest is the runtime's own. */
export interface TimelineView {
  /** The furthest tick the recording reaches. */
  readonly furthest: number;
  seek(tick: number): void;
  recording(): FigureRecording;
  targetsAt(point: Vec2): readonly string[];
}

/** The most ticks one seek plays forward past the furthest tick: an hour, so a wrong number cannot hang the page. */
const SEEK_AHEAD = 60 * 60 * TICKS_PER_SECOND;

export class Timeline implements TimelineView {
  readonly #host: TimelineHost;
  #log: TeaScriptInput[] = [];
  /** How many of the log's entries the state now has folded. */
  #applied = 0;
  #furthest = 0;
  #checkpoints: Checkpoint[] = [];
  #every = CHECKPOINT_TICKS;
  /** Where the scripted pointer last was: a script's mouse line without a point is there. */
  #scripted = { x: 0, y: 0 };
  #folding = false;
  /** A host callback is running: a seek or restart it asks for waits until the fold in progress is done. */
  #emitting = false;

  constructor(host: TimelineHost) {
    this.#host = host;
  }

  get #untimed(): boolean { return this.#host.schedule.mode === "none"; }

  /** The furthest tick the recording reaches. */
  get furthest(): number { return this.#furthest; }

  /** Folding without showing (a start script, a seek): no sound plays. */
  get folding(): boolean { return this.#folding; }

  /** The inputs file of the state now: after a seek back, the inputs up to here. */
  lines(): unknown[] {
    const folded = this.#log.slice(0, this.#applied);
    // Copies: what a host does to a recording it was given never reaches the log a seek replays.
    return [...this.#host.run().header, ...folded.map(({ tick, ...input }) => (this.#untimed ? input : { tick, ...input }))];
  }

  /**
   * What replays to the state now, as a manifest moment holds it: `{ seed, at, params }` beside
   * `inputs` saved as its inputs file. `at` is the tick before this one; when inputs were made at this
   * tick while the figure waited (or nothing has run yet), it is this tick, and the moment is one tick
   * later than the state now (`exact` false). For a figure without time, `at` counts the inputs.
   */
  recording(): FigureRecording {
    const tick = this.#host.tick();
    const { seed, params } = this.#host.run();
    const held = this.#applied > 0 && this.#log[this.#applied - 1]?.tick === tick;
    const exact = this.#untimed || (!held && tick > 0);
    return { seed, tick, at: this.#untimed ? this.#applied : exact ? tick - 1 : tick, exact, params: { ...params }, inputs: this.lines() };
  }

  /** The named drawings at `point` (canvas pixels) in the image on screen, innermost first. Nothing is recorded. */
  targetsAt(point: Vec2): readonly string[] { return this.#host.hits.shownAt(point).targets; }

  /** How many inputs the recording holds, folded or ahead. */
  get length(): number { return this.#log.length; }

  /** The tick of the next input recorded ahead (the figure was sought back); Infinity without one, and without time. */
  get next(): number { return this.#untimed ? Infinity : this.#log[this.#applied]?.tick ?? Infinity; }

  /** A new run: nothing recorded. */
  clear(): void {
    this.#log = [];
    this.#furthest = 0;
    this.#checkpoints = [];
    this.#every = CHECKPOINT_TICKS;
    this.rewound();
  }

  /** The state is the run's first again; the recording stays. */
  rewound(): void {
    this.#applied = 0;
    this.#scripted = { x: 0, y: 0 };
  }

  /** Time reached `tick` by playing. */
  reached(tick: number): void {
    this.#furthest = Math.max(this.#furthest, tick);
  }

  /** A new input, made now: it joins the recording, and anything recorded after this point is gone. */
  record(entry: TeaScriptInput): void {
    const tick = this.#host.tick();
    this.#log.length = this.#applied;
    this.#log.push(entry);
    this.#applied++;
    if (this.#furthest <= tick) return;
    this.#furthest = tick;
    this.#checkpoints = this.#checkpoints.filter((c) => c.tick <= tick);
  }

  /**
   * Go to `tick` (completed ticks) and draw it once. Back: the recording is replayed from a checkpoint (or
   * the start) without drawing, so the state is the one a straight run reached. Forward past the recording:
   * the ticks between are folded with no inputs. Inputs stamped with `tick` itself are part of its state.
   * Inputs recorded later are kept, and play again as time reaches them, until a new input at an earlier
   * tick drops them. No sound plays on the way. A figure without time counts inputs instead: `seek(n)` is
   * the state after its first n.
   */
  seek(tick: number): void {
    if (!Number.isFinite(tick) || this.deferred(() => this.seek(tick))) return;
    const host = this.#host;
    host.guard(() => {
      this.#fold(() => {
        // Inputs made and not yet folded belong to the position the figure is at: they come first.
        for (const batch of host.takePending()) {
          this.live(batch);
          if (this.#untimed) host.commit();
        }
        const target = Math.max(0, Math.min(Math.floor(tick), this.#untimed ? this.#log.length : Math.max(this.#furthest, host.tick()) + SEEK_AHEAD));
        if (this.#untimed) this.#seekInput(target);
        else this.#seekTick(target);
        // Voices whose tick has passed are not played late, and the host hears the wake the figure is left with.
        host.collectSound();
        host.refresh();
      });
      host.show();
    });
  }

  /** Give the host an event; a seek or restart it asks for in answer waits until the fold in progress is done. */
  emit(event: EmittedEvent): void {
    const was = this.#emitting;
    this.#emitting = true;
    try {
      this.#host.emit(event);
    } finally {
      this.#emitting = was;
    }
  }

  /** While a host callback runs inside a fold: `run` is put off until the fold is done. Whether it was. */
  deferred(run: () => void): boolean {
    if (this.#emitting) queueMicrotask(run);
    return this.#emitting;
  }

  #fold(run: () => void): void {
    this.#folding = true;
    try {
      run();
    } finally {
      this.#folding = false;
    }
  }

  /** New inputs made now, in order: each the figure accepts joins the recording and is folded. Whether any was. */
  live(intents: readonly Intent[]): boolean {
    const host = this.#host;
    let any = false;
    for (const intent of intents) {
      const entry: TeaScriptInput = { tick: host.tick(), ...intent };
      if (!host.actions.gate.accepts(entry)) {
        if (entry.type === "button") console.warn(`dapple: ignoring undeclared button "${entry.name}"`);
        continue;
      }
      any = true;
      this.record(entry);
      const emitted = host.actions.dispatch(entry, intent);
      host.refresh();
      // After the fold, so a `param` entry's value is already applied: a watcher reading the params sees it.
      this.emit(emitted === entry ? { ...entry } : emitted);
    }
    return any;
  }

  #seekInput(count: number): void {
    if (count < this.#applied) this.#host.reset();
    for (let entry = this.#log[this.#applied]; entry !== undefined && this.#applied < count; entry = this.#log[this.#applied]) {
      this.#apply(entry, {});
      this.#host.collectSound();
      this.#host.commit();
    }
  }

  #seekTick(target: number): void {
    const host = this.#host;
    if (target < host.tick()) {
      const from = this.#checkpoints.findLast((c) => c.tick <= target);
      if (from === undefined) host.reset();
      else this.#restore(from);
    }
    const from = host.tick();
    if (target > from) {
      // The position the figure waits at is finished first, with the inputs it already has: a straight run
      // visits it (it has inputs, or nothing changes), and its state becomes the scene later pointers hit.
      this.#run([{ at: from, actions: this.#log.slice(this.#applied).filter((e) => e.tick === from) }], false);
      const inputs = this.#log.slice(this.#applied).filter((e) => e.tick < target);
      if (target > from + 1) this.#run(positions({ inputs, ticks: target, tickRate: TICKS_PER_SECOND, from: from + 1 }, { schedule: host.schedule, snapshot: NO_SNAPSHOT }), false);
    }
    host.moveTo(target);
    // Inputs stamped with this tick were made while the figure waited at it: they are part of its state.
    const before = this.#applied;
    for (let entry = this.#log[this.#applied]; entry?.tick === target; entry = this.#log[this.#applied]) this.#apply(entry, {});
    // As a paused figure takes them: no tick delivered.
    if (this.#applied > before) host.schedule.delivered(target, false);
    this.reached(target);
  }

  /** A moment's script, from the first state: each line is recorded as the browser would have recorded it. */
  script(script: { inputs: readonly ScriptEntry[]; ticks?: number }): void {
    this.#fold(() => this.#run(positions({ ...script, tickRate: TICKS_PER_SECOND }, { schedule: this.#host.schedule, snapshot: NO_SNAPSHOT }), true));
    this.reached(this.#host.tick());
    this.#host.started();
  }

  /** Fold each position without drawing, as headless does: its inputs, then its tick message when due. */
  #run(plan: Iterable<Position>, record: boolean): void {
    const host = this.#host;
    const untimed = this.#untimed;
    for (const { at, actions } of plan) {
      if (!untimed) host.moveTo(at);
      for (const action of actions) this.#apply(record ? this.#located({ ...action, tick: host.tick() }) : action, { record });
      if (!untimed) {
        const due = host.schedule.due(at) === at;
        host.schedule.delivered(at, due);
        if (due) host.fold({ type: "tick", tick: at, t: at / TICKS_PER_SECOND });
        host.completed(at + 1);
        host.refresh();
        // Sound is collected at this position, when headless and live play collect it.
        if (due || actions.length > 0) host.collectSound();
      } else if (actions.length > 0) host.collectSound();
      host.commit();
      this.checkpoint();
    }
  }

  /** A script's line as a recording holds it: its point found (a `target`'s center, or where the pointer last was), no `target`, no `quiet`. */
  #located(entry: TeaScriptInput): TeaScriptInput {
    if (entry.type !== "mousedown" && entry.type !== "mouseup" && entry.type !== "mousemove" && entry.type !== "wheel" && entry.type !== "pinch") return entry;
    const { target, ...rest } = entry;
    const pointer = entry.type !== "wheel" && entry.type !== "pinch";
    const last = pointer ? this.#scripted : { x: 0, y: 0 };
    let at = { x: entry.x ?? last.x, y: entry.y ?? last.y };
    if (target !== undefined) {
      const [x, y] = aimAt(this.#host.hits.scene(), { untimed: this.#untimed, tick: entry.tick, type: entry.type, target }).point;
      at = { x, y };
    }
    if (pointer) this.#scripted = at;
    const located = { ...rest, ...at };
    if ("quiet" in located) delete located.quiet;
    return located;
  }

  /** Fold one recorded line: from a script (`record`: it joins the recording), a seek, or play reaching it (`emit`: the host hears it). */
  #apply(entry: TeaScriptInput, a: { record?: boolean; emit?: boolean }): void {
    const host = this.#host;
    if (entry.type === "snapshot") return;
    const accepted = entry.type === "clock" || host.actions.gate.accepts(entry);
    if (a.record === true && accepted) this.#log.push(entry);
    if (a.record !== true || accepted) this.#applied++;
    if (!accepted) return;
    if (entry.type === "clock") {
      if (host.clock?.change(entry) === undefined) return;
      host.fold({ type: "clock" });
      host.refresh();
      if (a.emit === true) this.emit({ ...entry, replayed: true });
      return;
    }
    const { tick: _tick, ...intent } = entry;
    const emitted = host.actions.dispatch(entry, intent);
    host.refresh();
    if (a.emit === true) this.emit({ ...emitted, replayed: true });
  }

  /** Play has reached inputs recorded at `tick` (the figure was sought back): fold them again. Whether any was. */
  replayDue(tick: number): boolean {
    let any = false;
    if (this.#untimed) return any;
    for (let entry = this.#log[this.#applied]; entry !== undefined && entry.tick <= tick; entry = this.#log[this.#applied]) {
      if (!any) this.#host.replaying(tick);
      this.#apply(entry, { emit: true });
      any = true;
    }
    return any;
  }

  /** Keep the state at the end of a tick, every so often, for a seek to start from. */
  checkpoint(): void {
    const host = this.#host;
    const tick = host.tick();
    if (!host.checkpoints || this.#untimed || tick < (this.#checkpoints.at(-1)?.tick ?? 0) + this.#every) return;
    this.#checkpoints.push({ tick, applied: this.#applied, ...host.state(), schedule: host.schedule.snapshot(), gate: host.actions.gate.snapshot() });
    if (this.#checkpoints.length < MAX_CHECKPOINTS) return;
    this.#checkpoints = this.#checkpoints.filter((_c, i) => i % 2 === 1);
    this.#every *= 2;
  }

  #restore(c: Checkpoint): void {
    const host = this.#host;
    this.#applied = c.applied;
    host.moveTo(c.tick);
    host.restore(c);
    host.schedule.restore(c.schedule);
    host.actions.gate.restore(c.gate);
    host.hits.restart();
    host.commit();
  }
}
