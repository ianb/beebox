import type { ParamsDecl } from "../core/tea.js";
import type { TextBounds, TextBox, TextOptions, TextRun } from "../core/paint.js";
import { UpdateUtil, type UpdateDeps } from "../core/update-util.js";
import { atSketchLine } from "../scene/call-site.js";
import { SketchUsageError } from "./errors.js";

/** Text measured as the run's `draw` measures it, for `u.textWidth` and `u.textBounds`. */
export interface UtilText {
  width(content: string | readonly TextRun[], options?: TextOptions): number;
  bounds(...args: [string | readonly TextRun[], TextBox, TextOptions?]): TextBounds;
}

type HeadlessDeps<D extends ParamsDecl> = Omit<UpdateDeps<D>, "warn" | "text"> & {
  warn: (...a: [key: string, message: string, at: string]) => void;
  text: UtilText;
};

export class TeaUtil<D extends ParamsDecl> extends UpdateUtil<D> {
  constructor({ warn, text, ...deps }: HeadlessDeps<D>) {
    super({ ...deps, text: () => text, warn: (key, message) => warn(key, message, atSketchLine()) });
  }

  randomChoice<T>(items: readonly T[]): T {
    const picked = items[Math.floor(this.random() * items.length)];
    if (picked === undefined) throw new SketchUsageError({ detail: "randomChoice() requires a non-empty array" });
    return picked;
  }
}
