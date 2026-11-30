// The imperative browser figure API — the `@ianbicking/canvas-loop/browser`
// subpath. `mountSketch(mount, opts)` builds a complete figure (canvas +
// optional transport toolbar + optional declaration-generated param panel)
// inside a host element and returns its teardown, which also carries the
// host's `setParam`/`trigger` (`MountedSketch`); `attachSketch(canvas, opts)`
// is the shared lower layer (runtime, scene surface, input wiring, sleep and
// teardown on a given canvas) that both `mountSketch` and the React
// `<SketchFigure>` delegate to — one implementation of the lifecycle.
//
// Figures draw with WebGPU. The GPU code (`scene/figure.ts`, the renderer) is
// loaded on the first attach, and the device opens asynchronously: the figure
// draws when both are ready (`AttachedSketch.ready`). Without WebGPU a figure
// reports `NoWebGpuError`, without an adapter `NoGpuAdapterError`, through
// `onError`, once.
//
// No React, no @napi-rs/canvas anywhere in this module's import graph (the
// dependency-isolation test enforces it), and NO runtime <style> injection —
// hosts with a strict CSP import the stylesheet instead:
//
//   import "@ianbicking/canvas-loop/browser/figure.css";
import type { CanvasSize, ControlBox } from "../core/tea.js";
import { coerceModule } from "./coerce-module.js";
import { buildControls, ControlOverlay } from "./controls.js";
import { checkParam } from "./param-validate.js";
import type { Runtime, EmittedEvent, ParamOverrides, RuntimeLog } from "./runtime/engine.js";
import type { FigureGpu, SceneFigure, StartedFigure } from "./scene/figure/start.js";
import type { PlaygroundModule } from "./sketch-types.js";
import { buildNotice, buildShell, buildTransport, fitRatio, pixelRatioOf, setDensity, wireInput } from "./canvas-dom.js";
import { noticeWithKeys, watchActed, wireKeys, type KeysHandle } from "./keys/engage.js";
import { parseFigureInputs } from "../headless/gestures-decl.js";
import { preloadImages } from "../scene/images/preload.js";
import { decodeInBrowser } from "./scene/image-decode.js";
import { HtmlLayer } from "./html/layer.js";
import { UnderLayer } from "./stills/layer.js";
import type { StillImage } from "./stills/layer.js";
import { localToday } from "../core/today.js";

export { buildTransport, fillWidth, fitRatio, pixelRatioOf, setDensity, sizeCanvas, wireInput } from "./canvas-dom.js";

// Re-exported so `./browser` consumers can type an `onEvent` handler that reads
// the engagement verdict fields.
export type { EmittedEvent } from "./runtime/engine.js";
export type { FigureGpu, SceneFigure } from "./scene/figure/start.js";
// The errors a host matches on, by class.
export { NoGpuAdapterError, NoWebGpuError, RemovedCallError, SketchMountError } from "../scene/errors.js";
export { coerceModule } from "./coerce-module.js";

// Re-exported here so the public `./browser` subpath keeps exporting it (the
// definition lives in param-validate.ts, shared with Runtime.setParam).
export { sanitizeInitialParams } from "./param-validate.js";

/** Default drawing surface when a sketch declares no `canvas`. */
export const DEFAULT_CANVAS: CanvasSize = { width: 400, height: 300 };

const DEFAULT_SEED = 42;

