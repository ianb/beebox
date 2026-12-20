import { clockSettings } from "../../../browser/runtime/live-clock.js";
import { presentationOptions } from "../../../browser/presentation.js";
import type { AttachFigureOptions } from "../../../browser/mount.js";
// <DappleFigure> — the browser TEA runner as a React component. This file is
// mounting + prop plumbing + lifecycle ONLY; the runtime lifecycle (GPU device,
// runtime, input wiring, teardown) is delegated to `attachFigure`
// (src/browser/mount.ts), the same implementation the imperative `mountFigure`
// uses. The device opens asynchronously: until `ready`, the toolbar and the
// param controls are disabled, and the latest controlled params and play state
// are applied when the runtime arrives. SSR-safe by
// construction: no window/document/canvas is touched at module scope or
// during render. `useSyncExternalStore` reports client-vs-server so the
// server (and the first hydration pass) renders a plain placeholder div; the
// runtime is created in an effect, only on the client.
//
// Styling: consumers import the shared stylesheet (no runtime <style>
// injection — strict-CSP hosts would block it):
//
//   import "@ianb/dapple/browser/figure.css";
//
// Params are initializable / watchable / persistable, optionally:
//   • Uncontrolled — `initialParams` overrides declaration defaults; state lives
//     inside; `onParamsChange` reports each applied change (for host persistence).
//   • Controlled — `params` + `onParamsChange`: the host owns the values.
//     Host-injected changes dispatch through the normal `param` msg path (the
//     params effect calls `runtime.setParam`), never by poking model state.
//   • `onEvent` streams every recorded `{tick, type, …}` entry — watching
//     generalizes past params, since every input is already a logged msg.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { JSX, RefObject } from "react";
import type { ControlBox } from "../../../core/tea.js";
import { ControlOverlay } from "../../../browser/controls/overlay.js";
import type { EmittedEvent } from "../../../browser/runtime/engine-types.js";
import { asPlaygroundModule, type PlaygroundModule } from "../../../browser/sketch-types.js";
import type { Runtime } from "../../../browser/runtime/engine.js";
import { runtimeModule } from "../../../headless/tea-load.js";
import type { CanvasSize, ParamsDecl } from "../../../core/tea.js";
import { attachFigure } from "../../../browser/mount.js";
import { startSize } from "../../../browser/mount-size.js";
import type { FigureGpu } from "../../../browser/scene/figure/start.js";
import { ParamControls } from "./ParamControls.js";
import { RecorderPanel } from "./RecorderPanel.js";
import type { ParamRecord } from "../figure-internals.js";
import { displaySize, recorderJson, resolveValues } from "../figure-internals.js";

export type { ParamRecord } from "../figure-internals.js";

// A figure's functions can require narrower arguments than the host's
// opaque model, messages and tools. The runtime supplies them after validation.
type FigureModule = Pick<PlaygroundModule, "accepts" | "images"> & {
  draw: (...args: never[]) => unknown;
  size?: CanvasSize | ((...args: never[]) => CanvasSize);
} & {
  [K in "init" | "update" | "summary" | "sound" | "wake"]?: (...args: never[]) => ReturnType<NonNullable<PlaygroundModule[K]>>;
};

export interface DappleFigureProps extends Pick<AttachFigureOptions, "renderer" | "manifest" | "reducedMotion" | "onWakeChange"> {
  /**
   * The figure restarts when a reference changes (`init`, `update`, `draw`,
   * `accepts`, `summary`, `sound`, `images` or `wake`), or when
   * the logical width or height changes. An inline module wrapper is fine.
   * Keep the exports themselves stable across parent renders. A `size`
   * function is read with the starting params when the figure mounts for a
   * new module or seed; a later param change does not resize it.
   */
  module: FigureModule;
  /** PRNG seed; changing it re-runs the figure from starting image. Default 42. */
  seed?: number;
  /** Pin to UTC midnight, used alone. By default the clock runs live in the viewer's zone. */
  today?: string;
  clock?: string;
  zone?: string;
  /** Start the rAF loop immediately. Default true; false renders a paused starting image. */
  autoplay?: boolean;
  /** Show the generated param panel (+ a play/pause + restart toolbar). Default true. */
  showControls?: boolean;
  /** Show the live recorded-inputs viewer. Default false. */
  showRecorder?: boolean;
  /** Display height in CSS px; the canvas scales to fit (aspect preserved). Without `height` or `scale`, the canvas fills its host's width. */
  height?: number;
  /** Display scale multiplier over the intrinsic logical size (wins over `height`). */
  scale?: number;
  /** UNCONTROLLED: partial overrides of declaration defaults for the initial run. */
  initialParams?: ParamRecord;
  /** CONTROLLED: the host-owned param values. Changes dispatch through the msg path. */
  params?: ParamRecord;
  /** Reports the applied param values after a change (host persistence hook). */
  onParamsChange?: (values: ParamRecord) => void;
  /** Streams each recorded input entry as it is dispatched (the inputs-file line). */
  onEvent?: (entry: EmittedEvent) => void;
  /** Tests and dev tools; default the page's shared WebGPU device. */
  gpu?: FigureGpu;
}

