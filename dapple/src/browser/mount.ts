import { clockSettings, type ClockOptions } from "./runtime/live-clock.js";
import { present, presentationOptions } from "./presentation.js";
import { mountHandle, type MountHandle } from "./mount-handle.js";
// The imperative browser figure API — the `@ianb/dapple/browser`
// subpath. `mountFigure(mount, opts)` builds a complete figure (canvas +
// optional transport toolbar + optional declaration-generated param panel)
// inside a host element and returns its teardown, which also carries the
// host's `setParam`/`press` (`MountHandle`); `attachFigure(canvas, opts)`
// is the shared lower layer (runtime, scene surface, input wiring, sleep and
// teardown on a given canvas) that both `mountFigure` and the React
// `<DappleFigure>` delegate to — one implementation of the lifecycle.
//
// Figures draw with SVG or WebGPU. The GPU code (`scene/figure.ts`, the renderer) is
// loaded on the first attach, and the device opens asynchronously: the figure
// draws when both are ready (`FigureAttachment.ready`). Without WebGPU a GPU figure
// reports `NoWebGpuError`, without an adapter `NoGpuAdapterError`, through
// `onError`, once.
//
// No React, no @napi-rs/canvas anywhere in this module's import graph (the
// dependency-isolation test enforces it), and NO runtime <style> injection —
// hosts with a strict CSP import the stylesheet instead:
//
//   import "@ianb/dapple/browser/figure.css";
import type { ControlBox, Wake } from "../core/tea.js";
import { coerceModule } from "./coerce-module.js";
import { buildControls, ControlOverlay } from "./controls/overlay.js";
import { checkParam } from "./param-validate.js";
import type { Runtime, EmittedEvent, ParamOverrides, RuntimeLog } from "./runtime/engine.js";
import type { FigureGpu, SceneFigure, StartedFigure } from "./scene/figure/start.js";
import type { FigurePresentation, PlaygroundModule } from "./sketch-types.js";
import { startsPaused, setupTransport } from "./soundtrack-controls.js";
import { buildNotice, buildShell, fitRatio, pixelRatioOf, setDensity, wireInput } from "./canvas-dom.js";
import { noticeWithKeys, watchActed, wireKeys, type KeysHandle } from "./keys/engage.js";
import { runtimeModule } from "../headless/tea-load.js";
import { declaresGesture } from "../headless/gestures-decl.js";
import { preloadImages } from "../scene/images/preload.js";
import { decodeInBrowser } from "./scene/image-decode.js";
import { HtmlLayer } from "./html/layer.js";
import { atMoment, type MomentOptions } from "./moment-start.js";
import { mountSize, startSize } from "./mount-size.js";

export type { FigureRecording, MomentOptions, MomentRecipe } from "./moment-start.js";

export { buildTransport, fillWidth, fitRatio, pixelRatioOf, setDensity, sizeCanvas, wireInput } from "./canvas-dom.js";

// Re-exported so `./browser` consumers can type an `onEvent` handler that reads
// the engagement verdict fields.
export type { EmittedEvent } from "./runtime/engine.js";
export type { FigureGpu, SceneFigure } from "./scene/figure/start.js";
// The errors a host matches on, by class.
export { NoGpuAdapterError, NoWebGpuError, SketchMountError } from "../scene/errors.js";
export { coerceModule } from "./coerce-module.js";

// Re-exported here so the public `./browser` subpath keeps exporting it (the
// definition lives in param-validate.ts, shared with Runtime.setParam).
export { sanitizeInitialParams } from "./param-validate.js";

/** Default logical size when a figure declares no `size`. */
export { DEFAULT_SIZE, defaultParams, figureSize, type FigureSize } from "../core/figure-size.js";

const DEFAULT_SEED = 42;

