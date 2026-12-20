// Shared init/update tools. The browser resolves text measurement lazily
// because it creates the drawing surface after the tools.
import { placeLabels } from "./callouts/layout.js";
import { scaleNote } from "./sound/notes.js";
import type { ScaleName } from "./sound/notes.js";
import { recordOf } from "./records.js";
import type { SeededRandom } from "./prng.js";
import type { ParamsDecl, ParamValues } from "./tea.js";
import type { TextBounds, TextBox, TextOptions, TextRun } from "./paint.js";
import { checkContent } from "./text/measure.js";
import type { TextMeasure } from "./text/measure.js";

export interface UpdateDeps<D extends ParamsDecl> {
  random: SeededRandom;
  getParams: () => ParamValues<D>;
  log: (args: readonly unknown[]) => void;
  onHandled: (name: string) => void;
  warn: (key: string, message: string) => void;
  text: () => TextMeasure;
}

export abstract class UpdateUtil<D extends ParamsDecl> {
  readonly #deps: UpdateDeps<D>;

  constructor(deps: UpdateDeps<D>) {
    this.#deps = deps;
  }

  abstract randomChoice<T>(items: readonly T[]): T;

  random(): number;
  random(max: number): number;
  random(min: number, max: number): number;
  random(a?: number, b?: number): number {
    const r = this.#deps.random.next();
    if (a === undefined) return r;
    if (b === undefined) return r * a;
    return a + r * (b - a);
  }

  get params(): ParamValues<D> {
    return this.#deps.getParams();
  }

  log(...args: readonly unknown[]): void {
    this.#deps.log(args);
  }

  warn(key: string, message: string): void {
    this.#deps.warn(key, message);
  }

  record<K extends string, V>(keys: readonly K[], value: (key: K) => V): Record<K, V> {
    return recordOf(keys, value);
  }

  textWidth(content: string | readonly TextRun[], options?: TextOptions): number {
    checkContent(content, { call: "u.textWidth", options });
    return this.#deps.text().width(content, options);
  }

  readonly placeLabels = placeLabels;
  textBounds(...[content, box, options]: [string | readonly TextRun[], TextBox, TextOptions?]): TextBounds {
    checkContent(content, { call: "u.textBounds", box, options });
    return this.#deps.text().bounds(content, box, options);
  }

  handled(name: string): void {
    this.#deps.onHandled(name);
  }

  scaleNote(step: number, options?: { root?: string; scale?: ScaleName }): string {
    return scaleNote(step, options);
  }
}
