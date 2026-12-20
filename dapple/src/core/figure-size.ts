// A figure's logical size: its `size` export, which is a size or a function
// of the starting params, or the default. Every host that sizes a figure
// (the headless run, the SVG export, the manifest, the browser mount, the
// React figure) reads it through `figureSize`, once, before `init`.
import { SketchUsageError } from "./errors.js";
import type { CanvasSize, ParamsDecl, ParamValues } from "./tea.js";

/** The size a figure runs at when it exports none. */
export const DEFAULT_SIZE: CanvasSize = { width: 400, height: 300 };

/** A loaded module's `size`: a size, or a function of the starting params. */
export type SizeExport = CanvasSize | ((params: ParamValues<ParamsDecl>) => CanvasSize);

/** A figure's size and where it came from: its `size` export, that export called with the starting params, or the default. */
export interface FigureSize extends CanvasSize {
  from: "export" | "params" | "default";
}

function checked(size: unknown, what: string): CanvasSize {
  const width: unknown = typeof size === "object" && size !== null ? Reflect.get(size, "width") : undefined;
  const height: unknown = typeof size === "object" && size !== null ? Reflect.get(size, "height") : undefined;
  const ok = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && n > 0;
  if (!ok(width) || !ok(height)) {
    const got = typeof size === "object" && size !== null ? `{ width: ${String(width)}, height: ${String(height)} }` : String(size);
    throw new SketchUsageError({ detail: `${what} must be { width, height } with finite positive numbers, got ${got}` });
  }
  return { width, height };
}

/**
 * The size `module` runs at with `params`, the values the run or mount starts
 * with (the defaults under a moment's, a link's or a host's starting values).
 * A `size` function is called here, once: a later change to a param does not
 * resize the figure. Throws `SketchUsageError` for a size that is not finite
 * and positive, naming the figure's `size`.
 */
export function figureSize(module: { size?: SizeExport | undefined }, params: ParamValues<ParamsDecl>): FigureSize {
  const { size } = module;
  if (size === undefined) return { ...DEFAULT_SIZE, from: "default" };
  if (typeof size !== "function") return { ...checked(size, "the figure's size export"), from: "export" };
  let made: unknown;
  try {
    made = size(params);
  } catch (error) {
    throw new SketchUsageError({ detail: `the figure's size(params) threw for the starting params ${JSON.stringify(params)}: ${error instanceof Error ? error.message : String(error)}` });
  }
  return { ...checked(made, `the figure's size(params), called with the starting params ${JSON.stringify(params)},`), from: "params" };
}

/** `decl`'s default values: the params a host has when nothing sets one (the manifest's size, a page before it knows the link). */
export function defaultParams(decl: ParamsDecl): ParamValues<ParamsDecl> {
  const values: Record<string, number | boolean | string> = {};
  for (const [name, p] of Object.entries(decl)) if (p.type !== "button") values[name] = p.default;
  return values;
}
