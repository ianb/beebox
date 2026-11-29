// The one headless runner: a TEA sketch run for N frames through the
// deterministic fold loop, its captured frames rendered and written with a
// transcript. Each frame is recorded as a scene and rendered by the GPU
// renderer on Dawn (headless/scene/surface.ts). Each sketch call runs under the determinism
// guards; the render between them is awaited outside them.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { CliError, UnhandledMsgError } from "../errors.js";
import { assertSync, deepFreeze, guardParams, startParams, withGuards } from "./guards.js";
import { ActivityReporter } from "../../core/activity.js";
import { SeededRandom } from "../../core/prng.js";
import { FrameRecorder, patchConsole } from "../recorder/frame-recorder.js";
import type { Zoom } from "../recorder/zoom.js";
import { FrameTimer } from "../recorder/timing.js";
import type { RunResult } from "../recorder/frame-recorder.js";
import { Score } from "../../core/sound/voice.js";
import { SoundLines } from "./sound-lines.js";
import { soundFiles } from "../recorder/sound.js";
import { UnhandledFold, describeInput, verdict } from "../../core/engagement.js";
import type { InteractionMsg } from "../../core/engagement.js";
import { bucketTeaByFrame } from "../tea-events.js";
import { gestureEventProblems } from "../gestures-decl.js";
import type { TeaScriptEvent } from "../tea-events.js";
import { TeaUtil } from "../tea-util.js";
import { renderTranscript } from "../transcript.js";
import type { RunMeta } from "../transcript.js";
import type { CanvasSize, Msg, ParamsDecl, ParamValues } from "../../core/tea.js";
import { keyMsg } from "../../core/input-msgs.js";
import { formatArgs } from "../../core/format.js";
import type { FrameSurface } from "../frame-surface.js";
import type { GpuHandle } from "../../device/open.js";
import { NoGpuAdapterError } from "../../scene/errors.js";
import { ScriptedPointer, gestureMsg } from "./pointer.js";
// Type-only: the loader owns LoadedTeaModule (see tea-load.ts for why it
// lives there and not here).
import type { LoadedTeaModule } from "../tea-load.js";
import { preloadImages } from "../../scene/images/preload.js";
import type { PixelsVersion } from "../../scene/nodes.js";
import { decodeHeadless } from "./image-decode.js";
import { htmlLineNote } from "./html-line.js";

const DEFAULT_CANVAS: CanvasSize = { width: 400, height: 300 };

export interface TeaRunOptions {
  module: LoadedTeaModule;
  sketchPath: string;
  outDir: string;
  frames: number;
  seed: number;
  fps: number;
  every: number;
  /** Regions to write as enlarged crops beside every captured frame (`--zoom`). */
  zooms?: readonly Zoom[];
  /** Add a timing summary line to the transcript (`--timing`); the scene renderer adds its counts per captured frame. */
  timing?: boolean;
  /** Every picture through kept tiles, never meshes (`--tiles`), to compare the paths. */
  tiles?: boolean;
  /** Outline debug boxes, controls, clips and placed pictures over each frame (`--outline`). */
  outline?: boolean;
  /** Draw what a click at each integer point would hit over each captured frame, with a line of each name's area (`--hits`). */
  hits?: boolean;
  events: readonly TeaScriptEvent[];
  eventsPath: string | undefined;
  /** Start params other than the declared defaults (checked against the declaration). */
  initialParams?: Readonly<Record<string, number | boolean | string>>;
  /** Scene renderer: device pixels per canvas pixel (`--ratio`, default 1). */
  ratio?: number;
  /** Scene renderer: write each captured frame's scene outline (true), only the first one's ("first"), or none (`--scene`). */
  scene?: boolean | "first";
  /** Scene renderer, tests: open the GPU device another way. Default: the process's one device. */
  openGpu?: () => Promise<GpuHandle | undefined>;
  /** A slow run's progress (`frame 120/700, 30 s`), given every `PROGRESS_EVERY_MS` once the run has taken that long; the CLI writes it to stderr. */
  progress?: (line: string) => void;
}

/** A run reports progress once it has taken this long, and again each time this much longer has passed. */
const PROGRESS_EVERY_MS = 3000;

/** A run is in progress in this process (its guards and console capture are process-wide). */
let running = false;

// A scripted INTERACTION event: everything but snapshot (a forced capture) and
// param (which keeps its own `param:` line). These earn an engagement verdict.
type TeaInputEvent = Exclude<TeaScriptEvent, { type: "snapshot" } | { type: "param" }>;

