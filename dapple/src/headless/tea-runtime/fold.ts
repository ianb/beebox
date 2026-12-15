import { CliError, UnhandledMsgError } from "../errors.js";
import { frozen } from "../../browser/runtime/freeze.js";
import { assertSync, guardParams, withGuards } from "./guards.js";
import { SummaryReporter } from "../../core/activity.js";
import { SeededRandom } from "../../core/prng.js";
import { patchConsole } from "../recorder/tick-recorder.js";
import { TickTimer } from "../recorder/timing.js";
import type { RunResult, TickRecorder } from "../recorder/tick-recorder.js";
import { Score } from "../../core/sound/voice.js";
import { SoundLines } from "./sound-lines.js";
import { soundFiles } from "../recorder/sound.js";
import { UnhandledFold, describeInput, verdict } from "../../core/engagement.js";
import { Schedule } from "../../core/wake.js";
import { positions, type Position } from "./positions.js";
import { InputGate, restrictDrawing, restrictTools } from "../input-gate.js";
import type { TeaScriptInput } from "../tea-inputs.js";
import { TeaUtil } from "../tea-util.js";
import type { RunMeta } from "../transcript.js";
import type { ClickMsg, Msg, ParamsDecl, ParamValues } from "../../core/tea.js";
import { formatArgs } from "../../core/format.js";
import type { TickSurface } from "../tick-surface.js";
import { RecorderNotes } from "../../scene/recorder/notes/record.js";
import { ScriptedPointer, type InteractionInput } from "./pointer.js";
import { preloadImages } from "../../scene/images/preload.js";
import type { PixelsVersion } from "../../scene/nodes.js";
import { decodeHeadless } from "./image-decode.js";
import { htmlLineNote } from "./html-line.js";
import { DEFAULT_TODAY } from "../../core/today.js";
import { runClock, type TeaRunOptions } from "./run-options.js";

/** A run reports progress once it has taken this long, and again each time this much longer has passed. */
const PROGRESS_EVERY_MS = 3000;

/** The step running, for the error line: the tick (undefined before tick 0) and init, update, sound, draw or render. */
interface Step {
  tick: number | undefined;
  name: string;
}

export class TeaRunner {
  #options: TeaRunOptions;
  #recorder: TickRecorder;
  #surface: TickSurface;
  #util: TeaUtil<ParamsDecl>;
  readonly #schedule: Schedule;
  readonly #clock: ReturnType<typeof runClock>;
  /** The params now; the surface reads them live (controls), and a param input replaces them. */
  #state: { params: ParamValues<ParamsDecl> };
  #model: unknown = undefined;
  readonly #pointer: ScriptedPointer;
  readonly #gate: InputGate;
  // Per-dispatch engagement accumulator: reset before each interaction fold,
  // read after. TeaUtil.handled pushes here via injected
  // callbacks — the runtime owns it; the capability objects never see it.
  #handledNames: string[] = [];
  #unhandled = new UnhandledFold();
  #summary: SummaryReporter;
  #timer: TickTimer | undefined;
  #score = new Score();
  #soundLines: SoundLines;
  /** Where `u.warn` goes: the same once-per-line bookkeeping as `d.warn`. */
  readonly #notes: RecorderNotes;
  #step: Step = { tick: undefined, name: "images" };
  /** The decoded images the surface's DrawTools draws: empty until `#execute` fills it, before `init`. */
  #images: Map<string, PixelsVersion>;

