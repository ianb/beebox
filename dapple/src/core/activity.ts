// A figure's optional `summary(model)` export: a second `draw` that turns the
// state into a small data object instead of pixels. After an input the figure
// handled (or a param change), the runtime calls it on the new model and puts
// the result on the event it streams to the host (`onEvent`). dapple does
// not know where it goes; a host may log it.
//
// It is best effort: a throwing or non-object result is left off the event and
// warned about once, and the figure keeps running.

/** What `summary(model)` returns: plain JSON-like data. */
export type SummaryData = Record<string, unknown>;

/** The figure's export, as the runtimes hold it (model opaque). */
export type SummaryFn = (model: unknown) => SummaryData;

/** Whether an event is one the figure acted on: a param change or a handled input. */
export function actedOn(event: { type: string; handled?: readonly string[] }): boolean {
  return event.type === "param" || (event.handled?.length ?? 0) > 0;
}

/** Calls a figure's `summary` export safely; warns once per reporter on failure. */
export class SummaryReporter {
  #fn: SummaryFn | undefined;
  #warn: (message: string) => void;
  #warned = false;

  constructor(fn: SummaryFn | undefined, warn: (message: string) => void) {
    this.#fn = fn;
    this.#warn = warn;
  }

  /** The summary data for `model`, or undefined when there is no export or it failed. */
  of(model: unknown): SummaryData | undefined {
    if (this.#fn === undefined) return undefined;
    try {
      const data: unknown = this.#fn(model);
      if (typeof data === "object" && data !== null && !Array.isArray(data)) return { ...data };
      this.#once(`summary(model) returned ${data === null ? "null" : Array.isArray(data) ? "an array" : typeof data}, not an object; left off the event`);
    } catch (error) {
      this.#once(`summary(model) threw (${error instanceof Error ? error.message : String(error)}); left off the event`);
    }
    return undefined;
  }

  /** The summary data for `model` as JSON text, or undefined when there is none or it cannot be serialized (a cycle); warned once. */
  json(model: unknown): string | undefined {
    const data = this.of(model);
    if (data === undefined) return undefined;
    try {
      return JSON.stringify(data);
    } catch (error) {
      this.#once(`summary(model) could not be serialized to JSON (${error instanceof Error ? error.message : String(error)}); left off the event`);
      return undefined;
    }
  }

  #once(message: string): void {
    if (this.#warned) return;
    this.#warned = true;
    this.#warn(`dapple: ${message} (docs/input-messages.md#summary)`);
  }
}

/**
 * Wrap a host's event callback so each event the figure acted on carries the
 * summary of the model at that moment (read through `model`, after the fold).
 */
export function streamWithSummary<E extends { type: string; handled?: readonly string[] }>(deps: {
  onEvent: ((event: E & { summary?: SummaryData }) => void) | undefined;
  reporter: SummaryReporter;
  model: () => unknown;
}): ((event: E) => void) | undefined {
  const { onEvent, reporter, model } = deps;
  if (onEvent === undefined) return undefined;
  return (event) => {
    const summary = actedOn(event) ? reporter.of(model()) : undefined;
    onEvent(summary === undefined ? event : withField(event, { summary }));
  };
}

/** `event` with `extra`'s fields; `event`'s getters stay getters, unread (a wheel message's hit is found only when something reads it). */
function withField<E extends object, X extends object>(event: E, extra: X): E & X {
  // The event's fields first, then `extra`'s, as a spread would order them.
  const out = Object.assign(Object.defineProperties({}, Object.getOwnPropertyDescriptors(event)), extra);
  // eslint-disable-next-line no-restricted-syntax -- one typed helper: `out` holds every own property of `event` (copied by descriptor) and of `extra`
  return out as E & X;
}