/** Options for {@link attachSketch} — the runtime-on-a-canvas layer. */
export interface AttachSketchOptions {
  module: PlaygroundModule;
  seed: number;
  /** Start paused (renders frame 0 and waits). */
  paused: boolean;
  /**
   * Partial override of declared param defaults. Validated here (the single
   * enforcement point both `mountSketch` and `<SketchFigure>` share): an unknown
   * name or type-mismatched/non-finite value warns and falls back to the
   * default; an out-of-range number is clamped.
   */
  initialParams?: ParamOverrides;
  /** `u.today`, `"YYYY-MM-DD"` (a bad value fails the start). Default: the viewer's local date when the sketch mounts. */
  today?: string;
  /**
   * Still name → `{ tiles }`, the URL of the tile directory (ending in `/`) the host built of that still:
   * `<tiles><k>/<col>-<row>.webp` (plan:canvas-loop-tiles-phase2.subplan). A frame that places one of them
   * `under: true` shows its tiles beneath a transparent canvas (`.cl-under`). Absent: every still draws live.
   */
  stillImages?: Readonly<Record<string, StillImage>>;
  onFrame: (frame: number) => void;
  /** Streams each recorded input entry as it is dispatched. */
  onEvent?: (entry: EmittedEvent) => void;
  /**
   * Called once if the figure fails: no WebGPU (`NoWebGpuError`), no adapter
   * (`NoGpuAdapterError`), a canvas without a WebGPU context
   * (`SketchMountError`), a frame that throws (a removed call is a
   * `RemovedCallError`), or a GPU fault. The loop stops and the GPU resources
   * are freed. Default: `console.error`.
   */
  onError?: (error: unknown) => void;
  /** After each draw: where `v.control` placed param inputs this frame. */
  onPlace?: (placements: ReadonlyMap<string, ControlBox>) => void;
  /** The log (`v.log`, warnings, replay verdicts), frame-tagged. Default: the console. */
  onLog?: (entry: RuntimeLog) => void;
  /** The device was lost (`message`; the figure redraws when it next comes into view), or `undefined` once it draws again. Default: `console.warn`. */
  onNotice?: (message: string | undefined) => void;
  /** Called once the figure runs, with its handle (test pages, dev tools). */
  inspect?: (figure: SceneFigure) => void;
  /** Where the figure gets its device (tests and dev tools); default the page's shared WebGPU device. */
  gpu?: FigureGpu;
  /** Development (the playground, live pages, dev figures): log a warning when a frame's work passes its budget. Default off: a published figure says nothing. */
  costWarnings?: boolean;
  /**
   * How a figure whose sketch declares `keys` engages: `"press"` (default)
   * when it is pressed, tapped or tabbed to; `"page"` also once at start, for
   * a figure that is the whole page (a live page). See keys/engage.ts.
   */
  engage?: "press" | "page";
}

export interface AttachedSketch {
  /** The runtime, once `ready` resolved; undefined before. */
  readonly runtime: Runtime | undefined;
  /** Resolves with the runtime once the device opened and frame 0 is on screen. Never settles if the figure fails first (see `onError`) or is torn down first. */
  readonly ready: Promise<Runtime>;
  /** Stops the loop, detaches input listeners and frees the GPU resources; before `ready`, releases the device lease. Idempotent. */
  teardown: () => void;
}

/**
 * Start a figure on an existing canvas element: open the GPU device, then
 * build the runtime and the scene surface and wire pointer/key input into it.
 * The caller owns the element and its CSS size; the figure sets its
 * width/height attributes (the backing store) from the width it is shown at,
 * and again whenever that changes.
 */
