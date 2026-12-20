// The browser TEA runner — the interactive twin of headless/tea-runtime/. It folds
// the same figure contract (init/update/draw) over a figure's surface. Each
// animation frame can run several ticks. Queued inputs arrive before the
// next tick and carry its number in the recording for replay through the CLI.
// The model is deep-frozen between messages as in the headless runner.
import { recordedDetails, type PointerDetails } from "../../core/clicks.js";
import { SeededRandom } from "../../core/prng.js";
import { LiveClock } from "./live-clock.js";
import { hostToday } from "../../core/today.js";
import { UnhandledMsgError } from "../../headless/errors.js";
import { runtimeModule } from "../../headless/tea-load.js";
import { restrictTools } from "../../headless/input-gate.js";
import type { ClickMsg, ControlBox, HtmlMsg, Msg, ParamsDecl, ParamValues } from "../../core/tea.js";
import { SessionVoices } from "./voices.js";
import { SoundPlayer } from "./sound-player.js";
import { Timeline, type TimelineView } from "./timeline.js";
import { BrowserUtil, onceLog } from "./browser-util.js";
import type { TextMeasure } from "../../core/text/measure.js";
import { SummaryReporter, streamWithSummary } from "../../core/activity.js";
import { initialParams, sanitizeParamChange } from "../param-validate.js";
import type { PlaygroundModule } from "../sketch-types.js";
import type { DrawSurface, EmittedEvent, LogAt, ParamOverrides, RuntimeDeps, RuntimeLog } from "./engine-types.js";
import { HitScenes } from "./hit-scene.js";
import { Playback } from "./playback.js";
import { Schedule } from "../../core/wake.js";
import { TICKS_PER_SECOND } from "../../core/motion/clock.js";
import { frozen } from "./freeze.js";
import { LiveInputs, type Intent } from "./live-inputs.js";
import { gestureIntent } from "./gesture-input.js";
import { looped, probe, timed } from "../perf-probe.js";

export type { DrawSurface, Drawn, EmittedEvent, FigureRecording, LogAt, ParamOverrides, RuntimeDeps, RuntimeLog, StartScript, SurfaceLog } from "./engine-types.js";


