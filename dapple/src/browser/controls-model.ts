// The declaration → control descriptor mapping, shared by every renderer. Given
// a figure's `params` declaration and the current resolved values, it emits a
// plain data list — one `ControlModel` per param — that both the DOM control
// builder (controls.ts) and the React `<ParamControls>` render from. Keeping the
// type/value resolution here (not duplicated in each renderer) means the two
// UIs stay in lock-step: a new param kind or a changed default-fallback rule is
// edited once. No DOM, no React — pure, so it imports cleanly under SSR.
import type { ParamDecl, ParamsDecl, ParamValues } from "../core/tea.js";

/** What every control shows: the param's name, its label (default: the name) and an optional hint. */
interface ControlText {
  name: string;
  label: string;
  hint: string | undefined;
}

/** One resolved control: its kind, name, bounds/options, and current value. */
export type ControlModel =
  | (ControlText & { kind: "number"; min: number; max: number; step: number | "any"; value: number; control: "slider" | "field" })
  | (ControlText & { kind: "boolean"; value: boolean })
  | (ControlText & { kind: "select"; options: readonly string[]; value: string })
  | (ControlText & { kind: "text"; value: string; placeholder: string | undefined; multiline: boolean; maxLength: number | undefined; suggestions: readonly string[] })
  | (ControlText & { kind: "button" });

function modelFor(deps: { name: string; param: ParamDecl; value: number | boolean | string | undefined }): ControlModel {
  const { name, param, value } = deps;
  const text = { name, label: param.label ?? name, hint: param.hint };
  switch (param.type) {
    case "number":
      return {
        kind: "number",
        ...text,
        min: param.min,
        max: param.max,
        step: param.step ?? "any",
        value: typeof value === "number" ? value : param.default,
        control: param.control ?? "slider",
      };
    case "boolean":
      return { kind: "boolean", ...text, value: typeof value === "boolean" ? value : param.default };
    case "select":
      return { kind: "select", ...text, options: param.options, value: typeof value === "string" ? value : param.default };
    case "text":
      return {
        kind: "text",
        ...text,
        value: typeof value === "string" ? value : param.default,
        placeholder: param.placeholder,
        multiline: param.multiline ?? false,
        maxLength: param.maxLength,
        suggestions: param.suggestions ?? [],
      };
    case "button":
      return { kind: "button", ...text };
  }
}

/** Resolve a declaration + current values into the ordered list of controls to render. */
export function controlModels(deps: { decl: ParamsDecl; values: ParamValues<ParamsDecl> }): ControlModel[] {
  const values: Record<string, number | boolean | string> = deps.values;
  return Object.entries(deps.decl).map(([name, param]) => modelFor({ name, param, value: values[name] }));
}

/**
 * What a typed number field holds, as a value to send: undefined while it is
 * empty, not a number, out of range, or off the step (for whole-number steps).
 */
export function parseField(text: string, model: Extract<ControlModel, { kind: "number" }>): number | undefined {
  if (text.trim() === "") return undefined;
  const value = Number(text);
  if (!Number.isFinite(value) || value < model.min || value > model.max) return undefined;
  if (model.step !== "any" && Number.isInteger(model.step) && !Number.isInteger((value - model.min) / model.step)) return undefined;
  return value;
}
