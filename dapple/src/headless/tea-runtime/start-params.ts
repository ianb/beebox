// The starting params of a run, checked against the declaration. On its own (no
// process-wide guards) so a browser mount that starts at a moment checks them the same way.
import { checkParam } from "../../browser/param-validate.js";
import { SketchUsageError } from "../../core/errors.js";
import { figureSize, type FigureSize, type SizeExport } from "../../core/figure-size.js";
import type { ParamsDecl, ParamValues } from "../../core/tea.js";

/**
 * The params the first tick sees: each declared default, or its starting
 * value. A name the figure does not declare is an error; so is a value
 * `checkParam` would refuse or adjust (a clamped number, a button), so a run
 * never reports success on a value the figure would not show.
 */
export function startParams(decl: ParamsDecl, initial: Readonly<Record<string, number | boolean | string>>): ParamValues<ParamsDecl> {
  for (const [name, value] of Object.entries(initial)) {
    const param = Object.hasOwn(decl, name) ? decl[name] : undefined;
    if (param === undefined) throw new SketchUsageError({ detail: `initial param "${name}": the figure declares no such param` });
    const check = checkParam(param, value);
    if (!check.ok) throw new SketchUsageError({ detail: `initial param "${name}": ${check.reason}` });
    if (check.note !== undefined) throw new SketchUsageError({ detail: `initial param "${name}": refused, since it would be ${check.note}` });
  }
  const values: Record<string, number | boolean | string> = {};
  for (const [name, p] of Object.entries(decl)) if (p.type !== "button") values[name] = Object.hasOwn(initial, name) ? initial[name] ?? p.default : p.default;
  return values;
}

/** The size a run starts at, and keeps: the figure's `size` for the run's starting params. */
export function runSize(run: { module: { params: ParamsDecl; size?: SizeExport | undefined }; initialParams?: Readonly<Record<string, number | boolean | string>> | undefined }): FigureSize {
  return figureSize(run.module, startParams(run.module.params, run.initialParams ?? {}));
}
