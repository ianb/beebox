// An untrusted module value (a box figure's, a page's) checked against the
// TEA contract by the shared loader, as `mountFigure` takes it.
import { toTeaModule } from "../headless/tea-load.js";
import { SketchMountError } from "../scene/errors.js";
import type { PlaygroundModule } from "./sketch-types.js";

// Local, deliberately minimal record guard (the loader keeps its own private
// copy; a shared generic guard has no natural home in this package).
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Validate an untrusted module value against the TEA contract. */
export function coerceModule(raw: unknown): PlaygroundModule & Required<Pick<PlaygroundModule, "init" | "update">> {
  if (!isRecord(raw)) {
    throw new SketchMountError({ detail: "module must be a TEA figure module object with a draw export" });
  }
  const loaded = toTeaModule(raw);
  return {
    inputVersion: 1,
    ...(loaded.accepts && { accepts: loaded.accepts }),
    params: loaded.params,
    // Omit an undeclared size — PlaygroundModule is exactOptionalPropertyTypes.
    ...(loaded.size !== undefined ? { size: loaded.size } : {}),
    init: loaded.init,
    update: loaded.update,
    ...(loaded.wake && { wake: loaded.wake }),
    draw: loaded.draw,
    ...(loaded.keys === undefined ? {} : { keys: loaded.keys }),
    ...(loaded.gestures === undefined ? {} : { gestures: loaded.gestures }),
    ...(loaded.sound === undefined ? {} : { sound: loaded.sound }),
    ...(loaded.summary === undefined ? {} : { summary: loaded.summary }),
    ...(loaded.images === undefined ? {} : { images: loaded.images }),
  };
}
