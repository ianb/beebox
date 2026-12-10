// <SketchFigure> — the browser TEA runner as a React component. This file is
// mounting + prop plumbing + lifecycle ONLY; the runtime lifecycle (GPU device,
// runtime, input wiring, teardown) is delegated to `attachSketch`
// (src/browser/mount.ts), the same implementation the imperative `mountSketch`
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
//   • `onEvent` streams every recorded `{frame, type, …}` entry — watching
//     generalizes past params, since every input is already a logged msg.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { JSX, RefObject } from "react";
import type { ControlBox } from "../../../core/tea.js";
import { ControlOverlay } from "../../../browser/controls/overlay.js";
import type { TeaScriptEvent } from "../../../headless/tea-events.js";
import type { PlaygroundModule } from "../../../browser/sketch-types.js";
import type { Runtime } from "../../../browser/runtime/engine.js";
import { DEFAULT_CANVAS, attachSketch } from "../../../browser/mount.js";
import type { FigureGpu } from "../../../browser/scene/figure/start.js";
import { ParamControls } from "./ParamControls.js";
import { RecorderPanel } from "./RecorderPanel.js";
import type { ParamRecord } from "../figure-internals.js";
import { displaySize, recorderJson, resolveValues, useFigureToday } from "../figure-internals.js";

export type { ParamRecord } from "../figure-internals.js";

export interface SketchFigureProps {
  /**
   * The TEA sketch module to run (its `init`/`update`/`draw`, `params`,
   * `canvas`). Identity is keyed on the sub-references — `init`, `update`,
   * `draw`, and `params` — NOT on the wrapper object. So an inline
   * `module={{ init, update, draw, params }}` literal built from module-scope
   * functions stays stable across parent re-renders (the sketch keeps running:
   * no frame-0 reset, no reseed); swapping in a genuinely new function restarts
   * it. Keep `params` a stable reference too (define it at module scope) for the
   * same reason.
   */
  module: PlaygroundModule;
  /** PRNG seed; changing it re-runs the sketch from frame 0. Default 42. */
  seed?: number;
  /** `u.today`, `"YYYY-MM-DD"`; changing it re-runs the sketch. Default: the viewer's local date when the figure mounts. */
  today?: string;
  /** Start the rAF loop immediately. Default true; false renders a paused frame 0. */
  autoplay?: boolean;
  /** Show the generated param panel (+ a play/pause + restart toolbar). Default true. */
  showControls?: boolean;
  /** Show the live recorded-events viewer. Default false. */
  showRecorder?: boolean;
  /** Display height in CSS px; the canvas scales to fit (aspect preserved). Without `height` or `scale`, the canvas fills its host's width. */
  height?: number;
  /** Display scale multiplier over the intrinsic canvas size (wins over `height`). */
  scale?: number;
  /** UNCONTROLLED: partial overrides of declaration defaults for the initial run. */
  initialParams?: ParamRecord;
  /** CONTROLLED: the host-owned param values. Changes dispatch through the msg path. */
  params?: ParamRecord;
  /** Reports the applied param values after a change (host persistence hook). */
  onParamsChange?: (values: ParamRecord) => void;
  /** Streams each recorded input entry as it is dispatched (the events-file line). */
  onEvent?: (entry: TeaScriptEvent) => void;
  /** Tests and dev tools; default the page's shared WebGPU device. */
  gpu?: FigureGpu;
}

const DEFAULT_SEED = 42;

interface LatestProps {
  controlled: boolean;
  params: ParamRecord | undefined;
  initialParams: ParamRecord | undefined;
  playing: boolean;
  seed: number;
  showRecorder: boolean;
  onEvent: ((entry: TeaScriptEvent) => void) | undefined;
  onParamsChange: ((values: ParamRecord) => void) | undefined;
  gpu: FigureGpu | undefined;
}

// A no-op external store whose server snapshot is false and client snapshot true
// — the sanctioned React way to branch on "am I hydrated yet" without a
// set-state-in-effect. Module-scope constants keep the store reference stable.
const subscribeNoop = (): (() => void) => () => {};
const clientSnapshot = (): boolean => true;
const serverSnapshot = (): boolean => false;

