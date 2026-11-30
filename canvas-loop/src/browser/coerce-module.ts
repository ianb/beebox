// An untrusted module value (a box figure's, a page's) checked against the
// TEA contract by the shared loader, as `mountSketch` takes it.
import { toTeaModule } from "../headless/tea-load.js";
import { SketchMountError } from "../scene/errors.js";
import type { PlaygroundModule } from "./sketch-types.js";

// Local, deliberately minimal record guard (the loader keeps its own private
// copy; a shared generic guard has no natural home in this package).
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Validate an untrusted module value against the TEA contract. */
export function coerceModule(raw: unknown): PlaygroundModule {
  if (!isRecord(raw)) {
    throw new SketchMountError({ detail: "module must be a TEA sketch module object (named exports: init, update, draw)" });
  }
  const loaded = toTeaModule(raw);
  return {
    params: loaded.params,
    // Omit an undeclared canvas — PlaygroundModule is exactOptionalPropertyTypes.
    ...(loaded.canvas !== undefined ? { canvas: loaded.canvas } : {}),
    init: loaded.init,
    update: loaded.update,
    draw: loaded.draw,
    ...(loaded.keys === undefined ? {} : { keys: loaded.keys }),
    ...(loaded.gestures === undefined ? {} : { gestures: loaded.gestures }),
    ...(loaded.sound === undefined ? {} : { sound: loaded.sound }),
    ...(loaded.activity === undefined ? {} : { activity: loaded.activity }),
    ...(loaded.images === undefined ? {} : { images: loaded.images }),
    ...(loaded.stills === undefined ? {} : { stills: loaded.stills }),
  };
}
