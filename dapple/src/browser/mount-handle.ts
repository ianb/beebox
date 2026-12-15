import type { Runtime } from "./runtime/engine.js";

export interface MountHandle {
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
  /** Stop the loop, free the GPU resources, detach listeners and remove everything the figure added. Idempotent; later calls do nothing. */
  dispose: () => void;
}

/** Define getters on the callable itself. Object.assign would read them just once. */
export function mountHandle(actions: Pick<MountHandle, "setParam" | "press" | "dispose">, source: { accepts: Runtime["accepts"]; runtime: () => Runtime | undefined }): MountHandle {
  const handle = Object.assign(() => actions.dispose(), actions, { accepts: source.accepts });
  // eslint-disable-next-line no-restricted-syntax -- defineProperties adds the live getters to the callable handle
  return Object.defineProperties(handle, {
    nextWake: { get: () => source.runtime()?.nextWake },
    asleepUntil: { get: () => source.runtime()?.asleepUntil },
    clockExpiresAt: { get: () => source.runtime()?.clockExpiresAt },
    atRest: { get: () => source.runtime()?.atRest ?? false },
    suspended: { get: () => source.runtime()?.suspended ?? true },
  }) as MountHandle;
}