/** The play/pause + restart toolbar with its frame readout. */
function FigureToolbar(props: { frame: number; playing: boolean; disabled: boolean; onToggle: () => void; onRestart: () => void }): JSX.Element {
  return (
    <div className="dapple-toolbar">
      <span className="dapple-frame">frame {props.frame}</span>
      <button type="button" className="dapple-btn" disabled={props.disabled} onClick={props.onToggle}>
        {props.playing ? "Pause" : "Play"}
      </button>
      <button type="button" className="dapple-btn" disabled={props.disabled} onClick={props.onRestart}>
        Restart
      </button>
    </div>
  );
}

/** The module attachSketch runs, rebuilt from the sketch's stable sub-identities. */
function sketchModule(m: { init: PlaygroundModule["init"]; update: PlaygroundModule["update"]; draw: PlaygroundModule["draw"]; params: PlaygroundModule["params"]; sound: PlaygroundModule["sound"]; images: PlaygroundModule["images"]; stills: PlaygroundModule["stills"]; keys: PlaygroundModule["keys"]; gestures: PlaygroundModule["gestures"]; canvas: { width: number; height: number } }): PlaygroundModule {
  return {
    init: m.init,
    update: m.update,
    draw: m.draw,
    canvas: m.canvas,
    // Omit rather than pass `undefined` — exactOptionalPropertyTypes.
    ...(m.params !== undefined ? { params: m.params } : {}),
    ...(m.sound !== undefined ? { sound: m.sound } : {}),
    ...(m.images !== undefined ? { images: m.images } : {}),
    ...(m.stills !== undefined ? { stills: m.stills } : {}),
    ...(m.keys !== undefined ? { keys: m.keys } : {}),
    ...(m.gestures !== undefined ? { gestures: m.gestures } : {}),
  };
}

/** What a panel or over-canvas input calls on an edit: it dispatches, or reports to a host that owns the values. */
function useControlHandlers(runtimeRef: RefObject<Runtime | null>, latestRef: RefObject<LatestProps | null>): { handleParam: (name: string, value: number | boolean | string) => void; handleTrigger: (name: string) => void } {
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
  const handleTrigger = useCallback((name: string): void => {
    runtimeRef.current?.enableSound();
    runtimeRef.current?.trigger(name);
  }, [runtimeRef]);
  return { handleParam, handleTrigger };
}