/** Options for {@link attachFigure} on an existing canvas. */
export interface AttachFigureOptions extends ClockOptions, MomentOptions {
  manifest?: FigurePresentation;
  reducedMotion?: boolean;
  onWakeChange?: (wake: Wake) => void;
  module: PlaygroundModule;
  seed: number;
  /** Start paused (renders the starting image and waits). */
  paused: boolean;
  /**
   * Partial override of declared param defaults. Validated here (the single
   * enforcement point both `mountFigure` and `<DappleFigure>` share): an unknown
   * name or type-mismatched/non-finite value warns and falls back to the
   * default; an out-of-range number is clamped.
   */
  initialParams?: ParamOverrides;
  /** Completed count after a batch of ticks, or zero on restart. */
  onCompletedTicks: (completedTicks: number) => void;
  /** Streams each recorded input entry as it is dispatched. */
  onEvent?: (entry: EmittedEvent) => void;
  /**
   * Called once if the figure fails: no WebGPU (`NoWebGpuError`), no adapter
   * (`NoGpuAdapterError`), a canvas without a WebGPU context
   * (`SketchMountError`), a frame that throws, or a GPU fault. The loop stops and the GPU resources
   * are freed. Default: `console.error`.
   */
  onError?: (error: unknown) => void;
  /** After each draw: where `d.control` placed param inputs this frame. */
  onPlace?: (placements: ReadonlyMap<string, ControlBox>) => void;
  /** The log (`d.log`, warnings, replay verdicts), tick-tagged. Default: the console. */
  onLog?: (entry: RuntimeLog) => void;
  /** The device was lost (`message`; the figure redraws when it next comes into view), or `undefined` once it draws again. Default: `console.warn`. */
  onNotice?: (message: string | undefined) => void;
  /** Called once the figure runs, with its handle (test pages, dev tools). */
  inspect?: (figure: SceneFigure) => void;
  /** Where the figure gets its device (tests and dev tools); default the page's shared WebGPU device. */
  gpu?: FigureGpu;
  /** Development (the playground, live pages, dev figures): log a warning when a frame's work passes its budget. Default off: a published figure says nothing. */
  costWarnings?: boolean;
  /** Collect per-key costs for a reader that drains figure.surface.symbolCosts() regularly. */
  collectSymbolCosts?: boolean;
  /** What draws: the GPU (default), or live SVG over the canvas (a prototype, history/2026-12-12-svg-plan.md stage 3). */
  renderer?: "gpu" | "svg";
  /**
   * How a figure that declares `keys` engages: `"press"` (default)
   * when it is pressed, tapped or tabbed to; `"page"` also once at start, for
   * a figure that is the whole page (a live page). See keys/engage.ts.
   */
  engage?: "press" | "page";
}

export interface FigureAttachment {
  /** The runtime, once `ready` resolved; undefined before. */
  readonly runtime: Runtime | undefined;
  /** Resolves with the runtime once the device opened and the starting image is on screen. Never settles if the figure fails first (see `onError`) or is torn down first. */
  readonly ready: Promise<Runtime>;
  /** Stops the loop, detaches input listeners and frees the GPU resources; before `ready`, releases the device lease. Idempotent. */
  teardown: () => void;
}

/**
 * Start a figure on an existing canvas element: open the GPU device, then
 * build the runtime and the drawing surface and wire pointer/key input into it.
 * The caller owns the element and its CSS size; the figure sets its
 * width/height attributes (the backing store) from the width it is shown at,
 * and again whenever that changes.
 */