  constructor(options: TeaRunOptions, a: { recorder: TickRecorder; state: { params: ParamValues<ParamsDecl> }; surface: TickSurface; images: Map<string, PixelsVersion> }) {
    this.#options = options;
    this.#clock = runClock(options);
    if (this.#clock) a.recorder.recordHistory({ clock: this.#clock.initial, seed: options.seed, params: a.state.params, reducedMotion: options.reducedMotion ?? false, tickRate: options.tickRate });
    this.#images = a.images;
    this.#recorder = a.recorder;
    this.#state = a.state;
    this.#surface = a.surface;
    this.#soundLines = new SoundLines(a.recorder);
    this.#notes = new RecorderNotes((note) => {
      if (note.sketch !== undefined) a.recorder.recordSketchWarning({ ...note.sketch, message: note.message });
    });
    if (options.timing === true) this.#timer = new TickTimer();
    this.#util = new TeaUtil({
      random: new SeededRandom(options.seed),
      getParams: () => this.#state.params,
      today: options.today ?? DEFAULT_TODAY,
      onHandled: (name) => void this.#handledNames.push(name),
      log: (args) => this.#recorder.recordLog({ level: "log", message: formatArgs(args) }),
      warn: (...[key, message, at]) => this.#notes.sketchWarn({ key, message, site: at }),
      text: a.surface.text,
    });
    restrictTools(this.#util, { clock: this.#clock, accepts: options.module.accepts, reducedMotion: options.reducedMotion ?? false });
    this.#pointer = new ScriptedPointer(options.module.accepts?.time === "none");
    this.#gate = new InputGate(options.module);
    const { accepts, wake } = options.module;
    this.#schedule = new Schedule(accepts, wake && ((model, params) => this.#sketch("wake", () => wake(model, params))));
    this.#summary = new SummaryReporter(options.module.summary, (message) => this.#recorder.recordLog({ level: "warn", message }));
  }

  async run(initialOnly?: boolean): Promise<RunResult> {
    let restoreConsole: (() => void) | undefined;
    try {
      // Console output during the run (the figure's console.log) goes to its transcript.
      restoreConsole = patchConsole(this.#recorder);
      await this.#execute(initialOnly === true);
      for (const line of this.#recorder.sketchWarningSummary()) this.#recorder.recordLog({ level: "log", message: `warning summary: ${line}`, quiet: true });
      for (const message of this.#unhandled.summary()) this.#recorder.recordLog({ level: "log", message });
      if (this.#timer !== undefined) this.#recorder.recordLog({ level: "log", message: this.#timer.report(this.#schedule.mode === "none") });
    } finally {
      restoreConsole?.();
      this.#images.clear();
      this.#surface.close();
    }
    return this.#recorder.writeOutput(runMeta(this.#options, { adapter: this.#surface.adapter, completed: this.#recorder.ticksAttempted }));
  }

  async #execute(initialOnly: boolean): Promise<void> {
    try {
      // Every image decodes before `init`; a failure ends the run as an `init` error would.
      for (const [name, version] of (await preloadImages(this.#options.module.images, { decode: decodeHeadless })) ?? []) this.#images.set(name, version);
      this.#step = { tick: undefined, name: "init" };
      this.#model = this.#sketch("init", () => this.#options.module.init(this.#util));
      if (initialOnly) {
        this.#draw(0, false);
        this.#surface.finish();
        return;
      }
      this.#refresh(0);
      this.#step.name = "sound";
      this.#collectSound(0);
      await this.#runPositions();
      this.#surface.finish();
      this.#soundLines.finish();
      const untimed = this.#schedule.mode === "none";
      const timing = {
        ticks: untimed ? 0 : this.#recorder.ticksAttempted,
        tickRate: this.#options.tickRate,
        tail: untimed || (this.#options.ticks === undefined && this.#schedule.mode === "request"),
      };
      for (const [file, bytes] of soundFiles(this.#score.voices(), timing)) this.#recorder.addFile(file, bytes);
    } catch (error) {
      this.#recorder.recordError({ tick: this.#step.tick, step: this.#step.name, error });
    }
  }

  /**
   * Call a figure function under the guards; its result must not be a
   * Promise. `init`'s, `update`'s and `sound`'s results are frozen, under the
   * guards too, so a getter they run is guarded.
   */
  #sketch<T>(name: "init" | "update" | "sound" | "draw" | "wake", call: () => T): T {
    return withGuards(() => {
      const result = call();
      assertSync(result, name);
      if (name !== "draw") frozen(result);
      return result;
    });
  }

  #refresh(position: number): void {
    this.#step.name = "wake";
    if (this.#schedule.mode === "request") withGuards(() => this.#schedule.refresh({ model: this.#model, params: this.#state.params }, position));
  }

  async #runPositions(): Promise<void> {
    const start = performance.now();
    let reported = start;
    const { ticks, progress } = this.#options;
    const plan = positions(this.#options, { schedule: this.#schedule, snapshot: label => this.#recorder.requestSnapshot(label) });
    let step = plan.next();
    while (!step.done) {
      const { at } = step.value;
      const drew = await this.#runPosition(step.value);
      this.#step.name = "schedule";
      try {
        step = plan.next();
      } catch (error) {
        await this.#capture(at, { final: true, through: at, drew });
        this.#step.name = "schedule";
        throw error;
      }
      await this.#capture(at, { final: step.done === true, through: step.done ? at : step.value.at - 1, drew });
      const now = performance.now();
      if (progress === undefined || now - reported < PROGRESS_EVERY_MS || step.done) continue;
      reported = now;
      progress(`${at + 1}/${ticks ?? "rest"} positions, ${((now - start) / 1000).toFixed(0)} s`);
    }
  }

  async #runPosition({ at: tick, actions }: Position): Promise<boolean> {
    this.#recorder.beginTick(tick);
    this.#step = { tick, name: "update" };
    const inputs = actions.filter(e => e.type !== "snapshot");
    if (!tick && this.#schedule.mode !== "none" && inputs.some(e => e.type.startsWith("mouse") || ["wheel", "pinch", "html"].includes(e.type))) {
      this.#draw(tick, false);
    }
    this.#recorder.markInputs(inputs.some(e => !(e.type === "mousemove" && e.quiet === true)));
    for (const input of actions) {
      this.#step.name = "update";
      this.#dispatchInput(input);
      this.#refresh(tick);
    }
    this.#step.name = "update";
    const due = this.#schedule.due(tick) === tick;
    this.#schedule.delivered(tick, due);
    if (due) {
      const advance = (): void => void this.#fold({ type: "tick", tick, t: tick / this.#options.tickRate });
      if (this.#timer === undefined) advance();
      else this.#timer.update(tick, advance);
      this.#refresh(tick + 1);
      if (this.#schedule.wake === "never") this.#recorder.markInputs(true);
    }
    if (!due && inputs.length === 0 && tick > 0) return false;
    this.#step.name = "sound";
    const sounded = (due || inputs.length > 0) && this.#collectSound(tick);
    this.#draw(tick, sounded);
    this.#step.name = "render";
    await this.#surface.prepare();
    return true;
  }

  #draw(tick: number, sounded: boolean): void {
    this.#step = { tick, name: "draw" };
    const { module } = this.#options;
    const model = this.#model;
    const params = this.#state.params;
    const draw = (): void => this.#surface.draw((d) => this.#sketch("draw", (): unknown => Reflect.apply(module.draw, undefined, [restrictDrawing(d, module.accepts), model, params])));
    if (this.#timer === undefined) draw();
    else this.#timer.draw(tick, draw);
    // Judge sustained redraws outside the draw timing.
    if (this.#schedule.budgeted) this.#recorder.recordCostWarnings(this.#surface.sameDrawing({ tick, model, params, sounded }));
  }

  async #capture(tick: number, range: { final: boolean; through: number; drew: boolean }): Promise<void> {
    this.#step = { tick, name: "render" };
    if (this.#recorder.shouldCapture(tick, range)) {
      const capture = await this.#surface.capture(tick, range.drew && this.#schedule.budgeted);
      if (capture) this.#recorder.capture(tick, capture);
    } else if (this.#options.timing && range.drew) {
      this.#recorder.recordCostWarnings(await this.#surface.measure(tick, this.#schedule.budgeted));
    }
  }

  // After tick N's fold: the voices the model holds join the score. Whether any voice was added.
  #collectSound(tick: number): boolean {
    const sound = this.#options.module.sound;
    if (sound === undefined) return false;
    const timed = this.#schedule.mode !== "none";
    const at = timed ? tick : Math.max(0, tick - 1) * this.#options.tickRate * ((this.#options.inputMs ?? 1000) / 1000);
    const { added, dropped } = this.#score.add(this.#sketch("sound", () => sound(this.#model, this.#state.params)), at, timed);
    this.#soundLines.record({ tick: at, added, dropped });
    return added.length > 0;
  }

  // snapshot forces a capture (no fold); param folds and keeps its dedicated
  // `param:` line (a param change is definitionally applied, so it gets no
  // separate verdict); clock changes have no verdict. Each interaction earns an
  // engagement verdict line.
  #dispatchInput(input: TeaScriptInput): void {
    if (this.#clock && input.type !== "clock" && input.type !== "snapshot") this.#recorder.recordHistory(input);
    switch (input.type) {
      case "clock": {
        const sample = this.#clock?.change(input);
        if (sample) {
          this.#recorder.recordHistory({ tick: input.tick, type: "clock", ...sample });
          this.#recorder.recordLog({ level: "log", message: "clock " + sample.instant + " " + JSON.stringify(sample.reading) });
          this.#fold({ type: "clock" });
        }
        return;
      }
      case "snapshot":
        this.#recorder.requestSnapshot(input.label);
        return;
      case "param": {
        this.#state.params = guardParams(this.#options.module.params, { ...this.#state.params, [input.name]: input.value });
        this.#recorder.recordParam({ name: input.name, value: input.value });
        this.#fold({ type: "param", name: input.name, value: input.value });
        this.#recordSummary(false);
        return;
      }
      case "mousedown":
      case "mouseup":
      case "mousemove":
      case "mouseleave":
      case "keydown":
      case "keyup":
      case "wheel":
      case "pinch":
      case "button":
        this.#dispatchInteraction(input);
        return;
      case "html": {
        const { tick: _tick, ...msg } = input;
        const note = htmlLineNote(msg, { placed: this.#surface.htmlNodes(), read: (s) => this.#surface.readMarkdown(s), sequence: this.#options.inputs[0]?.tick === undefined });
        if (note && this.#options.inputs[0]?.tick === undefined) throw new CliError({ detail: note });
        if (note !== undefined) this.#recorder.recordLog({ level: "log", message: note });
        this.#dispatchInteraction(input);
        return;
      }
    }
  }

  #dispatchInteraction(input: InteractionInput): void {
    const msg = this.#gate.message(this.#pointer.interaction(input, this.#surface.hitScene()));
    if (!msg) return;
    this.#handledNames = [];
    const changed = this.#fold(msg);
    const text = verdict({ handled: this.#handledNames, changed });
    const quiet = input.type === "mousemove" && input.quiet === true;
    if (this.#unhandled.show(msg, text)) this.#recorder.recordInput({ input: describeInput(msg), verdict: text, quiet });
    if (this.#handledNames.length > 0) this.#recordSummary(quiet);
  }

  /** The figure's `summary(model)` after an action, as a transcript line (what a host would receive); `quiet` for a move inside a mousepath. */
  #recordSummary(quiet: boolean): void {
    const json = withGuards(() => this.#summary.json(this.#model));
    if (json !== undefined) this.#recorder.recordLog({ level: "log", message: `summary ${json}`, quiet });
  }

  #fold(msg: Msg | ClickMsg): boolean {
    if ((msg.type === "tick" || msg.type === "param") && !this.#gate.message(msg)) return false;
    const model = this.#model;
    const next = this.#sketch("update", () => this.#options.module.update(model, msg, this.#util));
    // A box figure (no lint) whose update switch omits a Msg case returns
    // undefined here; without this guard the model silently becomes undefined
    // and draw crashes downstream with a confusing error. Fail loud, naming the
    // unhandled msg.type so the author knows which case to add.
    // A figure without a model can return its unchanged undefined model.
    if (next === undefined && model !== undefined) throw new UnhandledMsgError({ msgType: msg.type, ...("phase" in msg ? { phase: msg.phase } : {}) });
    // Reference-change is the free engagement signal (freezing keeps the reference).
    const changed = next !== model;
    this.#model = next;
    return changed;
  }
}

export function runMeta(options: TeaRunOptions, { adapter, completed }: { adapter: string | undefined; completed?: number }): RunMeta {
  const size = options.module.size ?? { width: 400, height: 300 };
  const { sketchPath, seed, tickRate, inputsPath } = options;
  const ticks = options.ticks ?? completed ?? 0;
  const untimed = options.module.accepts?.time === "none";
  const clock = runClock(options)?.initial;
  return { sketchPath, untimed, seed, ...(clock && { clock }), today: clock?.reading.date ?? options.today ?? DEFAULT_TODAY, tickRate, ticks, inputsPath, width: size.width, height: size.height, ratio: options.ratio ?? 1, ...(adapter === undefined ? {} : { adapter }) };
}