export class Runtime {
  #module: PlaygroundModule & Required<Pick<PlaygroundModule, "init" | "update" | "params">>;
  readonly #actions: LiveInputs;
  readonly #reducedMotion: boolean;
  #surface: DrawSurface;
  #util: BrowserUtil<ParamsDecl>;
  #seed: number;
  readonly #clock: LiveClock | undefined;
  #params: ParamValues<ParamsDecl>;
  #model: unknown = undefined;
  #pending: { at: number; intent: Intent }[] = [];
  /** The recording as a timeline: `seek` through it, `recording()` of the state now, `furthest`. */
  readonly timeline: TimelineView;
  readonly #timeline: Timeline;
  #random = new SeededRandom(0);
  #completedTicks = 0;
  // Inputs and update use the next number. A draw after a batch still belongs
  // to its last tick, even though the completed count has advanced.
  #currentTick = 0;
  #schedule: Schedule;
  #dirty = true;
  readonly #playback = new Playback((now) => this.#guard(() => looped(now, () => this.#advance())), () => ({
    dirty: this.#dirty || this.#pending.length > 0, delay: this.#next() - this.#completedTicks,
  }));
  #onCompletedTicks: (completedTicks: number) => void;
  // Plays the figure's voices, when it has a `sound` export.
  #player: SoundPlayer | undefined;
  #voices: SessionVoices;
  #onLog: (entry: RuntimeLog) => void;
  #onEvent: ((entry: EmittedEvent) => void) | undefined;
  #onError: ((error: unknown) => void) | undefined;
  #onPlace: ((placements: ReadonlyMap<string, ControlBox>) => void) | undefined;
  #errored = false;
  #overrides: ParamOverrides | undefined;
  // Per-event engagement accumulator (mirrors the headless runners); reset
  // before each interaction fold, read after. BrowserUtil.handled pushes here.
  readonly #handledNames: string[] = [];
  // What pointer messages are hit-tested against (hit-scene.ts).
  #hits = new HitScenes((s) => this.#surface.recordScene(s.model, s.params));

  constructor(deps: RuntimeDeps) {
    const module = runtimeModule(deps.module);
    this.#module = module;
    this.#actions = new LiveInputs(module, {
      hits: this.#hits, handled: this.#handledNames, fold: msg => this.#fold(msg),
      setParam: ({ name, value }) => { this.#params = Object.freeze({ ...this.#params, [name]: value }); },
    });
    this.#reducedMotion = module.accepts.motion === true && (deps.reducedMotion ?? (typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches));
    this.#seed = deps.seed;
    // A bad `today` option is refused even for a figure with no clock.
    hostToday(deps.today);
    this.#clock = module.accepts.clock ? new LiveClock(module.accepts.clock, deps) : undefined;
    this.#overrides = deps.initialParams;
    this.#params = initialParams(this.#module.params, this.#overrides);
    this.#onCompletedTicks = deps.onCompletedTicks;
    this.#player = deps.module.sound === undefined ? undefined : new SoundPlayer((message) => console.info(message));
    this.#onLog = onceLog(deps.onLog);
    this.#onEvent = streamWithSummary({ onEvent: deps.onEvent, reporter: new SummaryReporter(deps.module.summary, (m) => console.warn(m)), model: () => this.#model });
    this.#onError = deps.onError;
    this.#onPlace = deps.onPlace;
    this.#voices = new SessionVoices({
      play: deps.onVoice ?? ((voice) => this.#player?.play(voice)),
      // A development page warns of the session's first dropped voice.
      warn: deps.costWarnings === true ? (message) => this.#recordLog([message], { level: "warn" }) : undefined,
    });
    this.#util = this.#makeUtil();
    this.#surface = deps.surface((...[args, at]) => this.#recordLog(args, at), () => this.#currentTick);
    this.#model = frozen(this.#module.init(this.#util));
    this.#schedule = new Schedule(this.#module.accepts, this.#module.wake);
    this.#schedule.onChange = deps.onWakeChange;
    this.timeline = this.#timeline = new Timeline({
      schedule: this.#schedule, actions: this.#actions, hits: this.#hits, clock: this.#clock, checkpoints: this.#clock === undefined && this.#module.sound === undefined,
      fold: (msg) => this.#fold(msg), refresh: () => this.#refresh(), commit: () => this.#commit(), collectSound: () => this.#collectSound(), reset: () => this.#reset(),
      guard: (run) => this.#guard(run), show: () => this.#show(), started: () => this.#onCompletedTicks(this.#completedTicks), emit: (event) => this.#onEvent?.(event), tick: () => this.#completedTicks,
      takePending: () => { const intents = this.#pending.splice(0).map((e) => e.intent); return this.#schedule.mode === "none" ? intents.map((i) => [i]) : intents.length > 0 ? [intents] : []; },
      // Only a seek or a start script moves the tick: sound from before goes.
      moveTo: (tick) => { this.#player?.stopAll(); this.#completedTicks = this.#currentTick = tick; }, completed: (tick) => { this.#completedTicks = tick; }, replaying: (tick) => { this.#currentTick = tick; this.#dirty = true; },
      state: () => ({ model: this.#model, params: this.#params, random: this.#random.state }), restore: (state) => { this.#model = state.model; this.#params = state.params; this.#random.state = state.random; },
      run: () => ({ seed: this.#seed, params: this.#overrides, header: [...(this.#clock ? [{ type: "clock-start", ...this.#clock.initial }] : []), ...(this.#module.accepts?.motion ? [{ type: "motion", reduced: this.#reducedMotion }] : [])] }),
    });
    this.#initialized();
    // A start script (a moment) is folded before anything is shown: the first frame is its last state.
    if (deps.script !== undefined) this.#timeline.script(deps.script);
    this.#draw();
  }

  // ── lifecycle ────────────────────────────────────────────────────
  get accepts(): PlaygroundModule["accepts"] { return this.#module.accepts; }
  get nextWake(): Schedule["wake"] { return this.#schedule.wake; }
  get atRest(): boolean { return this.#pending.length === 0 && this.nextWake === "never" && this.#timeline.next === Infinity; }
  get suspended(): boolean { return this.#playback.suspended; }
  get asleepUntil(): number | undefined { return typeof this.nextWake === "object" ? this.nextWake.at : undefined; }

  get clockExpiresAt(): number | undefined { return this.#clock?.expires; }

  start(): void { this.#playback.start(); this.#syncClock(); }

  get soundtrack() { return this.#playback.soundtrack; }
  bindSoundtrack(audio: HTMLAudioElement): void { this.#playback.bind(audio, { tick: this.tick, pause: () => this.setPaused(true) }); }

  stop(): void { this.#clock?.stop(); this.#playback.stop(); this.#player?.close(); }

  suspend(): void { this.#playback.freeze({ hidden: true }); this.#syncClock(); this.#player?.stopAll(); }

  resume(): void { this.#playback.freeze({ hidden: false }); this.#syncClock(); }

  #initialized(): void {
    this.#refresh();
    this.#commit();
    this.#collectSound();
  }

  #makeUtil(): BrowserUtil<ParamsDecl> {
    const text = (): TextMeasure => this.#surface.textMeasure;
    this.#random = new SeededRandom(this.#seed);
    const util = new BrowserUtil({ random: this.#random, getParams: () => this.#params, log: (args) => this.#recordLog(args), warn: (...[key, message]) => this.#recordLog([`warning: ${key}: ${message} (docs/draw-basics.md#other-drawtools-members)`], { level: "warn", once: key }), onHandled: (name) => this.#handledNames.push(name), text });
    restrictTools(util, { clock: this.#clock, accepts: this.#module.accepts, reducedMotion: this.#reducedMotion });
    return util;
  }

  /** A web font finished loading: forget measured text widths, then redraw. */
  fontsLoaded(): void { this.#surface.forgetTextWidths(); this.invalidate(); }

  /** Draw again on the next frame though the model is unchanged (e.g. a web font finished loading). */
  invalidate(): void {
    this.#dirty = true;
    this.#playback.schedule();
  }

  /** Allow sound; call from a user gesture's handler (browsers start audio only then). */
  enableSound(): void { this.#player?.enable(); }

  setPaused(paused: boolean): void {
    if (paused === this.paused) return;
    this.#playback.freeze({ paused });
    this.#syncClock();
  }

  #syncClock(): void { this.#clock?.sync(this.#playback, this.#wallBoundary); }

  readonly #wallBoundary = (): void => {
    if (this.suspended || !this.#playback.running) return;
    this.#guard(() => {
      if (this.#schedule.mode === "request") this.#playback.settleSleep();
      if (this.#readClock()) this.#playback.schedule();
    });
  };

  #readClock(): boolean {
    const sample = this.#clock?.poll();
    if (!sample) return false;
    this.#currentTick = this.#completedTicks;
    const entry = { type: "clock", tick: this.#currentTick, ...sample } as const;
    this.#timeline.record(entry);
    this.#fold({ type: "clock" });
    this.#refresh();
    this.#timeline.emit({ ...entry });
    this.#collectSound();
    if (this.#schedule.mode === "none") this.#commit();
    this.#draw();
    return true;
  }

  get paused(): boolean { return this.#playback.paused; }

  /** Reseed (default: the same seed) and re-run from the starting image, clearing the recording. A figure started at a moment returns to that run's first tick, with its starting params. */
  restart(seed?: number): void {
    if (this.#timeline.deferred(() => this.restart(seed))) return;
    // What `d.noise` draws follows the run's seed, as a fresh mount's does.
    if (seed !== undefined && seed !== this.#seed) { this.#seed = seed; this.#surface.reseed?.(seed); }
    this.#timeline.clear(); this.#reset(); this.#show();
  }

  /** After a restart or a seek: frame pacing afresh, the tick reported, one draw. */
  #show(): void {
    this.#playback.reset(this.tick);
    if (this.#schedule.mode !== "none") this.#onCompletedTicks(this.#completedTicks);
    this.#draw();
    this.#playback.schedule();
  }

  /** The run's first state again; the recording stays. */
  #reset(): void {
    this.#clock?.restart();
    this.#util = this.#makeUtil();
    this.#params = initialParams(this.#module.params, this.#overrides);
    this.#pending = [];
    this.#completedTicks = this.#currentTick = 0;
    this.#timeline.rewound();
    this.#hits.restart();
    this.#actions.restart();
    this.#voices.clear();
    this.#player?.stopAll();
    this.#model = frozen(this.#module.init(this.#util));
    this.#schedule.restart();
    this.#initialized();
  }

  /** Completed ticks: the tick the next `tick` message carries. 0 for a figure without time. */
  get tick(): number { return this.#completedTicks; }

  get seed(): number { return this.#seed; }

  // ── input (the one path controls and pointer/key listeners share) ─
  #queue(...intents: Intent[]): void {
    const at = this.#completedTicks + (this.#schedule.mode === "request" ? this.#playback.elapsed : 0);
    for (const intent of intents) this.#pending.push({ at, intent });
    this.#playback.schedule();
  }

  setParam(name: string, value: number | boolean | string): void {
    // The single choke point for every live param mutation (widget edits,
    // controlled host dispatch, scripted inputs all land here): validate +
    // coerce against the declaration, dropping an unknown/mismatched value and
    // clamping an out-of-range number — the same `checkParam` initial overrides use.
    const coerced = sanitizeParamChange({ decl: this.#module.params, name, value });
    if (coerced === undefined) return;
    this.#queue({ type: "param", name, value: coerced });
  }

  readonly press = (name: string): void => void this.#queue({ type: "button", name });

  /** Pointer input; the log keeps only details that differ from the defaults (no modifier, a mouse, the left button), so a plain recording reads as before. */
  pointer(ev: ({ type: "mousedown" | "mouseup" | "mousemove"; x: number; y: number; cancelled?: true } & PointerDetails) | { type: "mouseleave" }): void {
    if (ev.type === "mouseleave") return void this.#queue({ type: "mouseleave" });
    this.#queue({ type: ev.type, x: ev.x, y: ev.y, ...recordedDetails(ev), ...(ev.type === "mouseup" && ev.cancelled === true ? { cancelled: true } : {}) });
  }

  /** A scroll at (x, y) by (dx, dy) canvas pixels, one per DOM wheel event, unrounded (gesture-input.ts: what throws, what drops). */
  wheel(ev: { x: number; y: number; dx: number; dy: number }): void { this.#queue(...gestureIntent(this.#module.gestures, { type: "wheel", x: ev.x, y: ev.y, dx: ev.dx, dy: ev.dy })); }

  /** A zoom by `scale` about (x, y), one per pinch step, unrounded (gesture-input.ts). */
  pinch(ev: { x: number; y: number; scale: number }): void { this.#queue(...gestureIntent(this.#module.gestures, { type: "pinch", x: ev.x, y: ev.y, scale: ev.scale })); }

  /** A person acted on an HTML node over the canvas (a press, a `#msg:` link, a close); recorded as an `html` line. */
  readonly html = (msg: HtmlMsg): void => void this.#queue(msg.event === "link" ? { type: "html", event: msg.event, key: msg.key, msg: msg.msg } : { type: "html", event: msg.event, key: msg.key });

  readonly key = (ev: { type: "keydown" | "keyup"; key: string }): void => void this.#queue({ type: ev.type, key: ev.key });

  // ── recorded output ──────────────────────────────────────────────
  /** The inputs file of the state now (after a seek back, the inputs up to here); civil readings are kept even if a replay uses a different time zone database. */
  inputsJSON(): string { return JSON.stringify(this.#timeline.lines(), null, 2); }

  inputCount(): number { return this.#timeline.length; }

  paramValues(): ParamValues<ParamsDecl> { return this.#params; }

  // ── loop internals ───────────────────────────────────────────────
  #guard(run: () => void): void {
    try {
      run();
    } catch (error) {
      this.stop();
      this.#reportError(error);
    }
  }

  #next(): number {
    // An input recorded ahead (the figure was sought back) plays again at its tick.
    return Math.min(this.#schedule.due(this.#completedTicks), this.#voices.next, this.#timeline.next);
  }

  #refresh(): void {
    this.#schedule.refresh({ model: this.#model, params: this.#params }, this.#completedTicks);
  }

  #commit(): void {
    this.#hits.tickEnded({ model: this.#model, params: this.#params });
  }

  #advance(): void {
    const start = this.#completedTicks, untimed = this.#schedule.mode === "none";
    // A wall redraw becomes the hit scene once its position is past,
    // even if the scheduler skipped every intervening tick.
    const moveTo = (position: number): void => {
      if (position > this.#completedTicks) this.#commit();
      this.#completedTicks = position;
    };
    if (this.#playback.catchUp(start, this.#timeline)) return;
    const end = this.#playback.drain({
      start, untimed, pending: this.#pending, next: () => this.#next(),
      dispatch: (tick, batch) => {
        moveTo(tick);
        const replayed = this.#timeline.replayDue(tick);
        this.#flush(batch);
        const due = !this.paused && this.#schedule.due(tick) === tick;
        this.#schedule.delivered(tick, due);
        if (due) this.#fold({ type: "tick", tick, t: tick / TICKS_PER_SECOND });
        if (!untimed && !this.paused) this.#completedTicks++;
        this.#refresh();
        if (due || batch.length > 0 || replayed) timed("sound", () => this.#collectSound());
        else this.#voices.playDue(tick);
        if (untimed || !this.paused) {
          this.#commit();
          this.#timeline.checkpoint();
        }
        if (untimed && this.#dirty) this.#draw();
        return due;
      },
    });
    moveTo(end);
    this.#timeline.reached(end);
    // Inputs recorded at the tick now reached are part of it, as a seek to it has them (a paused figure made them there).
    if (!this.paused && this.#timeline.replayDue(end)) this.#collectSound();
    if (this.#dirty) this.#draw();
    if (start !== end) this.#onCompletedTicks(end);
  }

  #reportError(error: unknown): void {
    if (this.#errored) return;
    this.#errored = true;
    if (this.#onError !== undefined) this.#onError(error);
    else console.error("dapple: figure threw; loop stopped", error);
  }

  // After a fold: the voices the model holds join the session's.
  #collectSound(): void {
    const sound = this.#module.sound;
    if (sound === undefined) return;
    const timedRun = this.#schedule.mode !== "none";
    const at = timedRun ? this.#currentTick : Math.floor(performance.now() * TICKS_PER_SECOND / 1000);
    this.#voices[this.#timeline.folding ? "addSilent" : "add"](sound(this.#model, this.#params), at, timedRun);
  }

  #flush(intents: Intent[]): void {
    this.#currentTick = this.#completedTicks;
    if (intents.length === 0) return;
    this.#readClock();
    // Input redraws even when the model is unchanged, so what draw derives from
    // the moment (the cursor, over-canvas inputs) never lags an interaction.
    if (this.#timeline.live(intents)) this.#dirty = true;
    probe?.folded(intents.map((i) => i.type));
  }

  #fold(msg: Msg | ClickMsg): boolean {
    if (msg.type === "tick" && !this.#actions.gate.message(msg)) return false;
    const next = probe === undefined ? this.#module.update(this.#model, msg, this.#util) : probe.time(`update:${msg.type}`, () => this.#module.update(this.#model, msg, this.#util));
    // A box figure (no lint) whose update switch omits a Msg case returns
    // undefined here; without this guard the model silently becomes undefined
    // and draw crashes downstream with a confusing error. Fail loud, naming the
    // unhandled msg.type so the author knows which case to add.
    // A figure without a model can return its unchanged undefined model.
    if (next === undefined && this.#model !== undefined) throw new UnhandledMsgError({ msgType: msg.type, ...("phase" in msg ? { phase: msg.phase } : {}) });
    // Reference-change is the free engagement signal — compute before freezing
    // (frozen() returns the same reference it froze, so it must run first).
    const changed = next !== this.#model;
    if (changed) this.#dirty = true;
    this.#model = probe === undefined ? frozen(next) : probe.time("freeze", () => frozen(next));
    return changed;
  }

  #draw(): void {
    this.#dirty = false;
    const model = this.#model;
    const params = this.#params;
    const { placements, scene } = this.#surface.draw(model, params, this.#voices.takeSounded(), this.#schedule.budgeted);
    this.#hits.drew({ model, params, scene });
    this.#onPlace?.(placements);
  }

  #recordLog(...[args, at]: [readonly unknown[], LogAt?]): void {
    const message = args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ");
    this.#onLog({ message, ...at, tick: at?.tick ?? this.#currentTick });
  }
}