export function attachFigure(canvas: HTMLCanvasElement, given: AttachFigureOptions): FigureAttachment {
  const state: { torn: boolean; reported: boolean; started: StartedFigure | undefined; runtime: Runtime | undefined; detachInput: (() => void) | undefined; keys: KeysHandle | undefined; stopBuilding: (() => void) | undefined; layer: HtmlLayer | undefined } = { torn: false, reported: false, started: undefined, runtime: undefined, detachInput: undefined, keys: undefined, stopBuilding: undefined, layer: undefined };
  // Validated here too: the playground and the React figure reach attachFigure without coerceModule.
  const module = runtimeModule(given.module);
  const opts = atMoment({ ...module, size: module.size }, given);
  const { renderer, restore } = present(canvas, opts);
  const { keys, gestures } = module;
  const engages = keys !== undefined || declaresGesture(gestures, "wheel");
  // The date the figure opens on, read now: the device can take a while, past midnight.
  const opened = opts.opened ?? Date.now();
  // A page start waits for the device; anything the person does meanwhile cancels it.
  const acted = engages && opts.engage === "page" && typeof document !== "undefined" ? watchActed() : undefined;
  // The host hears one failure; `report` also stops the figure, `inform` leaves it retryable (a device not recreated yet).
  const inform = (error: unknown): void => {
    state.keys?.stopped();
    state.layer?.setInert(true);
    if (state.reported || state.torn) return;
    state.reported = true;
    if (opts.onError === undefined) console.error("dapple: figure failed", error);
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
    const size = startSize(module, opts.initialParams); // Read once: a later param change does not resize.
    // Starting image is drawn at the width the canvas is shown (not laid out yet: the screen density); resizes follow (visibility.ts).
    const shown = canvas.clientWidth;
    setDensity(canvas, { ...size, ratio: fitRatio({ size, shown }) });
    // A canvas whose CSS size came from its width attribute would grow with every resize: keep the width it had.
    if (shown > 0 && canvas.clientWidth !== shown) canvas.style.width = `${shown}px`;
    // The HTML over the canvas (popups, buttons) follows the frame on screen; a lost device makes it inert until recovery.
    const layer = new HtmlLayer(canvas, { size, images: opts.module.images });
    state.layer = layer;
    // A lost device stops the figure's keys; its recovery (no message) starts them again.
    const keysNotice = noticeWithKeys(() => state.keys, opts.onNotice);
    const onNotice = (message: string | undefined): void => {
      layer.setInert(message !== undefined);
      keysNotice(message);
    };
    const started = await startFigure(canvas, {
      opts: { ...opts, ...(renderer && { renderer }), module, opened, size, ratio: pixelRatioOf(canvas), images, onNotice, onHtml: (html) => layer.sync(html) },
      report,
      inform,
      torn,
      building: (stop) => {
        state.stopBuilding = stop;
      },
    });
    state.stopBuilding = undefined;
    if (started === undefined) return;
    // Torn down while it started (a callback during the initial draw, or before this continuation ran).
    if (torn()) {
      started.teardown();
      return;
    }
    state.started = started;
    const { runtime } = started.figure;
    // Input after the runtime exists; a throw here undoes the figure.
    try {
      state.detachInput = wireInput(canvas, { runtime, accepts: module.accepts, sound: !!module.sound });
      layer.bind(runtime);
      state.keys = wireKeys(canvas, { runtime, keys, gestures, engage: opts.engage ?? "press", actedBefore: acted?.acted() === true, html: layer });
      acted?.stop();
    } catch (error) {
      state.detachInput?.();
      started.teardown();
      state.started = undefined;
      throw error;
    }
    // The handle first: a device lost during the initial draw is retried through it (the notice's click).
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
      restore();
      state.stopBuilding?.();
      state.started?.teardown();
      state.layer?.remove();
      state.runtime = undefined;
    },
  };
}

/** Options for {@link mountFigure}. */
export interface MountFigureOptions extends ClockOptions, MomentOptions, Pick<AttachFigureOptions, "manifest" | "reducedMotion" | "onWakeChange" | "renderer" | "costWarnings" | "collectSymbolCosts" | "inspect" | "gpu"> {
  /**
   * A figure exports `draw`, `init` for a model and `update` for messages.
   * The shared loader validates the module against the TEA contract. An
   * invalid value throws a typed error (CliError from the shared validator,
   * SketchMountError for a non-object).
   */
  module: unknown;
  /** PRNG seed. Default 42. */
  seed?: number;
  /** Start the rAF loop immediately. Default true; false renders a paused starting image. With `moment`, default false: the figure waits at the moment. */
  autoplay?: boolean;
  /** Show the declaration-generated param panel. Default: true iff the module declares params. */
  panel?: boolean;
  /** Show the play/pause + restart toolbar. Default false — embeds are frameless. */
  transport?: boolean;
  /** How a figure with `keys` engages (`AttachFigureOptions.engage`). Default `"press"`; a page that is the figure passes `"page"`. */
  engage?: "press" | "page";
  /**
   * Partial override of declared param defaults. Validated against the
   * module's declaration: an unknown name or a type-mismatched value warns
   * (console.warn) and is ignored, falling back to the declared default.
   */
  initialParams?: ParamOverrides;
  /** Reports the applied param values after each change (host persistence hook). */
  onParamsChange?: (values: ParamOverrides) => void;
  /** Streams each recorded input entry (the inputs-file line). */
  onEvent?: (entry: EmittedEvent) => void;
  /** Called once if the figure fails (see `AttachFigureOptions.onError`). Default: `console.error`. */
  onError?: (error: unknown) => void;
}

/**
 * What {@link mountFigure} returns: the teardown, callable as before, with the
 * host's controls on it. The page pushes values in with `setParam`/`press`
 * and hears them out through `onParamsChange`.
 */
export type { FigurePlace, MountHandle } from "./mount-handle.js";

/**
 * Mount a complete figure into a host element; returns a {@link MountHandle}:
 * a teardown function that also carries `setParam`, `press` and `dispose`.
 * A bad module throws; failures after that go to `onError` once. The panel and
 * transport appear once the figure runs.
 */
