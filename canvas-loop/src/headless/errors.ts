// Custom error classes. The preset bans `throw new Error(...)` (error/require-
// custom-error) and literal/template messages passed to any `*Error(...)`
// constructor (error/no-literal-error-message) — but a message built inside the
// class via `super(...)` is allowed, so each class owns its message template and
// callers pass only structured detail.

/** Thrown when a sketch reaches for a nondeterministic global (Math.random, Date, …) or schedules work (`use` absent). */
export class DeterminismError extends Error {
  name = "DeterminismError";
  constructor(options: { api: string; use?: string }) {
    super(
      options.use === undefined
        ? `${options.api}() is unavailable inside canvas-loop sketches: sketch code runs synchronously; it cannot schedule work. Keep what should happen later in the model and do it on a later tick.`
        : `${options.api}() is unavailable inside canvas-loop sketches — runs are deterministic. Use ${options.use} instead.`,
    );
  }
}

export { SketchUsageError } from "../core/errors.js";

/** Thrown when the events JSON file is missing, malformed, or has an invalid entry. */
export class EventScriptError extends Error {
  name = "EventScriptError";
  constructor(options: { detail: string }) {
    super(`Invalid events script: ${options.detail}`);
  }
}

/** Thrown when update() returns undefined — a msg.type fell through the switch without returning a Model. */
export class UnhandledMsgError extends Error {
  name = "UnhandledMsgError";
  constructor(options: { msgType: string; phase?: string }) {
    const phase = options.phase === undefined ? "" : ` (phase "${options.phase}")`;
    super(
      `update() returned undefined for msg type "${options.msgType}"${phase} — every branch of update must return the Model. Add a case for "${options.msgType}" (or a default) to the update switch.`,
    );
  }
}

/** Thrown for bad CLI invocation (unknown command, non-numeric flag, missing sketch, …). */
export class CliError extends Error {
  name = "CliError";
  constructor(options: { detail: string }) {
    super(`canvas-loop: ${options.detail}`);
  }
}

/** Thrown when frames cannot be made into an animated WebP: a missing transcript or frame, or an encoder chunk the muxer does not know. */
export class AnimationError extends Error {
  name = "AnimationError";
  constructor(options: { detail: string }) {
    super(`canvas-loop animate: ${options.detail}`);
  }
}

/** Thrown when a run's frames cannot be laid out as a contact sheet: a bad frame list or crop, or a frame the run never reached. */
export class SheetError extends Error {
  name = "SheetError";
  constructor(options: { detail: string }) {
    super(`canvas-loop sheet: ${options.detail}`);
  }
}

/** Thrown when a part map cannot be read: a bad labels file, a palette whose colors are too close, a size mismatch, a label with no pixels, or a parent that does not touch its child. */
export class PartmapError extends Error {
  name = "PartmapError";
  constructor(options: { detail: string }) {
    super(`canvas-loop partmap: ${options.detail}`);
  }
}
