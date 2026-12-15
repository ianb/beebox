// Custom error classes. The preset bans `throw new Error(...)` (error/require-
// custom-error) and literal/template messages passed to any `*Error(...)`
// constructor (error/no-literal-error-message) — but a message built inside the
// class via `super(...)` is allowed, so each class owns its message template and
// callers pass only structured detail.

/** Thrown when a figure reaches for a nondeterministic global (Math.random, Date, …) or schedules work (`use` absent). */
export class DeterminismError extends Error {
  name = "DeterminismError";
  constructor(options: { api: string; use?: string }) {
    super(
      options.use === undefined
        ? `${options.api}() is unavailable inside dapple figures: figure code runs synchronously; it cannot schedule work. Keep what should happen later in the model and do it on a later tick.`
        : `${options.api}() is unavailable inside dapple figures — runs are deterministic. Use ${options.use} instead.`,
    );
  }
}

export { SketchUsageError } from "../core/errors.js";

/** Thrown when the inputs JSON file is missing, malformed, or has an invalid entry. */
export class InputsFileError extends Error {
  name = "InputsFileError";
  constructor(options: { detail: string }) {
    super(`Invalid inputs file: ${options.detail}`);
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

/** Thrown for bad CLI invocation (unknown command, non-numeric flag, missing figure, …). */
export class CliError extends Error {
  name = "CliError";
  constructor(options: { detail: string }) {
    super(`dapple: ${options.detail}`);
  }
}

/** Thrown when snapshots cannot be made into an animated WebP: a missing transcript or snapshot, or an encoder chunk the muxer does not know. */
export class AnimationError extends Error {
  name = "AnimationError";
  constructor(options: { detail: string }) {
    super(`dapple animate: ${options.detail}`);
  }
}

/** Thrown when a run's snapshots cannot be laid out as a contact sheet: a bad tick list or crop, or a tick the run never reached. */
export class SheetError extends Error {
  name = "SheetError";
  constructor(options: { detail: string }) {
    super(`dapple sheet: ${options.detail}`);
  }
}

/** Thrown when a part map cannot be read: a bad labels file, a palette whose colors are too close, a size mismatch, a label with no pixels, or a parent that does not touch its child. */
export class PartmapError extends Error {
  name = "PartmapError";
  constructor(options: { detail: string }) {
    super(`dapple partmap: ${options.detail}`);
  }
}