export function attachSketch(canvas: HTMLCanvasElement, opts: AttachSketchOptions): AttachedSketch {
  const state: { torn: boolean; reported: boolean; started: StartedFigure | undefined; runtime: Runtime | undefined; detachInput: (() => void) | undefined; keys: KeysHandle | undefined; stopBuilding: (() => void) | undefined; layer: HtmlLayer | undefined; under: UnderLayer | undefined } = { torn: false, reported: false, started: undefined, runtime: undefined, detachInput: undefined, keys: undefined, stopBuilding: undefined, layer: undefined, under: undefined };
  // Validated here too: the playground and the React figure reach attachSketch without coerceModule.
  const { keys, gestures, engages } = parseFigureInputs(opts.module.keys, opts.module.gestures);
  // The date the figure opens on, read now: the device can take a while, past midnight.
  const today = opts.today ?? localToday();
  // A page start waits for the device; anything the person does meanwhile cancels it.
  const acted = engages && opts.engage === "page" && typeof document !== "undefined" ? watchActed() : undefined;
  // The host hears one failure; `report` also stops the figure, `inform` leaves it retryable (a device not recreated yet).
  const inform = (error: unknown): void => {
    state.keys?.stopped();
    state.layer?.setInert(true);
    state.under?.hide();
    if (state.reported || state.torn) return;
    state.reported = true;
    if (opts.onError === undefined) console.error("canvas-loop: figure failed", error);
    else opts.onError(error);
  };
  const report = (error: unknown): void => {
    acted?.stop();
    state.started?.fail();
    inform(error);
  };
  let resolveReady: (runtime: Runtime) => void = () => {};
  const ready = new Promise<Runtime>((resolve) => {
    resolveReady = resolve;
  });
  // Read through a function: teardown can run while `run` awaits, which narrowing does not see.
  const torn = (): boolean => state.torn;
  const run = async (): Promise<void> => {
    const { startFigure } = await import("./scene/figure/start.js");
    if (state.torn) return;
    // The images decode before the figure starts, one at a time, each bitmap closed as it is read;
    // a teardown meanwhile starts no further decode and closes the one in flight unread.
    const images = await preloadImages(opts.module.images, { decode: decodeInBrowser, stopped: torn });
    if (images === undefined || torn()) return;
    const size = opts.module.canvas ?? DEFAULT_CANVAS;
    // Frame 0 is drawn at the width the canvas is shown (not laid out yet: the screen density); resizes follow (visibility.ts).
    const shown = canvas.clientWidth;
    setDensity(canvas, { ...size, ratio: fitRatio({ size, shown }) });
    // A canvas whose CSS size came from its width attribute would grow with every resize: keep the width it had.
    if (shown > 0 && canvas.clientWidth !== shown) canvas.style.width = `${shown}px`;
    // The HTML over the canvas (popups, buttons) follows the frame on screen; a lost device makes it inert until recovery.
    const layer = new HtmlLayer(canvas, { size, images: opts.module.images });
    state.layer = layer;
    // A lost device stops the figure's keys; its recovery (no message) starts them again.
    const keysNotice = noticeWithKeys(() => state.keys, opts.onNotice);
    // A still the host has an image of shows beneath the canvas; a lost device hides it until a frame draws again.
    const under = (state.under = UnderLayer.of(canvas, { stills: opts.module.stills, images: opts.stillImages }));
    const onNotice = (message: string | undefined): void => {
      layer.setInert(message !== undefined);
      if (message !== undefined) under?.hide();
      keysNotice(message);
    };
    const started = await startFigure(canvas, {
      opts: { ...opts, today, size, ratio: pixelRatioOf(canvas), images, onNotice, onHtml: (html) => layer.sync(html), ...(under === undefined ? {} : { under: { images: under.names, submitted: (u) => under.submitted(u) } }) },
      report,
      inform,
      torn,
      building: (stop) => {
        state.stopBuilding = stop;
      },
    });
    state.stopBuilding = undefined;
    if (started === undefined) return;
    // Torn down while it started (a callback during frame 0, or before this continuation ran).
    if (torn()) {
      started.teardown();
      return;
    }
    state.started = started;
    const { runtime } = started.figure;
    // Input after the runtime exists; a throw here undoes the figure.
    try {
      state.detachInput = wireInput(canvas, runtime);
      layer.bind(runtime);
      state.keys = wireKeys(canvas, { runtime, keys, gestures, engage: opts.engage ?? "press", actedBefore: acted?.acted() === true, html: layer });
      acted?.stop();
    } catch (error) {
      state.detachInput?.();
      started.teardown();
      state.started = undefined;
      throw error;
    }
    // The handle first: a device lost during frame 0 is retried through it (the notice's click).
    opts.inspect?.(started.figure);
    await started.figure.surface.drawn;
    // `drawn` resolves on a frame on screen, or on failure or teardown.
    const ended = started.figure.surface.state;
    if (torn() || ended === "failed" || ended === "destroyed") return;
    state.runtime = runtime;
    // Set beside the input wiring above, before the first frame.
    state.keys.running();
    resolveReady(runtime);
  };
  run().catch(report);
  return {
    get runtime(): Runtime | undefined {
      return state.runtime;
    },
    ready,
    teardown: () => {
      if (state.torn) return;
      state.torn = true;
      state.detachInput?.();
      acted?.stop();
      state.keys?.teardown();
      state.stopBuilding?.();
      state.started?.teardown();
      state.layer?.remove();
      state.under?.remove();
      state.runtime = undefined;
    },
  };
}