const DEFAULT_SEED = 42;

interface LatestProps {
  onWakeChange: DappleFigureProps["onWakeChange"];
  controlled: boolean;
  params: ParamRecord | undefined;
  initialParams: ParamRecord | undefined;
  playing: boolean;
  seed: number;
  showRecorder: boolean;
  onEvent: ((entry: EmittedEvent) => void) | undefined;
  onParamsChange: ((values: ParamRecord) => void) | undefined;
  gpu: FigureGpu | undefined;
}

// A no-op external store whose server snapshot is false and client snapshot true
// — the sanctioned React way to branch on "am I hydrated yet" without a
// set-state-in-effect. Module-scope constants keep the store reference stable.
const subscribeNoop = (): (() => void) => () => {};
const clientSnapshot = (): boolean => true;
const serverSnapshot = (): boolean => false;

/** The play/pause + restart toolbar with its completed tick count. */
function FigureToolbar(props: { completedTicks: number; playing: boolean; disabled: boolean; onToggle: () => void; onRestart: () => void }): JSX.Element {
  return (
    <div className="dapple-toolbar">
      <span className="dapple-ticks">completed ticks: {props.completedTicks}</span>
      <button type="button" className="dapple-btn" disabled={props.disabled} onClick={props.onToggle}>
        {props.playing ? "Pause" : "Play"}
      </button>
      <button type="button" className="dapple-btn" disabled={props.disabled} onClick={props.onRestart}>
        Restart
      </button>
    </div>
  );
}

/** The module attachFigure runs, rebuilt from the figure's stable sub-identities. */
function sketchModule(m: { accepts: PlaygroundModule["accepts"]; init: PlaygroundModule["init"]; update: PlaygroundModule["update"]; draw: PlaygroundModule["draw"]; summary: PlaygroundModule["summary"]; wake: PlaygroundModule["wake"]; sound: PlaygroundModule["sound"]; images: PlaygroundModule["images"]; size: { width: number; height: number } }): PlaygroundModule {
  return {
    ...(m.accepts && { accepts: m.accepts }),
    ...(m.init && { init: m.init }),
    ...(m.update && { update: m.update }),
    ...(m.wake && { wake: m.wake }),
    draw: m.draw,
    size: m.size,
    // Omit rather than pass `undefined` — exactOptionalPropertyTypes.
    ...(m.summary !== undefined ? { summary: m.summary } : {}),
    ...(m.sound !== undefined ? { sound: m.sound } : {}),
    ...(m.images !== undefined ? { images: m.images } : {}),
  };
}

/** What a panel or over-canvas input calls on an edit: it dispatches, or reports to a host that owns the values. */
function useControlHandlers(runtimeRef: RefObject<Runtime | null>, latestRef: RefObject<LatestProps | null>): { handleParam: (name: string, value: number | boolean | string) => void; handlePress: (name: string) => void } {
  const handleParam = useCallback((name: string, value: number | boolean | string): void => {
    runtimeRef.current?.enableSound(); // a control's change is a gesture: it may unlock sound
    const latest = latestRef.current;
    if (latest !== null && latest.controlled) {
      // Host owns the values: report the change; the params effect dispatches it.
      latest.onParamsChange?.({ ...(latest.params ?? {}), [name]: value });
    } else {
      // Uncontrolled: dispatch now; state + onParamsChange follow from the echo.
      runtimeRef.current?.setParam(name, value);
    }
  }, [runtimeRef, latestRef]);
  const handlePress = useCallback((name: string): void => {
    runtimeRef.current?.enableSound();
    runtimeRef.current?.press(name);
  }, [runtimeRef]);
  return { handleParam, handlePress };
}

