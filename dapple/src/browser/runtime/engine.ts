// The browser TEA runner — the interactive twin of headless/tea-runtime/. It folds
// the same sketch contract (init/update/draw) over a figure's surface: a fixed-
// timestep rAF loop supplies virtual time as `tick` msgs (frame-count based, NOT
// wall time), pointer/key/param/trigger inputs are queued and dispatched before
// each frame's tick (the frame-N guarantee), the model is deep-frozen between
// frames (dev parity with the headless freeze), and every input is recorded as a
// {frame, …} entry in the exact events-file format — so a session recorded here
// replays byte-for-byte through the CLI.
import { NO_CLICKS, pointerDetails, recordedDetails } from "../../core/clicks.js";
import type { ClickState, PointerDetails } from "../../core/clicks.js";
import { SeededRandom } from "../../core/prng.js";
import { hostToday } from "../../core/today.js";
import { UnhandledMsgError } from "../../headless/errors.js";
import type { ControlBox, HtmlMsg, Msg, ParamsDecl, ParamValues } from "../../core/tea.js";
import { gestureMsg, keyMsg, pointerMsg } from "../../core/input-msgs.js";
import { SessionVoices } from "./voices.js";
import { SoundPlayer } from "./sound-player.js";
import type { TeaScriptEvent } from "../../headless/tea-events.js";
import { BrowserUtil, onceLog } from "./browser-util.js";
import type { TextMeasure } from "../../core/text/measure.js";
import { ActivityReporter, streamWithActivity } from "../../core/activity.js";
import { initialParams, sanitizeParamChange } from "../param-validate.js";
import type { PlaygroundModule } from "../sketch-types.js";
import type { DrawSurface, ParamOverrides, RuntimeDeps } from "./engine-types.js";
import type { EmittedEvent, LogAt, RuntimeLog } from "./engine-types.js";
import { HitScenes, carryTargets, withHit } from "./hit-scene.js";
import { FrameClock, STEP_MS } from "./frame-clock.js";
import { TICKS_PER_SECOND } from "../../core/motion/clock.js";
import { frozen } from "./freeze.js";
import { gestureIntent } from "./gesture-input.js";
import { looped, probe, timed } from "../perf-probe.js";

export type { DrawSurface, Drawn, EmittedEvent, LogAt, ParamOverrides, RuntimeDeps, RuntimeLog, SurfaceLog } from "./engine-types.js";

const MAX_STEPS_PER_FRAME = 5;

// A queued input before it is stamped with the frame it dispatches on. `snapshot`
// is a scripted-only directive (a forced capture, never live UI input), so it is
// excluded from the browser's intent stream and its recorded event log, and so
// is a mouse entry's `target` (scripted aim): the log keeps x and y only.
type InputIntent<T> = T extends unknown ? Omit<T, "frame" | "target"> : never;
type Intent = InputIntent<Exclude<TeaScriptEvent, { type: "snapshot" }>>;


export class Runtime {
  #module: PlaygroundModule;
  #decl: ParamsDecl;
  #surface: DrawSurface;
  #util: BrowserUtil<ParamsDecl>;
  #seed: number;
  /** `u.today`: fixed when the figure mounts, kept across restarts. */
  readonly #today: string;
  #params: ParamValues<ParamsDecl>;
  #model: unknown = undefined;
  #pending: Intent[] = [];
  #log: TeaScriptEvent[] = [];
  #frame = 0;
  #mouseX = 0;
  #mouseY = 0;
  #clicks: ClickState = NO_CLICKS;
  #paused = false;
  #raf: number | undefined;
  // Off screen: the loop is stopped until `resume` (see `suspend`).
  #suspended = false;
  // The canvas no longer shows the current model and params; the next frame draws.
  #dirty = true;
  #acc = 0;
  readonly #clock = new FrameClock();
  #last: number | undefined;
  #onFrame: (frame: number) => void;
  // Plays the sketch's voices, when it has a `sound` export.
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
  #handledNames: string[] = [];
  // What pointer messages are hit-tested against (hit-scene.ts).
  #hits = new HitScenes((s) => this.#surface.recordScene(s.model, s.params));