/** Options for {@link mountSketch}. */
export interface MountSketchOptions {
  /**
   * The TEA sketch module: an object with `init`/`update`/`draw` (+ optional
   * `params`, `canvas`). Untrusted — validated against the TEA contract; an
   * invalid value throws a typed error (CliError from the shared validator,
   * SketchMountError for a non-object).
   */
  module: unknown;
  /** PRNG seed. Default 42. */
  seed?: number;
  /** `u.today`, `"YYYY-MM-DD"`, fixed for the figure's life. Default: the viewer's local date when the sketch mounts. */
  today?: string;
  /** Still name → its tile directory, shown beneath the canvas (`AttachSketchOptions.stillImages`). Default none: stills draw live. */
  stillImages?: Readonly<Record<string, StillImage>>;
  /** Start the rAF loop immediately. Default true; false renders a paused frame 0. */
  autoplay?: boolean;
  /** Development: log cost warnings (`AttachSketchOptions.costWarnings`). Default off. */
  costWarnings?: boolean;
  /** Show the declaration-generated param panel. Default: true iff the module declares params. */
  panel?: boolean;
  /** Show the play/pause + restart toolbar. Default false — embeds are frameless. */
  transport?: boolean;
  /** How a figure with `keys` engages (`AttachSketchOptions.engage`). Default `"press"`; a page that is the figure passes `"page"`. */
  engage?: "press" | "page";
  /**
   * Partial override of declared param defaults. Validated against the
   * module's declaration: an unknown name or a type-mismatched value warns
   * (console.warn) and is ignored, falling back to the declared default.
   */
  initialParams?: ParamOverrides;
  /** Reports the applied param values after each change (host persistence hook). */
  onParamsChange?: (values: ParamOverrides) => void;
  /** Streams each recorded input entry (the events-file line). */
  onEvent?: (entry: EmittedEvent) => void;
  /** Called once if the figure fails (see `AttachSketchOptions.onError`). Default: `console.error`. */
  onError?: (error: unknown) => void;
  /** Called once the figure runs, with its handle (test pages, dev tools). */
  inspect?: (figure: SceneFigure) => void;
  /** Where the figure gets its device (tests and dev tools); default the page's shared WebGPU device. */
  gpu?: FigureGpu;
}

/**
 * What {@link mountSketch} returns: the teardown, callable as before, with the
 * host's controls on it. The page pushes values in with `setParam`/`trigger`
 * and hears them out through `onParamsChange`.
 */
export interface MountedSketch {
  /** Same as `dispose()`. */
  (): void;
  /**
   * Set a param from the host page, as a panel edit does: it counts as a user
   * gesture (unlocks sound), and an unknown name or a mismatched value warns
   * and is ignored; an out-of-range number is clamped. Applies on the next
   * frame, then `onParamsChange` reports it and the panel shows it. A call
   * before the figure runs waits and applies when it starts.
   */
  setParam: (name: string, value: number | boolean | string) => void;
  /** Fire a declared trigger param from the host page (a user gesture, like the panel's button). An undeclared name warns and is ignored. */
  trigger: (name: string) => void;
  /** Stop the loop, free the GPU resources, detach listeners and remove everything the figure added. Idempotent; later calls do nothing. */
  dispose: () => void;
}

/**
 * Mount a complete figure into a host element; returns a {@link MountedSketch}:
 * a teardown function that also carries `setParam`, `trigger` and `dispose`.
 * A bad module throws; failures after that go to `onError` once. The panel and
 * transport appear once the figure runs.
 */