/**
 * The inputs `d.control` places over the canvas for one run. The first draw
 * runs before `ready`, so the latest placements are kept and synced once the
 * runtime exists.
 */
function overCanvasInputs(overlay: ControlOverlay, runtime: () => Runtime | null): { onPlace: (placements: ReadonlyMap<string, ControlBox>) => void; sync: (rt: Runtime) => void; remove: () => void } {
  let latest: ReadonlyMap<string, ControlBox> = new Map();
  return {
    onPlace: (placements) => {
      latest = placements;
      const rt = runtime();
      if (rt !== null) overlay.sync(placements, rt.paramValues());
    },
    sync: (rt) => overlay.sync(latest, rt.paramValues()),
    remove: () => overlay.remove(),
  };
}

/**
 * Once the runtime arrives: apply what changed while the device opened (the
 * latest controlled params, the current play state), and return the params now
 * dispatched, for the controlled-params effect to diff against.
 */
function catchUp(rt: Runtime, a: { now: LatestProps | null; autoplay: boolean }): ParamRecord {
  const { now } = a;
  if (now !== null && now.controlled && now.params !== undefined) {
    const applied = rt.paramValues();
    for (const [name, value] of Object.entries(now.params)) {
      if (applied[name] !== value) rt.setParam(name, value);
    }
  }
  rt.setPaused(!(now?.playing ?? a.autoplay));
  return { ...(now?.controlled === true && now.params !== undefined ? now.params : rt.paramValues()) };
}

/**
 * The figure's logical size. A size function is read with the params the figure starts with, when
 * the figure mounts or mounts again for a new module or seed; a later param change does not resize.
 * Define the function at module scope, as the module's others.
 */
function useStartSize(props: DappleFigureProps, a: { decl: ParamsDecl; remounts: readonly unknown[] }): CanvasSize {
  const sizeExport = asPlaygroundModule(props.module).size;
  const sizeFn = typeof sizeExport === "function" ? sizeExport : undefined;
  const [fixedWidth, fixedHeight] = typeof sizeExport === "function" ? [] : [sizeExport?.width, sizeExport?.height];
  const [init, update, draw] = a.remounts;
  const sized = useMemo(
    () => startSize({ params: a.decl, size: sizeFn ?? (fixedWidth === undefined || fixedHeight === undefined ? undefined : { width: fixedWidth, height: fixedHeight }) }, props.params ?? props.initialParams),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read once per mount: the starting params and the declaration are not dependencies; what remounts the figure is
    [sizeFn, fixedWidth, fixedHeight, init, update, draw, props.seed],
  );
  const { width, height } = sized;
  return useMemo(() => ({ width, height }), [width, height]);
}