  constructor(deps: RuntimeDeps) {
    this.#module = deps.module;
    this.#decl = deps.module.params ?? {};
    this.#seed = deps.seed;
    this.#today = hostToday(deps.today);
    this.#overrides = deps.initialParams;
    this.#params = initialParams(this.#decl, this.#overrides);
    this.#onFrame = deps.onFrame;
    this.#player = deps.module.sound === undefined ? undefined : new SoundPlayer((message) => console.info(message));
    this.#onLog = onceLog(deps.onLog);
    this.#onEvent = streamWithActivity({ onEvent: deps.onEvent, reporter: new ActivityReporter(deps.module.activity, (m) => console.warn(m)), model: () => this.#model });
    this.#onError = deps.onError;
    this.#onPlace = deps.onPlace;
    this.#voices = new SessionVoices({
      play: deps.onVoice ?? ((voice) => this.#player?.play(voice)),
      // A development page warns of the session's first dropped voice.
      warn: deps.costWarnings === true ? (message) => this.#recordLog([message], { level: "warn" }) : undefined,
    });
    this.#util = this.#makeUtil();
    this.#surface = deps.surface((...[args, at]) => this.#recordLog(args, at), () => this.#frame);
    this.#model = frozen(this.#module.init(this.#util));
    this.#draw();
  }

  // ── lifecycle ────────────────────────────────────────────────────
  start(): void {
    if (this.#raf !== undefined) return;
    this.#last = undefined;
    this.#raf = requestAnimationFrame((now) => this.#loop(now));
  }

  stop(): void {
    if (this.#raf !== undefined) cancelAnimationFrame(this.#raf);
    this.#raf = undefined;
    // Stopped is final: coming back on screen does not restart it.
    this.#suspended = false;
    this.#player?.close();
  }

  /**
   * Stop the loop while the canvas is off screen, silencing any sound. Time
   * stops with it: `resume` continues from the same frame, as after a pause.
   */
  suspend(): void {
    if (this.#raf === undefined) return;
    cancelAnimationFrame(this.#raf);
    this.#raf = undefined;
    this.#suspended = true;
    this.#player?.stopAll();
  }

  /** Restart a loop `suspend` stopped (a stopped or failed sketch stays stopped). */
  resume(): void {
    if (!this.#suspended) return;
    this.#suspended = false;
    this.start();
  }

  #makeUtil(): BrowserUtil<ParamsDecl> {
    const text = (): TextMeasure => this.#surface.textMeasure;
    return new BrowserUtil({ random: new SeededRandom(this.#seed), getParams: () => this.#params, today: this.#today, log: (args) => this.#recordLog(args), warn: (...[key, message]) => this.#recordLog([`warning: ${key}: ${message}`], { level: "warn", once: key }), onHandled: (name) => this.#handledNames.push(name), text });
  }

  /** A web font finished loading: forget measured text widths, then redraw. */
  fontsLoaded(): void {
    this.#surface.forgetTextWidths();
    this.invalidate();
  }

  /** Draw again on the next frame though the model is unchanged (e.g. a web font finished loading). */
  invalidate(): void {
    this.#dirty = true;
  }

  /** Allow sound; call from a user gesture's handler (browsers start audio only then). */
  enableSound(): void {
    this.#player?.enable();
  }

  setPaused(paused: boolean): void {
    this.#paused = paused;
    // Resume from now, not from when the loop last ran.
    if (!paused) this.#last = undefined;
  }

  get paused(): boolean {
    return this.#paused;
  }

  /** Reseed and re-run from frame 0, clearing the recorded event log. */
  restart(seed: number): void {
    this.#seed = seed;
    this.#util = this.#makeUtil();
    this.#params = initialParams(this.#decl, this.#overrides);
    this.#pending = [];
    this.#log = [];
    this.#frame = 0;
    this.#hits.restart();
    this.#clicks = NO_CLICKS;
    this.#acc = 0;
    this.#clock.reset();
    this.#last = undefined;
    this.#voices.clear();
    this.#player?.stopAll();
    this.#model = frozen(this.#module.init(this.#util));
    this.#onFrame(this.#frame);
    this.#draw();
  }

  get seed(): number {
    return this.#seed;
  }

  // ── input (the one path controls and pointer/key listeners share) ─
  setParam(name: string, value: number | boolean | string): void {
    // The single choke point for every live param mutation (widget edits,
    // controlled host dispatch, scripted events all land here): validate +
    // coerce against the declaration, dropping an unknown/mismatched value and
    // clamping an out-of-range number — the same `checkParam` initial overrides use.
    const coerced = sanitizeParamChange({ decl: this.#decl, name, value });
    if (coerced === undefined) return;
    this.#pending.push({ type: "param", name, value: coerced });
  }

  readonly trigger = (name: string): void => void this.#pending.push({ type: "trigger", name });

  /** Pointer input; the log keeps only details that differ from the defaults (no modifier, a mouse, the left button), so a plain recording reads as before. */
  pointer(ev: ({ type: "mousedown" | "mouseup" | "mousemove"; x: number; y: number; cancelled?: true } & PointerDetails) | { type: "mouseleave" }): void {
    if (ev.type === "mouseleave") {
      this.#pending.push({ type: "mouseleave" });
      return;
    }
    this.#pending.push({ type: ev.type, x: ev.x, y: ev.y, ...recordedDetails(ev), ...(ev.type === "mouseup" && ev.cancelled === true ? { cancelled: true } : {}) });
  }

  /** A scroll at (x, y) by (dx, dy) canvas pixels, one per DOM wheel event, unrounded (gesture-input.ts: what throws, what drops). */
  wheel(ev: { x: number; y: number; dx: number; dy: number }): void {
    this.#pending.push(...gestureIntent(this.#module.gestures, { type: "wheel", x: ev.x, y: ev.y, dx: ev.dx, dy: ev.dy }));
  }

  /** A zoom by `scale` about (x, y), one per pinch step, unrounded (gesture-input.ts). */
  pinch(ev: { x: number; y: number; scale: number }): void {
    this.#pending.push(...gestureIntent(this.#module.gestures, { type: "pinch", x: ev.x, y: ev.y, scale: ev.scale }));
  }

  /** A person acted on an HTML node over the canvas (a press, a `#msg:` link, a close); recorded as an `html` line. */
  readonly html = (msg: HtmlMsg): void => void this.#pending.push(msg);

  readonly key = (ev: { type: "keydown" | "keyup"; key: string }): void => void this.#pending.push({ type: ev.type, key: ev.key });

  // ── recorded output ──────────────────────────────────────────────
  /** The recorded session as an events file: its `today` line first, so a replay sees the same `u.today`. */
  eventsJSON(): string {
    return JSON.stringify([{ type: "today", date: this.#today }, ...this.#log], null, 2);
  }


  eventCount(): number {
    return this.#log.length;
  }

  paramValues(): ParamValues<ParamsDecl> {
    return this.#params;
  }

  // ── loop internals ───────────────────────────────────────────────
  #loop(now: number): void {
    // Reschedule up front so a slow frame doesn't drop the loop — but that means
    // a throwing update/draw would otherwise recur uncaught every tick forever.
    // Guard the whole frame: on a throw, stop (cancelling the just-scheduled rAF)
    // and surface the error exactly once.
    this.#raf = requestAnimationFrame((next) => this.#loop(next));
    try {
      looped(now, () => this.#step(now));
    } catch (error) {
      this.stop();
      this.#reportError(error);
    }
  }

  #step(now: number): void {
    const last = this.#last ?? now;
    this.#last = now;
    if (this.#paused) {
      this.#flushPending();
      if (this.#dirty) this.#draw();
      return;
    }
    this.#acc += this.#clock.advance(now - last);
    let steps = 0;
    while (this.#acc >= STEP_MS && steps < MAX_STEPS_PER_FRAME) {
      this.#doFrame();
      this.#acc -= STEP_MS;
      steps += 1;
    }
    if (steps > 0) {
      // `draw` depends only on the model and params, so an unchanged pair
      // means an unchanged picture: a still figure costs almost nothing.
      if (this.#dirty) this.#draw();
      this.#onFrame(this.#frame);
    }
  }

  #reportError(error: unknown): void {
    if (this.#errored) return;
    this.#errored = true;
    if (this.#onError !== undefined) this.#onError(error);
    else console.error("dapple: sketch frame threw; loop stopped", error);
  }

  #doFrame(): void {
    this.#flushPending();
    this.#fold({ type: "tick", frame: this.#frame, t: this.#frame / TICKS_PER_SECOND });
    timed("sound", () => this.#collectSound());
    this.#frame += 1;
    this.#hits.frameEnded({ model: this.#model, params: this.#params });
  }

  // After a fold: the voices the model holds join the session's.
  #collectSound(): void {
    const sound = this.#module.sound;
    if (sound === undefined) return;
    const frame = this.#frame;
    this.#voices.add(sound(this.#model, this.#params), frame);
  }

  #flushPending(): void {
    if (this.#pending.length === 0) return;
    const intents = this.#pending;
    this.#pending = [];
    // Input redraws even when the model is unchanged, so what draw derives from
    // the moment (the cursor, over-canvas inputs) never lags an interaction.
    this.#dirty = true;
    for (const intent of intents) {
      const entry: TeaScriptEvent = { frame: this.#frame, ...intent };
      this.#log.push(entry);
      const emitted = this.#foldIntent(entry, intent);
      // Fire after the fold so a `param` entry's value is already applied to
      // `#params` — a watcher reading `paramValues()` sees the new value.
      this.#onEvent?.(emitted);
    }
    probe?.folded(intents.map((i) => i.type));
  }

  // Fold one queued intent and return the entry to stream. A `param` keeps its
  // clean shape (definitionally applied, no verdict); every interaction carries
  // the engagement verdict (accumulated `handled` names + model-reference change).
  #foldIntent(entry: TeaScriptEvent, intent: Intent): EmittedEvent {
    if (intent.type === "param") {
      this.#fold(this.#toMsg(intent));
      return entry;
    }
    this.#handledNames = [];
    const msg = this.#toMsg(intent);
    const changed = this.#fold(msg);
    const emitted = { ...entry, handled: [...this.#handledNames], changed };
    return "targets" in msg ? carryTargets(emitted, msg) : emitted;
  }

  #toMsg(intent: Intent): Msg {
    switch (intent.type) {
      case "mousedown":
      case "mouseup":
      case "mousemove": {
        if (intent.x !== undefined) this.#mouseX = intent.x;
        if (intent.y !== undefined) this.#mouseY = intent.y;
        const { target, targets } = this.#hits.at([this.#mouseX, this.#mouseY]);
        const { details, state } = pointerDetails(this.#clicks, { ...intent, frame: this.#frame, x: this.#mouseX, y: this.#mouseY });
        this.#clicks = state;
        return pointerMsg(intent.type, { at: { x: this.#mouseX, y: this.#mouseY, target, targets, ...details }, cancelled: intent.cancelled === true });
      }
      case "wheel":
      case "pinch":
        // A gesture is at its own point; it does not move the pointer.
        return withHit(gestureMsg(intent, { x: intent.x ?? 0, y: intent.y ?? 0, target: undefined, targets: [] }), this.#hits.lazyAt([intent.x ?? 0, intent.y ?? 0]));
      case "mouseleave":
        return { type: "pointer", phase: "leave" };
      case "keydown":
      case "keyup":
        return keyMsg(intent.type, intent.key ?? "");
      case "param":
        this.#params = Object.freeze({ ...this.#params, [intent.name]: intent.value });
        this.#dirty = true;
        return { type: "param", name: intent.name, value: intent.value };
      case "trigger":
        return { type: "trigger", name: intent.name };
      case "html":
        return intent;
    }
  }

  #fold(msg: Msg): boolean {
    const next = probe === undefined ? this.#module.update(this.#model, msg, this.#util) : probe.time(`update:${msg.type}`, () => this.#module.update(this.#model, msg, this.#util));
    // A box sketch (no lint) whose update switch omits a Msg case returns
    // undefined here; without this guard the model silently becomes undefined
    // and draw crashes downstream with a confusing error. Fail loud, naming the
    // unhandled msg.type so the author knows which case to add.
    if (next === undefined) throw new UnhandledMsgError({ msgType: msg.type, ...("phase" in msg ? { phase: msg.phase } : {}) });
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
    const { placements, scene } = this.#surface.draw(model, params, this.#voices.takeSounded());
    this.#hits.drew({ model, params, scene });
    this.#onPlace?.(placements);
  }

  #recordLog(...[args, at]: [readonly unknown[], LogAt?]): void {
    const message = args.map((a) => (typeof a === "string" ? a : JSON.stringify(a))).join(" ");
    this.#onLog({ message, ...at, frame: at?.frame ?? this.#frame });
  }
}
