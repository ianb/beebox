// The capability handed to `init`/`update` in the browser: seeded randomness
// (the same mulberry32 stream the CLI uses, so a recorded session replays
// byte-for-byte headless), a live view of the resolved param values, the
// figure's date (`u.clock.date`), and `log`.
// No drawing surface — `update` cannot paint, exactly as in the headless runtime.
import { placeLabels } from "../../core/callouts/layout.js";
import type { RuntimeLog } from "./engine-types.js";
import { scaleNote } from "../../core/sound/notes.js";
import type { ScaleName } from "../../core/sound/notes.js";
import { recordOf } from "../../core/records.js";
import { SketchUsageError } from "../../headless/errors.js";
import type { SeededRandom } from "../../core/prng.js";
import type { ParamsDecl, ParamValues } from "../../core/tea.js";
import type { TextBounds, TextBox, TextOptions, TextRun } from "../../core/paint.js";
import { checkContent } from "../../core/text/measure.js";
import type { TextMeasure } from "../../core/text/measure.js";

export class BrowserUtil<D extends ParamsDecl> {
  #random: SeededRandom;
  #getParams: () => ParamValues<D>;
  #log: (args: readonly unknown[]) => void;
  #warn: (...a: [key: string, message: string]) => void;
  #onHandled: (name: string) => void;
  #text: () => TextMeasure;
  readonly today: string;

  constructor(deps: {
    random: SeededRandom;
    getParams: () => ParamValues<D>;
    today: string;
    log: (args: readonly unknown[]) => void;
    /** Where a warning goes: the host, which gives each key once. */
    warn: (...a: [key: string, message: string]) => void;
    onHandled: (name: string) => void;
    /** The view's text measuring (the view is made after this UpdateTools). */
    text: () => TextMeasure;
  }) {
    this.#text = deps.text;
    this.today = deps.today;
    this.#random = deps.random;
    this.#getParams = deps.getParams;
    this.#log = deps.log;
    this.#warn = deps.warn;
    this.#onHandled = deps.onHandled;
  }

  random(): number;
  random(max: number): number;
  random(min: number, max: number): number;
  random(a?: number, b?: number): number {
    const r = this.#random.next();
    if (a === undefined) return r;
    if (b === undefined) return r * a;
    return a + r * (b - a);
  }

  randomChoice<T>(items: readonly T[]): T {
    if (items.length === 0) throw new SketchUsageError({ detail: "randomChoice() requires a non-empty array" });
    const picked = items[Math.floor(this.#random.next() * items.length)];
    if (picked === undefined) throw new SketchUsageError({ detail: "randomChoice() drew an out-of-range index" });
    return picked;
  }

  get params(): ParamValues<D> {
    return this.#getParams();
  }

  log(...args: readonly unknown[]): void {
    this.#log(args);
  }

  warn(key: string, message: string): void {
    this.#warn(key, message);
  }

  record<K extends string, V>(keys: readonly K[], value: (key: K) => V): Record<K, V> {
    return recordOf(keys, value);
  }

  textWidth(content: string | readonly TextRun[], options?: TextOptions): number {
    checkContent(content, { call: "u.textWidth", options });
    return this.#text().width(content, options);
  }

  readonly placeLabels = placeLabels;
  textBounds(...[content, box, options]: [string | readonly TextRun[], TextBox, TextOptions?]): TextBounds {
    checkContent(content, { call: "u.textBounds", box, options });
    return this.#text().bounds(content, box, options);
  }

  handled(name: string): void {
    this.#onHandled(name);
  }

  scaleNote(step: number, options?: { root?: string; scale?: ScaleName }): string {
    return scaleNote(step, options);
  }
}

/** `sink`, hearing a line that carries a `once` key (a warning raised every frame) the first time only. */
export function onceLog(sink: (entry: RuntimeLog) => void): (entry: RuntimeLog) => void {
  const seen = new Set<string>();
  return (entry) => {
    if (entry.once !== undefined) {
      if (seen.has(entry.once)) return;
      seen.add(entry.once);
    }
    sink(entry);
  };
}
