import { coords, logicalSizeOf } from "./canvas-dom.js";
import type { FigureRecording, Runtime } from "./runtime/engine.js";

/** A place in the figure (`MountHandle.pointAt`): the figure's own size and coordinates, and what a press there would hit. */
export interface FigurePlace {
  /** Whole canvas pixels, as the figure's pointer messages carry them. */
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  /** The named drawings there, innermost first. */
  readonly targets: readonly string[];
}

export interface MountHandle {
  readonly soundtrack?: Runtime["soundtrack"];
  readonly accepts: Runtime["accepts"];
  readonly nextWake: Runtime["nextWake"] | undefined;
  readonly asleepUntil: number | undefined;
  /** Next observable wall boundary in epoch milliseconds. Undefined for pinned or absent clocks. */
  readonly clockExpiresAt: number | undefined;
  readonly atRest: boolean;
  readonly suspended: boolean;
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
  /** Press a declared button from the host page (a user gesture, like the panel's button). An undeclared name warns and is ignored. */
  press: (name: string) => void;
  /** Whether time is stopped (the host's or the transport's pause). Before the figure runs: whether it will start so. */
  readonly paused: boolean;
  /** Stop or start time, as the transport's Pause and Play do. Inputs still reach a paused figure. */
  setPaused: (paused: boolean) => void;
  /** Completed ticks: the tick the next `tick` message carries. 0 before the figure runs and for a figure without time. */
  readonly tick: number;
  /** The furthest tick the run has reached; `seek` past it plays time forward with no inputs. */
  readonly furthestTick: number;
  /** The seed of the run; undefined before the figure runs. */
  readonly seed: number | undefined;
  /** The param values now (frozen; a change replaces the object). Empty before the figure runs. */
  readonly params: Readonly<Record<string, number | boolean | string>>;
  /** Start the run again from its first image, with a new seed when given; the recording is cleared. */
  restart: (seed?: number) => void;
  /**
   * Go to a tick and draw it: back by replaying the recording (the same state a straight run reached), forward past
   * `furthestTick` by folding ticks with no inputs. Later recorded inputs are kept, and play again, until a new input
   * at an earlier tick drops them. Paused stays paused. For a figure without time, the count of inputs.
   */
  seek: (tick: number) => void;
  /** What replays to the state now, in a manifest moment's terms (`FigureRecording`); undefined before the figure runs. */
  recording: () => FigureRecording | undefined;
  /**
   * Where a DOM event is in the figure and the named drawings there, for a host that comments on a point. Reads only: the
   * figure hears and records nothing. Undefined off the canvas and before the figure runs.
   */
  pointAt: (event: { readonly clientX: number; readonly clientY: number }) => FigurePlace | undefined;
  /** Stop the loop, free the GPU resources, detach listeners and remove everything the figure added. Idempotent; later calls do nothing. */
  dispose: () => void;
}

/** What `mountFigure` gives the handle: the figure's own acts, and how to reach the runtime. */
export interface HandleSource {
  accepts: Runtime["accepts"];
  runtime: () => Runtime | undefined;
  canvas: HTMLCanvasElement;
  /** Whether the figure will start paused, for `paused` before it runs. */
  startsPaused: boolean;
  /** Run a call once the figure runs (now, when it does); dropped after dispose. */
  whenRunning: (call: (runtime: Runtime) => void) => void;
  /** Sound may start: the call came from the person's gesture. */
  unlock: () => void;
  /** A restart or a seek replaced the params: the panel and `onParamsChange` follow. */
  refreshed: () => void;
}

/** Define getters on the callable itself. Object.assign would read them just once. */
export function mountHandle(actions: Pick<MountHandle, "setParam" | "press" | "dispose">, source: HandleSource): MountHandle {
  const { whenRunning, refreshed } = source;
  // The transport's acts, for a host that builds its own controls: each waits until the figure runs.
  const transport: Pick<MountHandle, "setPaused" | "restart" | "seek" | "recording" | "pointAt"> = {
    setPaused: (paused) => {
      if (!paused) source.unlock();
      whenRunning((rt) => rt.setPaused(paused));
    },
    restart: (seed) => whenRunning((rt) => {
      rt.restart(seed);
      refreshed();
    }),
    seek: (tick) => whenRunning((rt) => {
      rt.timeline.seek(tick);
      refreshed();
    }),
    recording: () => source.runtime()?.timeline.recording(),
    pointAt: (event) => {
      const runtime = source.runtime();
      const rect = source.canvas.getBoundingClientRect();
      if (runtime === undefined || event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) return;
      const { x, y } = coords(source.canvas, event);
      const { width, height } = logicalSizeOf(source.canvas);
      return { x, y, width, height, targets: [...runtime.timeline.targetsAt([x, y])] };
    },
  };
  const handle = Object.assign(() => actions.dispose(), actions, transport, { accepts: source.accepts });
  // eslint-disable-next-line no-restricted-syntax -- defineProperties adds the live getters to the callable handle
  return Object.defineProperties(handle, {
    soundtrack: { get: () => source.runtime()?.soundtrack },
    nextWake: { get: () => source.runtime()?.nextWake },
    asleepUntil: { get: () => source.runtime()?.asleepUntil },
    clockExpiresAt: { get: () => source.runtime()?.clockExpiresAt },
    atRest: { get: () => source.runtime()?.atRest ?? false },
    suspended: { get: () => source.runtime()?.suspended ?? true },
    paused: { get: () => source.runtime()?.paused ?? source.startsPaused },
    tick: { get: () => source.runtime()?.tick ?? 0 },
    furthestTick: { get: () => source.runtime()?.timeline.furthest ?? 0 },
    seed: { get: () => source.runtime()?.seed },
    params: { get: () => source.runtime()?.paramValues() ?? {} },
  }) as MountHandle;
}