export function mountSketch(mount: HTMLElement, opts: MountSketchOptions): MountedSketch {
  const module = coerceModule(opts.module);
  const decl = module.params ?? {};
  const size = module.canvas ?? DEFAULT_CANVAS;
  const shell = buildShell(size);
  // Over-canvas inputs. The first draw runs before `ready`, so the latest placements are kept and synced after.
  let placed: ReadonlyMap<string, ControlBox> = new Map();
  let excluded: ReadonlySet<string> = new Set();
  let renderPanel = (): void => {};
  let figure: SceneFigure | undefined;
  // Host calls made before the figure runs, applied once it does.
  let waiting: (() => void)[] | undefined = [];
  // Accepted host `setParam` names not applied yet; once one applies, a panel showing it is rebuilt.
  const hostPending = new Set<string>();
  let panelStale = false;
  // A control's change is a user gesture: it may unlock sound (iOS needs one).
  const onParam = (name: string, value: number | boolean | string): void => {
    attached.runtime?.enableSound();
    attached.runtime?.setParam(name, value);
  };
  const onTrigger = (name: string): void => {
    attached.runtime?.enableSound();
    attached.runtime?.trigger(name);
  };
  const overlay = new ControlOverlay({
    stage: shell.stage,
    size,
    decl,
    handlers: { onParam, onTrigger },
    onShownChange: (names) => {
      excluded = names;
      renderPanel();
    },
  });
  const notice = buildNotice(shell.stage, () => void figure?.setOnScreen(true));
  mount.append(shell.container);
  const attached = attachSketch(shell.canvas, {
    module,
    seed: opts.seed ?? DEFAULT_SEED,
    paused: !(opts.autoplay ?? true),
    ...(opts.initialParams === undefined ? {} : { initialParams: opts.initialParams }),
    ...(opts.today === undefined ? {} : { today: opts.today }),
    ...(opts.stillImages === undefined ? {} : { stillImages: opts.stillImages }),
    ...(opts.onError === undefined ? {} : { onError: opts.onError }),
    ...(opts.gpu === undefined ? {} : { gpu: opts.gpu }),
    ...(opts.costWarnings === true ? { costWarnings: true } : {}),
    ...(opts.engage === undefined ? {} : { engage: opts.engage }),
    onNotice: notice,
    inspect: (f) => {
      figure = f;
      opts.inspect?.(f);
    },
    onFrame: (frame) => {
      shell.frameLabel.textContent = `frame ${frame}`;
    },
    onPlace: (placements) => {
      placed = placements;
      const rt = attached.runtime;
      if (rt !== undefined) overlay.sync(placements, rt.paramValues());
    },
    onEvent: (entry) => {
      opts.onEvent?.(entry);
      const rt = attached.runtime;
      if (entry.type !== "param" || rt === undefined) return;
      opts.onParamsChange?.(rt.paramValues());
      if (!hostPending.delete(entry.name) || decl[entry.name]?.panel === false || excluded.has(entry.name) || panelStale) return;
      // After the frame's whole input batch, so several host writes in one frame show the last.
      panelStale = true;
      queueMicrotask(() => {
        panelStale = false;
        renderPanel();
      });
    },
  });
  const panelHost = document.createElement("div");
  let torn = false;
  attached.ready
    .then((rt) => {
      if (torn) return;
      const showPanel = opts.panel ?? Object.keys(decl).length > 0;
      // No panel shown: nothing to rebuild when a param changes.
      renderPanel = showPanel ? (): void => panelHost.replaceChildren(buildControls({ decl, values: rt.paramValues(), onParam, onTrigger, classPrefix: "cl-", exclude: excluded })) : (): void => {};
      // A restart resets the params: the host hears the reset values, as it hears any change.
      const restarted = (): void => {
        // The restart dropped any host write still waiting for a frame.
        hostPending.clear();
        renderPanel();
        opts.onParamsChange?.(rt.paramValues());
      };
      if (opts.transport ?? false) shell.container.append(buildTransport({ runtime: rt, frameLabel: shell.frameLabel, renderPanel: restarted }));
      if (showPanel) {
        renderPanel();
        shell.container.append(panelHost);
      }
      // After insertion, so the stage has its shown width for scaling input text.
      overlay.sync(placed, rt.paramValues());
      const queued = waiting ?? [];
      waiting = undefined;
      for (const call of queued) call();
    })
    .catch((error: unknown) => {
      // Building the panel failed: the figure stops, and the host hears it once.
      attached.teardown();
      if (opts.onError === undefined) console.error("canvas-loop: figure failed", error);
      else opts.onError(error);
    });
  const dispose = (): void => {
    if (torn) return;
    torn = true;
    waiting = undefined;
    attached.teardown();
    overlay.remove();
    shell.container.remove();
  };
  // Host calls go through the panel's own path. Sound unlocks now, inside the caller's gesture, once
  // the figure has its runtime (after the GPU opens); the input waits until the figure runs.
  const unlock = (): void => (attached.runtime ?? figure?.runtime)?.enableSound();
  const whenRunning = (call: () => void): void => {
    if (waiting === undefined) call();
    else waiting.push(call);
  };
  const setParam = (name: string, value: number | boolean | string): void => {
    if (torn) return;
    unlock();
    const param = Object.hasOwn(decl, name) ? decl[name] : undefined;
    // A whole-number step refuses an off-step value, as the panel's typed field does.
    if (param?.type === "number" && param.step !== undefined && Number.isInteger(param.step) && typeof value === "number" && !Number.isInteger((value - param.min) / param.step)) {
      console.warn(`canvas-loop: ignoring param "${name}" — ${value} is off its step ${param.step}`);
      return;
    }
    if (param !== undefined && checkParam(param, value).ok) hostPending.add(name);
    whenRunning(() => attached.runtime?.setParam(name, value));
  };
  const trigger = (name: string): void => {
    if (torn) return;
    unlock();
    if (!Object.hasOwn(decl, name) || decl[name]?.type !== "trigger") {
      console.warn(`canvas-loop: ignoring trigger "${name}" — the sketch declares no such trigger param`);
      return;
    }
    whenRunning(() => attached.runtime?.trigger(name));
  };
  return Object.assign(() => dispose(), { setParam, trigger, dispose });
}
