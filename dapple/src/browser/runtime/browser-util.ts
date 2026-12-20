import { SketchUsageError } from "../../core/errors.js";
import type { ParamsDecl } from "../../core/tea.js";
import { UpdateUtil } from "../../core/update-util.js";
import type { RuntimeLog } from "./engine-types.js";

export class BrowserUtil<D extends ParamsDecl> extends UpdateUtil<D> {
  randomChoice<T>(items: readonly T[]): T {
    if (items.length === 0) throw new SketchUsageError({ detail: "randomChoice() requires a non-empty array" });
    const picked = items[Math.floor(this.random() * items.length)];
    if (picked === undefined) throw new SketchUsageError({ detail: "randomChoice() drew an out-of-range index" });
    return picked;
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
