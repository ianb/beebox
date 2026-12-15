// Non-JSX helpers for <DappleFigure>: value resolution and the display-size
// math. The DOM-facing lifecycle pieces (runtime attach, input wiring, default
// logical size) live in src/browser/mount.ts, shared with the imperative
// `mountFigure`; the figure stylesheet is src/browser/figure.css, imported by the
// consumer (no runtime <style> injection — CSP). Nothing here runs at import
// time, so importing this module is SSR-safe.
import type { CanvasSize, ParamsDecl, ParamValues } from "../../core/tea.js";
import type { ParamOverrides } from "../../browser/runtime/engine.js";
import { fillWidth } from "../../browser/density.js";

/** The value record a host reads/writes: one entry per non-button param. */
export type ParamRecord = ParamOverrides;

/** Resolve a declaration + partial overrides into the full value record controls render from. */
export function resolveValues(deps: { decl: ParamsDecl; overrides: ParamRecord | undefined }): ParamValues<ParamsDecl> {
  const out: Record<string, number | boolean | string> = {};
  for (const [name, param] of Object.entries(deps.decl)) {
    if (param.type === "button") continue;
    const override = deps.overrides?.[name];
    out[name] = override ?? param.default;
  }
  return out;
}

/**
 * The recorded-inputs JSON to show, computed only when the recorder is visible.
 * When hidden (the common case) it returns `"[]"` WITHOUT calling `inputsJSON()`
 * — so a figure never pays the full-log `JSON.stringify` on every input just to
 * feed a panel nobody is looking at. `<DappleFigure>` calls this from its
 * per-event callback, so the stringify happens at most once per new event and
 * only while the panel is open (never per animation frame).
 */
export function recorderJson(show: boolean, source: { inputsJSON: () => string } | null): string {
  if (!show || source === null) return "[]";
  return source.inputsJSON();
}

/**
 * The canvas's CSS size given the scale/height props: either fixes it; with
 * neither, the canvas fills its host's width (no taller than 90% of the
 * viewport), keeping its shape.
 */
export function displaySize(deps: { size: CanvasSize; scale: number | undefined; height: number | undefined }): { width: number | string; height: number | "auto"; aspectRatio: string } {
  const aspectRatio = `${deps.size.width} / ${deps.size.height}`;
  if (deps.scale === undefined && deps.height === undefined) return { width: fillWidth(deps.size), height: "auto", aspectRatio };
  const factor = deps.scale ?? (deps.height ?? deps.size.height) / deps.size.height;
  // The height follows the width, so a host narrower than the figure shrinks it whole.
  return { width: deps.size.width * factor, height: "auto", aspectRatio };
}