export function DappleFigure(props: DappleFigureProps): JSX.Element {
  const isClient = useSyncExternalStore(subscribeNoop, clientSnapshot, serverSnapshot);
  const controlled = props.params !== undefined;
  // Destructure the module's stable sub-identities so the creation effect can key
  // on them (not the wrapper object's identity) — an inline module literal built
  // from module-scope functions then stays stable across re-renders.
  const { accepts: modAccepts, init: modInit, update: modUpdate, draw: modDraw, summary: modSummary, wake: modWake, sound: modSound, images: modImages } = asPlaygroundModule(props.module);
  const decl = runtimeModule(props.module).params;
  const size = useStartSize(props, { decl, remounts: [modInit, modUpdate, modDraw] });
  const { width: logicalWidth, height: logicalHeight } = size;
  const { today, clock, zone } = props;
  const opened = useRef<number | undefined>(undefined);
  const { renderer, manifest, reducedMotion, seed = DEFAULT_SEED, autoplay = manifest?.presentation?.autoplay ?? true } = props;
  const showControls = props.showControls ?? manifest?.presentation?.panel ?? true;
  const showRecorder = props.showRecorder ?? false;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const runtimeRef = useRef<Runtime | null>(null);
  const dispatchedRef = useRef<ParamRecord>({});
  const latestRef = useRef<LatestProps | null>(null);

  const [playing, setPlaying] = useState(autoplay);
  const [completedTicks, setCompletedTicks] = useState(0);
  const [inputCount, setInputCount] = useState(0);
  const [inputsJson, setInputsJson] = useState("[]");
  const [error, setError] = useState<string | null>(null);
  // The runtime exists (the device opened and starting image drew); controls are disabled until then.
  const [ready, setReady] = useState(false);
  const [ownValues, setOwnValues] = useState<ParamRecord>(() => resolveValues({ decl, overrides: props.initialParams }));
  // Params whose inputs `d.control` placed over the canvas: the panel leaves them out.
  const [placed, setPlaced] = useState<ReadonlySet<string>>(() => new Set());

  // Keep the latest props reachable from the runtime callbacks and the creation
  // effect without making them effect deps (which would recreate the runtime on
  // every param edit). Updated after every commit, before the effects below run.
  useEffect(() => {
    latestRef.current = {
      onWakeChange: props.onWakeChange,
      controlled,
      params: props.params,
      initialParams: props.initialParams,
      playing,
      seed,
      showRecorder,
      onEvent: props.onEvent,
      onParamsChange: props.onParamsChange,
      gpu: props.gpu,
    };
  });

  const { handleParam, handlePress } = useControlHandlers(runtimeRef, latestRef);

  // The recorder's count and JSON from the runtime now. The (growing) log is
  // stringified only while the recorder is open: otherwise every input would
  // pay an O(n) JSON.stringify for a panel nobody is looking at.
  const showRecording = useCallback((rt: Runtime): void => {
    setInputCount(rt.inputCount());
    setInputsJson(recorderJson(latestRef.current?.showRecorder ?? false, rt));
  }, []);

  // Create the runtime on the client whenever the figure identity changes — but
  // keyed on the module's stable sub-identities (init/update/draw/params), NOT
  // the wrapper object, so an inline `module={{…}}` literal built from
  // module-scope functions doesn't reset the figure on every parent re-render.
  // The module passed to attachFigure is rebuilt here from those same references
  // (the effect never closes over `props.module` as a whole). attachFigure
  // (shared with the imperative mountFigure) owns the lifecycle: runtime
  // creation, input wiring, and teardown (stop rAF, remove listeners).
  useEffect(() => {
    if (!isClient) return;
    const el = canvasRef.current, stage = stageRef.current;
    if (el === null || stage === null) return;
    const latest = latestRef.current;
    const initialParams = latest === null ? undefined : latest.controlled ? latest.params : latest.initialParams;
    const module = sketchModule({ accepts: modAccepts, init: modInit, update: modUpdate, draw: modDraw, summary: modSummary, wake: modWake, sound: modSound, images: modImages, size: { width: logicalWidth, height: logicalHeight } });
    const overlay = overCanvasInputs(new ControlOverlay({ stage, size: { width: logicalWidth, height: logicalHeight }, decl: modAccepts?.params ?? {}, handlers: { onParam: handleParam, onPress: handlePress }, onShownChange: setPlaced }), () => runtimeRef.current);
    const attached = attachFigure(el, {
      module,
      seed,
      ...presentationOptions({ renderer, manifest, onWakeChange: wake => latestRef.current?.onWakeChange?.(wake), reducedMotion }),
      paused: !(latest?.playing ?? autoplay),
      ...clockSettings({ opened: opened.current ??= Date.now(), today, clock, zone }),
      // Omit rather than pass `undefined` — exactOptionalPropertyTypes.
      ...(initialParams !== undefined ? { initialParams } : {}),
      ...(latest?.gpu !== undefined ? { gpu: latest.gpu } : {}),
      onCompletedTicks: setCompletedTicks,
      onEvent: (entry) => {
        const now = latestRef.current;
        now?.onEvent?.(entry);
        const rt = runtimeRef.current;
        if (rt === null) return;
        showRecording(rt);
        if (entry.type === "param" && now !== null && !now.controlled) {
          const values = rt.paramValues();
          setOwnValues(values);
          now.onParamsChange?.(values);
        }
      },
      onError: (e) => setError(e instanceof Error ? e.message : String(e)),
      onPlace: overlay.onPlace,
    });
    // Cleared by the cleanup: a runtime that arrives after an unmount, or after
    // a new module or logical size replaced this one, is never applied.
    const live = { current: true };
    void attached.ready.then((rt) => {
      if (!live.current) return;
      runtimeRef.current = rt;
      setError(null);
      setCompletedTicks(0);
      dispatchedRef.current = catchUp(rt, { now: latestRef.current, autoplay });
      overlay.sync(rt);
      // The recording starts with this run's date line, before any input.
      showRecording(rt);
      setReady(true);
    });
    return () => {
      live.current = false;
      attached.teardown();
      overlay.remove();
      // The next run's overlay starts with nothing shown and reports only changes: clear this run's set.
      setPlaced(new Set());
      runtimeRef.current = null;
      // The replaced run's recording (and its date) is not this run's.
      setInputCount(0);
      setInputsJson("[]");
      setReady(false);
    };
  }, [renderer, manifest, reducedMotion, modAccepts, modInit, modUpdate, modDraw, modSummary, modWake, modSound, modImages, seed, today, clock, zone, logicalWidth, logicalHeight, autoplay, isClient, handleParam, handlePress, showRecording]);

  // Opening the recorder shows the recording so far.
  useEffect(() => {
    if (showRecorder && runtimeRef.current !== null) showRecording(runtimeRef.current);
  }, [showRecorder, showRecording]);

  // Toggle the existing runtime's paused state when the user hits play/pause —
  // pausing freezes the frame and state rather than tearing the runtime down.
  useEffect(() => {
    runtimeRef.current?.setPaused(!playing);
  }, [playing]);

  // CONTROLLED: dispatch host-injected value changes through the msg path. Diff
  // against what was last dispatched so an unchanged prop doesn't re-fire.
  useEffect(() => {
    if (props.params === undefined) return;
    const rt = runtimeRef.current;
    if (rt === null) return;
    const prev = dispatchedRef.current;
    for (const [name, value] of Object.entries(props.params)) {
      if (prev[name] !== value) rt.setParam(name, value);
    }
    dispatchedRef.current = { ...props.params };
  }, [props.params]);

  const togglePlay = useCallback((): void => setPlaying((p) => !p), []);

  const restart = useCallback((): void => {
    const rt = runtimeRef.current;
    if (rt === null) return;
    rt.restart(latestRef.current?.seed ?? DEFAULT_SEED);
    dispatchedRef.current = { ...rt.paramValues() };
    showRecording(rt);
    setError(null);
  }, [showRecording]);

  const display = displaySize({ size, scale: props.scale, height: props.height });

  if (!isClient) {
    return (
      <div className="dapple-figure">
        <div className="dapple-placeholder" style={display} aria-busy="true" />
      </div>
    );
  }

  const values = controlled ? resolveValues({ decl, overrides: props.params }) : ownValues;

  return (
    <div className="dapple-figure">
      {/* The stage is as wide as the canvas, so the inputs `d.control` places position against it. */}
      <div ref={stageRef} className="dapple-stage" style={{ position: "relative", width: display.width, marginInline: 0 }}>
        <canvas ref={canvasRef} width={size.width} height={size.height} className="dapple-canvas" style={{ height: display.height, aspectRatio: display.aspectRatio }} />
      </div>
      {error !== null ? (
        <div className="dapple-error" role="alert">
          Figure error: {error}
        </div>
      ) : null}
      {showControls && (modAccepts?.time === "always" || modAccepts?.time === "request") ? <FigureToolbar completedTicks={completedTicks} playing={playing} disabled={!ready} onToggle={togglePlay} onRestart={restart} /> : null}
      {showControls ? <ParamControls decl={decl} values={values} exclude={placed} disabled={!ready} onParam={handleParam} onPress={handlePress} /> : null}
      {showRecorder ? <RecorderPanel json={inputsJson} count={inputCount} /> : null}
    </div>
  );
}