/** The step running, for the error line: the frame (undefined before frame 0) and init, update, sound, draw or render. */
interface Step {
  frame: number | undefined;
  name: string;
}

class TeaRunner {
  #options: TeaRunOptions;
  #recorder: FrameRecorder;
  #surface: FrameSurface;
  #util: TeaUtil<ParamsDecl>;
  #eventsByFrame: Map<number, TeaScriptEvent[]>;
  /** The params now; the surface reads them live (controls), and a param event replaces them. */
  #state: { params: ParamValues<ParamsDecl> };
  #model: unknown = undefined;
  readonly #pointer = new ScriptedPointer();
  // Per-dispatch engagement accumulator: reset before each interaction fold,
  // read after. TeaUtil.handled pushes here via injected
  // callbacks — the runtime owns it; the capability objects never see it.
  #handledNames: string[] = [];
  #unhandled = new UnhandledFold();
  #activity: ActivityReporter;
  #timer: FrameTimer | undefined;
  #score = new Score();
  #soundLines: SoundLines;
  #step: Step = { frame: undefined, name: "images" };
  /** The decoded images the surface's View draws: empty until `#execute` fills it, before `init`. */
  #images: Map<string, PixelsVersion>;

  constructor(options: TeaRunOptions, a: { recorder: FrameRecorder; state: { params: ParamValues<ParamsDecl> }; surface: FrameSurface; images: Map<string, PixelsVersion> }) {
    this.#options = options;
    this.#images = a.images;
    this.#recorder = a.recorder;
    this.#state = a.state;
    this.#surface = a.surface;
    this.#soundLines = new SoundLines(a.recorder);
    if (options.timing === true) this.#timer = new FrameTimer();
    this.#util = new TeaUtil({
      random: new SeededRandom(options.seed),
      getParams: () => this.#state.params,
      onHandled: (name) => void this.#handledNames.push(name),
      log: (args) => this.#recorder.recordLog({ level: "log", message: formatArgs(args) }),
      text: a.surface.text,
    });
    this.#eventsByFrame = bucketTeaByFrame(options.events);
    this.#activity = new ActivityReporter(options.module.activity, (message) => this.#recorder.recordLog({ level: "warn", message }));
  }

  async run(): Promise<RunResult> {
    let restoreConsole: (() => void) | undefined;
    try {
      // Console output during the run (the sketch's console.log) goes to its transcript.
      restoreConsole = patchConsole(this.#recorder);
      await this.#execute();
      for (const message of this.#unhandled.summary()) this.#recorder.recordLog({ level: "log", message });
      if (this.#timer !== undefined) this.#recorder.recordLog({ level: "log", message: this.#timer.report() });
    } finally {
      restoreConsole?.();
      this.#surface.close();
    }
    return this.#recorder.writeOutput(runMeta(this.#options, this.#surface.adapter));
  }

  async #execute(): Promise<void> {
    try {
      // Every image decodes before `init`; a failure ends the run as an `init` error would.
      for (const [name, version] of (await preloadImages(this.#options.module.images, { decode: decodeHeadless })) ?? []) this.#images.set(name, version);
      this.#step = { frame: undefined, name: "init" };
      this.#model = this.#sketch("init", () => this.#options.module.init(this.#util));
      const start = performance.now();
      let reported = start;
      const { frames, progress } = this.#options;
      for (let frame = 0; frame < frames; frame++) {
        await this.#runFrame(frame);
        const now = performance.now();
        if (progress === undefined || now - reported < PROGRESS_EVERY_MS || frame + 1 === frames) continue;
        reported = now;
        progress(`frame ${frame + 1}/${frames}, ${((now - start) / 1000).toFixed(0)} s`);
      }
      this.#surface.finish();
      this.#soundLines.finish();
      for (const [file, bytes] of soundFiles(this.#score.voices(), { frames: this.#options.frames, fps: this.#options.fps })) {
        this.#recorder.addFile(file, bytes);
      }
    } catch (error) {
      this.#recorder.recordError({ frame: this.#step.frame, step: this.#step.name, error });
    }
  }

  /**
   * Call a sketch function under the guards; its result must not be a
   * Promise. `init`'s, `update`'s and `sound`'s results are frozen, under the
   * guards too, so a getter they run is guarded.
   */
  #sketch<T>(name: "init" | "update" | "sound" | "draw", call: () => T): T {
    return withGuards(() => {
      const result = call();
      assertSync(result, name);
      if (name !== "draw") deepFreeze(result);
      return result;
    });
  }

  async #runFrame(frame: number): Promise<void> {
    this.#recorder.beginFrame(frame);
    this.#step = { frame, name: "update" };
    const events = this.#eventsByFrame.get(frame) ?? [];
    // A quiet move (inside a mousepath) does not make the frame a captured one.
    this.#recorder.markEvents(events.some((e) => !(e.type === "mousemove" && e.quiet === true)));
    for (const event of events) this.#dispatchEvent(event);
    const tick = (): void => void this.#fold({ type: "tick", frame, t: frame / this.#options.fps });
    if (this.#timer === undefined) tick();
    else this.#timer.update(frame, tick);
    this.#step = { frame, name: "sound" };
    const sounded = this.#collectSound(frame);
    this.#step = { frame, name: "draw" };
    const { module } = this.#options;
    const model = this.#model;
    const params = this.#state.params;
    const draw = (): void => this.#surface.draw((v) => this.#sketch("draw", (): unknown => Reflect.apply(module.draw, undefined, [v, model, params])));
    if (this.#timer === undefined) draw();
    else this.#timer.draw(frame, draw);
    // Judged every frame, as a browser would call `draw`; outside the draw timing.
    this.#recorder.recordCostWarnings(this.#surface.sameDrawing({ frame, model, params, sounded }));
    // Every recorded frame's shaders compile, so an error between captures still stops the run.
    this.#step = { frame, name: "render" };
    await this.#surface.prepare();
    // Only captured frames are rendered; `--timing` renders the others too, reading nothing back.
    const captured = this.#recorder.shouldCapture(frame);
    if (!captured && this.#options.timing !== true) return;
    if (!captured) return this.#recorder.recordCostWarnings(await this.#surface.measure(frame));
    this.#recorder.capture(frame, await this.#surface.capture(frame));
  }

  // After frame N's fold: the voices the model holds join the score. Whether any voice was added.
  #collectSound(frame: number): boolean {
    const sound = this.#options.module.sound;
    if (sound === undefined) return false;
    const model = this.#model;
    const params = this.#state.params;
    const { added, dropped } = this.#score.add(this.#sketch("sound", () => sound(model, params)), frame);
    this.#soundLines.record({ frame, added, dropped });
    return added.length > 0;
  }

  // snapshot forces a capture (no fold); param folds and keeps its dedicated
  // `param:` line (a param change is definitionally applied, so it gets no
  // separate verdict); every other event is a scripted INTERACTION and earns an
  // engagement verdict line.
  #dispatchEvent(event: TeaScriptEvent): void {
    switch (event.type) {
      case "snapshot":
        this.#recorder.requestSnapshot(event.label);
        return;
      case "param": {
        this.#state.params = guardParams(this.#options.module.params, { ...this.#state.params, [event.name]: event.value });
        this.#recorder.recordParam({ name: event.name, value: event.value });
        this.#fold({ type: "param", name: event.name, value: event.value });
        this.#recordActivity(false);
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
      case "trigger":
        this.#dispatchInteraction(event);
        return;
      case "html": {
        const { frame: _frame, ...msg } = event;
        const note = htmlLineNote(msg, { placed: this.#surface.htmlNodes(), read: (s) => this.#surface.readMarkdown(s) });
        if (note !== undefined) this.#recorder.recordLog({ level: "log", message: note });
        this.#dispatchInteraction(event);
        return;
      }
    }
  }

  #dispatchInteraction(event: TeaInputEvent): void {
    const msg = this.#toMsg(event);
    this.#handledNames = [];
    const changed = this.#fold(msg);
    const text = verdict({ handled: this.#handledNames, changed });
    const quiet = event.type === "mousemove" && event.quiet === true;
    if (this.#unhandled.show(msg, text)) this.#recorder.recordInput({ event: describeInput(msg), verdict: text, quiet });
    if (this.#handledNames.length > 0) this.#recordActivity(quiet);
  }

  /** The sketch's `activity(model)` after an action, as a transcript line (what a host would receive); `quiet` for a move inside a mousepath. */
  #recordActivity(quiet: boolean): void {
    const model = this.#model;
    const json = withGuards(() => this.#activity.json(model));
    if (json !== undefined) this.#recorder.recordLog({ level: "log", message: `activity ${json}`, quiet });
  }

  #fold(msg: Msg): boolean {
    const model = this.#model;
    const next = this.#sketch("update", () => this.#options.module.update(model, msg, this.#util));
    // A box sketch (no lint) whose update switch omits a Msg case returns
    // undefined here; without this guard the model silently becomes undefined
    // and draw crashes downstream with a confusing error. Fail loud, naming the
    // unhandled msg.type so the author knows which case to add.
    if (next === undefined) throw new UnhandledMsgError({ msgType: msg.type, ...("phase" in msg ? { phase: msg.phase } : {}) });
    // Reference-change is the free engagement signal (freezing keeps the reference).
    const changed = next !== model;
    this.#model = next;
    return changed;
  }

  #toMsg(event: TeaInputEvent): InteractionMsg {
    switch (event.type) {
      case "mousedown":
      case "mouseup":
      case "mousemove":
        // Frame N's events dispatch before frame N's draw, so this is frame N−1's scene (none at frame 0).
        return this.#pointer.msg(event, this.#surface.hitScene());
      case "wheel":
      case "pinch":
        return gestureMsg(event, this.#surface.hitScene());
      case "mouseleave":
        return { type: "pointer", phase: "leave" };
      case "keydown":
      case "keyup":
        return keyMsg(event.type, event.key ?? "");
      case "trigger":
        return { type: "trigger", name: event.name };
      case "html": {
        const { frame: _frame, ...msg } = event;
        return msg;
      }
    }
  }
}

function runMeta(options: TeaRunOptions, adapter: string | undefined): RunMeta {
  const size = options.module.canvas ?? DEFAULT_CANVAS;
  const { sketchPath, seed, fps, frames, eventsPath } = options;
  return { sketchPath, seed, fps, frames, eventsPath, width: size.width, height: size.height, ratio: options.ratio ?? 1, ...(adapter === undefined ? {} : { adapter }) };
}

/** The scene surface; undefined when Dawn finds no GPU adapter. */
async function openSurface(options: TeaRunOptions, a: { recorder: FrameRecorder; getParams: () => ParamValues<ParamsDecl>; images: Map<string, PixelsVersion> }): Promise<FrameSurface | undefined> {
  const { module } = options;
  const size = module.canvas ?? DEFAULT_CANVAS;
  const common = { ...size, host: a.recorder, decl: module.params, getParams: a.getParams, images: a.images, imageNames: Object.keys(module.images ?? {}), outline: options.outline === true, hits: options.hits === true };
  // Loaded only here: the scene surface opens Dawn, a native module (`webgpu`).
  const { openSceneSurface } = await import("../scene/surface.js");
  return openSceneSurface({
    ...common,
    seed: options.seed,
    ratio: options.ratio ?? 1,
    scene: options.scene ?? false,
    timing: options.timing === true, tiles: options.tiles === true,
    ...(options.openGpu === undefined ? {} : { openGpu: options.openGpu }),
  });
}

/** No adapter: write the transcript (its header and the failure line), then throw `NoGpuAdapterError` naming it. */
function noAdapter(options: TeaRunOptions): never {
  const transcriptPath = join(options.outDir, "transcript.md");
  const error = new NoGpuAdapterError({ transcriptPath });
  rmSync(options.outDir, { recursive: true, force: true });
  mkdirSync(options.outDir, { recursive: true });
  writeFileSync(transcriptPath, renderTranscript(runMeta(options, undefined), [{ kind: "error", frame: undefined, step: "setup", text: `${error.name}: ${error.message}`, at: [] }]));
  throw error;
}

/**
 * Run a TEA sketch module through the deterministic fold loop and write out/.
 * A step that throws ends the run: its line is in the transcript and in
 * `RunResult.errors`. Throws for bad options (a starting param the sketch
 * would not show) and, after writing the transcript, `NoGpuAdapterError`.
 */
export async function teaRun(options: TeaRunOptions): Promise<RunResult> {
  if (running) throw new CliError({ detail: "teaRun is already running in this process: a run captures the process's console until it ends, so runs go one at a time (await the first, or use a child process)" });
  running = true;
  try {
    const { module } = options;
    if (!(Number.isFinite(options.fps) && options.fps > 0)) throw new CliError({ detail: `fps must be a positive number (got ${options.fps}): each tick's time is its frame over it` });
    // A gesture the sketch does not declare would reach an update whose type excludes it.
    const [undeclared] = gestureEventProblems(options.events, module.gestures);
    if (undeclared !== undefined) throw undeclared;
    const state = { params: guardParams(module.params, startParams(module.params, options.initialParams ?? {})) };
    const ratio = options.ratio ?? 1;
    const recorder = new FrameRecorder({ outDir: options.outDir, frames: options.frames, every: options.every, ratio, ...(options.zooms === undefined ? {} : { zooms: options.zooms }) });
    const images = new Map<string, PixelsVersion>();
    const surface = await openSurface(options, { recorder, getParams: () => state.params, images });
    if (surface === undefined) noAdapter(options);
    return await new TeaRunner(options, { recorder, state, surface, images }).run();
  } finally {
    running = false;
  }
}