export function mountFigure(mount: HTMLElement, opts: MountFigureOptions): MountHandle {
  const module = coerceModule(opts.module);
  const decl = module.params ?? {};
  const size = mountSize({ ...runtimeModule(module), size: module.size }, opts);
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
  const onPress = (name: string): void => {
    attached.runtime?.enableSound();
    attached.runtime?.press(name);
  };
  const overlay = new ControlOverlay({
    stage: shell.stage,
    size,
    decl,
    handlers: { onParam, onPress },
    onShownChange: (names) => {
      excluded = names;
      renderPanel();
    },
  });
  const notice = buildNotice(shell.stage, () => void figure?.setOnScreen(true));
  // A figure started at a moment waits there unless asked to play on.
  const paused = startsPaused(opts, module.accepts?.time);
  const attached = attachFigure(shell.canvas, {
    module,
    seed: opts.seed ?? DEFAULT_SEED,
    paused,
    ...(opts.moment === undefined ? {} : { moment: opts.moment, momentInputs: opts.momentInputs }),
    ...presentationOptions(opts),
    ...(opts.initialParams === undefined ? {} : { initialParams: opts.initialParams }),
    ...clockSettings(opts),
    ...(opts.onError === undefined ? {} : { onError: opts.onError }),
    ...(opts.gpu === undefined ? {} : { gpu: opts.gpu }),
    collectSymbolCosts: opts.collectSymbolCosts === true,
    ...(opts.costWarnings === true ? { costWarnings: true } : {}),
    ...(opts.engage === undefined ? {} : { engage: opts.engage }),
    onNotice: notice,
    inspect: (f) => {
      figure = f;
      opts.inspect?.(f);
    },
    onCompletedTicks: (ticks) => { if (!opts.manifest?.presentation?.soundtrack) shell.tickLabel.textContent = `completed ticks: ${ticks}`; },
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
      if (!(hostPending.delete(entry.name) || entry.replayed === true) || decl[entry.name]?.panel === false || excluded.has(entry.name) || panelStale) return;
      // After the frame's whole input batch, so several host writes in one frame show the last.
      panelStale = true;
      queueMicrotask(() => {
        panelStale = false;
        renderPanel();
      });
    },
  });
  // A restart or a seek replaces the params and drops any host write still waiting for a frame: the panel and the host hear the values, as they hear any change.
  const refreshed = (): void => {
    hostPending.clear();
    renderPanel();
    if (attached.runtime !== undefined) opts.onParamsChange?.(attached.runtime.paramValues());
  };
  // In the page only once the figure is one the mount can start (a bad moment throws above, and leaves nothing behind).
  mount.append(shell.container);
  const panelHost = document.createElement("div");
  let torn = false;
  attached.ready
    .then((rt) => {
      if (torn) return;
      const showPanel = opts.panel ?? opts.manifest?.presentation?.panel ?? Object.keys(decl).length > 0;
      // No panel shown: nothing to rebuild when a param changes.
      renderPanel = showPanel ? (): void => panelHost.replaceChildren(buildControls({ decl, values: rt.paramValues(), onParam, onPress, classPrefix: "dapple-", exclude: excluded })) : (): void => {};
      setupTransport(opts, { runtime: rt, container: shell.container, tickLabel: shell.tickLabel, renderPanel: refreshed });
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
      if (opts.onError === undefined) console.error("dapple: figure failed", error);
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
      console.warn(`dapple: ignoring param "${name}" — ${value} is off its step ${param.step} (docs/embed-html.md#controls-from-the-page)`);
      return;
    }
    if (param !== undefined && checkParam(param, value).ok) hostPending.add(name);
    whenRunning(() => attached.runtime?.setParam(name, value));
  };
  const press = (name: string): void => {
    if (torn) return;
    unlock();
    if (!Object.hasOwn(decl, name) || decl[name]?.type !== "button") {
      console.warn(`dapple: ignoring button "${name}" — the figure declares no such button param (docs/embed-html.md#controls-from-the-page)`);
      return;
    }
    whenRunning(() => attached.runtime?.press(name));
  };
  return mountHandle({ setParam, press, dispose }, { accepts: module.accepts, canvas: shell.canvas, runtime: () => attached.runtime, startsPaused: paused, unlock, refreshed, whenRunning: (call) => whenRunning(() => attached.runtime && !torn && call(attached.runtime)) });
}
