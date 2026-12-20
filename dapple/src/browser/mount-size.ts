// The size a browser mount runs at: the figure's `size` for the params the
// mount starts with (core/figure-size.ts), read once. A later change to a
// param does not resize the figure; a host mounts it again to resize.
import { figureSize, type FigureSize, type SizeExport } from "../core/figure-size.js";
import type { ParamsDecl } from "../core/tea.js";
import type { LoadedTeaModule } from "../headless/tea-load.js";
import { atMoment } from "./moment-start.js";
import { initialParams, sanitizeInitialParams, type ParamOverrides } from "./param-validate.js";

/** The size for a mount that starts with `overrides` over the declared defaults (checked as the runtime checks them, without its warnings). */
export function startSize(module: { params?: ParamsDecl | undefined; size?: SizeExport | undefined }, overrides: ParamOverrides | undefined): FigureSize {
  const decl = module.params ?? {};
  return figureSize(module, initialParams(decl, sanitizeInitialParams({ decl, overrides, quiet: true })));
}

/** The size for a mount with `opts`: at a moment, the moment's params decide it, as they replace the mount's. */
export function mountSize(module: LoadedTeaModule, opts: Parameters<typeof atMoment>[1] & { initialParams?: ParamOverrides | undefined }): FigureSize {
  return startSize(module, atMoment(module, opts).initialParams);
}
