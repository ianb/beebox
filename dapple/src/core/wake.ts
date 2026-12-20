import { SketchUsageError } from "./errors.js";
import type { AcceptsDecl, ParamsDecl, ParamValues, Wake } from "./tea.js";

type Params = ParamValues<ParamsDecl>;
type Query = (model: unknown, params: Params) => Wake;

export interface ScheduleSnapshot {
  readonly previous: { model: unknown; params: Params } | undefined;
  readonly wake: Wake;
  readonly lastDelivery: number | undefined;
  readonly running: boolean;
}

/** Absolute positions, including the tick still available after a batch of inputs. */
export class Schedule {
  readonly mode: NonNullable<AcceptsDecl["time"]>;
  readonly #query: Query | undefined;
  #previous: { model: unknown; params: Params } | undefined;
  #wake: Wake;
  onChange: ((wake: Wake) => void) | undefined;
  #lastReported: Wake | undefined;
  #lastDelivery: number | undefined;
  #running = false;

  /** Frame budgets concern sustained delivery, including adjacent absolute alarms. */
  delivered(position: number, due: boolean): void {
    this.#running = due && this.#lastDelivery === position - 1;
    if (due) this.#lastDelivery = position;
  }

  get budgeted(): boolean {
    return this.mode === "always" || (this.mode === "request" && this.#running);
  }

  constructor(accepts: AcceptsDecl | undefined, query: Query | undefined) {
    this.mode = accepts?.time ?? "none";
    this.#query = query;
    this.#wake = this.mode === "always" ? "next" : "never";
  }

  restart(): void {
    this.#lastReported = this.#lastDelivery = this.#previous = undefined;
    this.#running = false;
    this.#wake = this.mode === "always" ? "next" : "never";
  }

  get wake(): Wake { return this.#wake; }

  /** The schedule as it stands, to return to with `restore` (a browser seek's checkpoint). */
  snapshot(): ScheduleSnapshot {
    return { previous: this.#previous, wake: this.#wake, lastDelivery: this.#lastDelivery, running: this.#running };
  }

  restore(s: ScheduleSnapshot): void {
    this.#previous = s.previous;
    this.#wake = s.wake;
    this.#lastDelivery = s.lastDelivery;
    this.#running = s.running;
  }

  due(position: number): number {
    return this.#wake === "never" ? Infinity : this.#wake === "next" ? position : this.#wake.at;
  }

  /** Validate even a cached alarm: returning the same model can't rearm a spent deadline. */
  refresh({ model, params }: { model: unknown; params: Params }, position: number): void {
    if (this.#query) this.#refreshRequest({ model, params }, position);
    // Going to rest breaks the run even when the next scripted action
    // immediately requests another tick at the adjacent position.
    if (this.#wake === "never") this.#lastDelivery = undefined;
    const prior = this.#lastReported;
    const current = this.#wake;
    if (current === prior || (typeof prior === "object" && typeof current === "object" && prior.at === current.at)) return;
    this.#lastReported = current;
    this.onChange?.(current);
  }

  #refreshRequest({ model, params }: { model: unknown; params: Params }, position: number): void {
    if (!this.#query) return;
    if (!this.#previous || !Object.is(this.#previous.model, model) || this.#previous.params !== params) {
      const answer: unknown = this.#query(model, params);
      if (answer === "never" || answer === "next") this.#wake = answer;
      else if (answer !== null && typeof answer === "object" && Object.keys(answer).length === 1 && "at" in answer && typeof answer.at === "number" && Number.isSafeInteger(answer.at)) {
        this.#wake = Object.freeze({ at: answer.at });
      } else throw new SketchUsageError({ detail: 'wake must return "never", "next" or { at: an absolute safe integer tick }' });
      this.#previous = { model, params };
    }
    if (typeof this.#wake === "object" && this.#wake.at < position) {
      throw new SketchUsageError({ detail: `wake returned stale alarm at tick ${this.#wake.at}. The next available tick is ${position}. Return "never", "next" or a new deadline.` });
    }
  }
}