/**
 * The inputs `v.control` places over the canvas for one run. The first draw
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

export function SketchFigure(props: SketchFigureProps): JSX.Element {
  const isClient = useSyncExternalStore(subscribeNoop, clientSnapshot, serverSnapshot);
  const controlled = props.params !== undefined;
  // Destructure the module's stable sub-identities so the creation effect can key
  // on them (not the wrapper object's identity) — an inline module literal built
  // from module-scope functions then stays stable across re-renders.
  const { init: modInit, update: modUpdate, draw: modDraw, params: modParams, sound: modSound, images: modImages, stills: modStills, keys: modKeys, gestures: modGestures } = props.module;
  const decl = modParams ?? {};
  const canvas = props.module.canvas ?? DEFAULT_CANVAS;
  const canvasWidth = canvas.width;
  const canvasHeight = canvas.height;
  const seed = props.seed ?? DEFAULT_SEED;
  const today = useFigureToday(props.today);
  const autoplay = props.autoplay ?? true;
  const showControls = props.showControls ?? true;
  const showRecorder = props.showRecorder ?? false;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const runtimeRef = useRef<Runtime | null>(null);
  const dispatchedRef = useRef<ParamRecord>({});
  const latestRef = useRef<LatestProps | null>(null);

  const [playing, setPlaying] = useState(autoplay);
  const [frame, setFrame] = useState(0);
  const [eventCount, setEventCount] = useState(0);
  const [eventsJson, setEventsJson] = useState("[]");
  const [error, setError] = useState<string | null>(null);
  // The runtime exists (the device opened and frame 0 drew); controls are disabled until then.
  const [ready, setReady] = useState(false);
  const [ownValues, setOwnValues] = useState<ParamRecord>(() => resolveValues({ decl, overrides: props.initialParams }));
  // Params whose inputs `v.control` placed over the canvas: the panel leaves them out.
  const [placed, setPlaced] = useState<ReadonlySet<string>>(() => new Set());

  // Keep the latest props reachable from the runtime callbacks and the creation
  // effect without making them effect deps (which would recreate the runtime on
  // every param edit). Updated after every commit, before the effects below run.
  useEffect(() => {
    latestRef.current = {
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

  const { handleParam, handleTrigger } = useControlHandlers(runtimeRef, latestRef);

  // The recorder's count and JSON from the runtime now. The (growing) log is
  // stringified only while the recorder is open: otherwise every input would
  // pay an O(n) JSON.stringify for a panel nobody is looking at.
  const showRecording = useCallback((rt: Runtime): void => {
    setEventCount(rt.eventCount());
    setEventsJson(recorderJson(latestRef.current?.showRecorder ?? false, rt));
  }, []);

  // Create the runtime on the client whenever the sketch identity changes — but
  // keyed on the module's stable sub-identities (init/update/draw/params), NOT
  // the wrapper object, so an inline `module={{…}}` literal built from
  // module-scope functions doesn't reset the sketch on every parent re-render.
  // The module passed to attachSketch is rebuilt here from those same references
  // (the effect never closes over `props.module` as a whole). attachSketch
  // (shared with the imperative mountSketch) owns the lifecycle: runtime
  // creation, input wiring, and teardown (stop rAF, remove listeners).
  useEffect(() => {
    if (!isClient) return;
    const el = canvasRef.current;
    const stage = stageRef.current;
    if (el === null || stage === null) return;
    const latest = latestRef.current;
    const initialParams = latest === null ? undefined : latest.controlled ? latest.params : latest.initialParams;
    const module = sketchModule({ init: modInit, update: modUpdate, draw: modDraw, params: modParams, sound: modSound, images: modImages, stills: modStills, keys: modKeys, gestures: modGestures, canvas: { width: canvasWidth, height: canvasHeight } });
    const overlay = overCanvasInputs(new ControlOverlay({ stage, size: { width: canvasWidth, height: canvasHeight }, decl: modParams ?? {}, handlers: { onParam: handleParam, onTrigger: handleTrigger }, onShownChange: setPlaced }), () => runtimeRef.current);
    const attached = attachSketch(el, {
      module,
      seed,
      paused: !(latest?.playing ?? autoplay),
      today,
      // Omit rather than pass `undefined` — exactOptionalPropertyTypes.
      ...(initialParams !== undefined ? { initialParams } : {}),
      ...(latest?.gpu !== undefined ? { gpu: latest.gpu } : {}),
      onFrame: (f) => {
        setFrame(f);
        // A frame advanced: clear any stale error (e.g. after swapping in a
        // working sketch). No-op re-render when already null (React bails).
        setError(null);
      },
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
    // a new module or canvas size replaced this one, is never applied.
    const live = { current: true };
    void attached.ready.then((rt) => {
      if (!live.current) return;
      runtimeRef.current = rt;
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
      setEventCount(0);
      setEventsJson("[]");
      setReady(false);
    };
  }, [modInit, modUpdate, modDraw, modParams, modSound, modImages, modStills, modKeys, modGestures, seed, today, canvasWidth, canvasHeight, autoplay, isClient, handleParam, handleTrigger, showRecording]);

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

  const display = displaySize({ canvas, scale: props.scale, height: props.height });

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
      {/* The stage is as wide as the canvas, so the inputs `v.control` places position against it. */}
      <div ref={stageRef} className="dapple-stage" style={{ position: "relative", width: display.width, marginInline: 0 }}>
        <canvas ref={canvasRef} width={canvas.width} height={canvas.height} className="dapple-canvas" style={{ height: display.height, aspectRatio: display.aspectRatio }} />
      </div>
      {error !== null ? (
        <div className="dapple-error" role="alert">
          Sketch error: {error}
        </div>
      ) : null}
      {showControls ? <FigureToolbar frame={frame} playing={playing} disabled={!ready} onToggle={togglePlay} onRestart={restart} /> : null}
      {showControls ? <ParamControls decl={decl} values={values} exclude={placed} disabled={!ready} onParam={handleParam} onTrigger={handleTrigger} /> : null}
      {showRecorder ? <RecorderPanel json={eventsJson} count={eventCount} /> : null}
    </div>
  );
}
