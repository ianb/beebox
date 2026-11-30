import { CliError } from "./errors.js";
import { readImagesExport } from "../scene/images/preload.js";
import { readStillsExport } from "../scene/stills/decl.js";
import { parseFigureInputs } from "./gestures-decl.js";
import type { Voice, CanvasSize, GesturesDecl, KeysDecl, Msg, ParamDecl, ParamsDecl, ParamValues, StillsDecl, Util, View } from "../core/tea.js";

/**
 * A TEA sketch module after validation; the model is opaque to the runtime.
 * Defined HERE (the loader that produces it) rather than in tea-runtime/runner.ts so
 * that consumers of the validator — including the browser mount, whose type
 * graph must stay free of the node/napi-typed runner — never pull tea-runtime
 * into their program.
 */
export interface LoadedTeaModule {
  params: ParamsDecl;
  canvas: CanvasSize | undefined;
  /** The keys the sketch uses in a page (`undefined`: none). */
  keys?: KeysDecl;
  /** The wheel and pinch gestures the sketch takes in a page (`undefined`: none). */
  gestures?: GesturesDecl;
  /** The image files `v.image` draws, as bytes; decoded before `init` (scene/images/preload.ts). */
  images?: Readonly<Record<string, Uint8Array>>;
  /** The stills `v.still` draws, checked, each with its `scale` filled in (scene/stills/decl.ts). */
  stills?: StillsDecl;
  init(u: Util<ParamsDecl>): unknown;
  update(model: unknown, msg: Msg, u: Util<ParamsDecl>): unknown;
  draw(v: View, model: unknown, p: ParamValues<ParamsDecl>): unknown;
  sound?: (model: unknown, p: ParamValues<ParamsDecl>) => readonly Voice[];
  activity?: (model: unknown) => Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readFn<T>(mod: Record<string, unknown>, name: string): T | undefined {
  const value = mod[name];
  if (typeof value !== "function") return undefined;
  // eslint-disable-next-line no-restricted-syntax -- parse boundary: dynamic sketch exports are `unknown`; validated typeof === "function" above
  return value as T;
}

function requireFiniteNumber(params: { record: Record<string, unknown>; key: string; where: string }): number {
  const { record, key, where } = params;
  const value = record[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new CliError({ detail: `${where}: "${key}" must be a finite number` });
  }
  return value;
}

function numberParam(record: Record<string, unknown>, where: string): ParamDecl {
  const decl: ParamDecl = {
    type: "number",
    min: requireFiniteNumber({ record, key: "min", where }),
    max: requireFiniteNumber({ record, key: "max", where }),
    default: requireFiniteNumber({ record, key: "default", where }),
  };
  if (record["step"] !== undefined) decl.step = requireFiniteNumber({ record, key: "step", where });
  const control = record["control"];
  if (control !== undefined) {
    if (control !== "slider" && control !== "field") throw new CliError({ detail: `${where}: "control" must be "slider" or "field"` });
    decl.control = control;
  }
  return decl;
}

function booleanParam(record: Record<string, unknown>, where: string): ParamDecl {
  if (typeof record["default"] !== "boolean") {
    throw new CliError({ detail: `${where}: boolean param needs a boolean "default"` });
  }
  return { type: "boolean", default: record["default"] };
}

function selectParam(record: Record<string, unknown>, where: string): ParamDecl {
  const options = record["options"];
  if (!Array.isArray(options) || options.length === 0 || !options.every((o) => typeof o === "string")) {
    throw new CliError({ detail: `${where}: select param needs a non-empty string[] "options"` });
  }
  const fallback = record["default"];
  if (typeof fallback !== "string" || !options.includes(fallback)) {
    throw new CliError({ detail: `${where}: select param "default" must be one of its options` });
  }
  return { type: "select", options, default: fallback };
}

function textParam(record: Record<string, unknown>, where: string): ParamDecl {
  const fallback = record["default"];
  if (typeof fallback !== "string") throw new CliError({ detail: `${where}: text param "default" must be a string ("" for empty)` });
  const decl: ParamDecl = { type: "text", default: fallback };
  const { placeholder, multiline, maxLength } = record;
  if (placeholder !== undefined) {
    if (typeof placeholder !== "string") throw new CliError({ detail: `${where}: "placeholder" must be a string` });
    decl.placeholder = placeholder;
  }
  if (multiline !== undefined) {
    if (typeof multiline !== "boolean") throw new CliError({ detail: `${where}: "multiline" must be a boolean` });
    decl.multiline = multiline;
  }
  if (maxLength !== undefined) {
    if (typeof maxLength !== "number" || !Number.isInteger(maxLength) || maxLength < 1) throw new CliError({ detail: `${where}: "maxLength" must be a whole number of at least 1` });
    if (fallback.length > maxLength) throw new CliError({ detail: `${where}: "default" is longer than "maxLength"` });
    decl.maxLength = maxLength;
  }
  return decl;
}

function parseParam(raw: unknown, name: string): ParamDecl {
  const where = `params.${name}`;
  if (!isRecord(raw)) throw new CliError({ detail: `${where} must be an object` });
  const decl = parseParamKind(raw, where);
  for (const key of ["label", "hint"] as const) {
    const text = raw[key];
    if (text === undefined) continue;
    if (typeof text !== "string") throw new CliError({ detail: `${where}: "${key}" must be a string` });
    decl[key] = text;
  }
  const panel = raw["panel"];
  if (panel !== undefined) {
    if (typeof panel !== "boolean") throw new CliError({ detail: `${where}: "panel" must be a boolean` });
    decl.panel = panel;
  }
  return decl;
}

function parseParamKind(raw: Record<string, unknown>, where: string): ParamDecl {
  switch (raw["type"]) {
    case "number":
      return numberParam(raw, where);
    case "boolean":
      return booleanParam(raw, where);
    case "select":
      return selectParam(raw, where);
    case "text":
      return textParam(raw, where);
    case "trigger":
      return { type: "trigger" };
    default:
      throw new CliError({ detail: `${where}: "type" must be number|boolean|select|text|trigger` });
  }
}

function parseParamsDecl(raw: unknown): ParamsDecl {
  if (raw === undefined) return {};
  if (!isRecord(raw)) throw new CliError({ detail: '"params" export must be an object' });
  const decl: ParamsDecl = {};
  for (const [name, value] of Object.entries(raw)) {
    decl[name] = parseParam(value, name);
  }
  return decl;
}

function parseCanvas(raw: unknown): CanvasSize | undefined {
  if (raw === undefined) return undefined;
  if (!isRecord(raw)) throw new CliError({ detail: '"canvas" export must be { width, height }' });
  return {
    width: requireFiniteNumber({ record: raw, key: "width", where: "canvas" }),
    height: requireFiniteNumber({ record: raw, key: "height", where: "canvas" }),
  };
}

/** Validate a dynamically-imported module against the TEA contract. */
export function toTeaModule(mod: Record<string, unknown>): LoadedTeaModule {
  if (typeof mod["setup"] === "function") {
    throw new CliError({ detail: "this module exports setup(): the p5-style sketch form is retired. Write a TEA sketch: export canvas, init(u), update(model, msg, u) and draw(v, model, p) (canvas-loop docs, start)" });
  }
  const init = readFn<LoadedTeaModule["init"]>(mod, "init");
  const update = readFn<LoadedTeaModule["update"]>(mod, "update");
  const draw = readFn<LoadedTeaModule["draw"]>(mod, "draw");
  if (init === undefined || update === undefined || draw === undefined) {
    throw new CliError({ detail: "TEA sketch must export init(u), update(model, msg, u), and draw(v, model, p)" });
  }
  if (mod["sound"] !== undefined && typeof mod["sound"] !== "function") {
    throw new CliError({ detail: "the \"sound\" export must be a function sound(model, p) returning voices" });
  }
  const sound = readFn<NonNullable<LoadedTeaModule["sound"]>>(mod, "sound");
  if (mod["activity"] !== undefined && typeof mod["activity"] !== "function") {
    throw new CliError({ detail: "the \"activity\" export must be a function activity(model) returning an object" });
  }
  const activity = readFn<NonNullable<LoadedTeaModule["activity"]>>(mod, "activity");
  const read = readImagesExport(mod["images"]);
  if ("problem" in read) throw new CliError({ detail: read.problem });
  const { images } = read;
  const stillsRead = readStillsExport(mod["stills"]);
  if ("problem" in stillsRead) throw new CliError({ detail: stillsRead.problem });
  const { stills } = stillsRead;
  const { keys, gestures } = parseFigureInputs(mod["keys"], mod["gestures"]);
  // A `renderer` export (the marker of the move to the scene renderer) is ignored: every sketch draws on it.
  return {
    params: parseParamsDecl(mod["params"]), canvas: parseCanvas(mod["canvas"]), init, update, draw,
    ...(keys === undefined ? {} : { keys }), ...(gestures === undefined ? {} : { gestures }), ...(sound === undefined ? {} : { sound }), ...(activity === undefined ? {} : { activity }), ...(images === undefined ? {} : { images }), ...(stills === undefined ? {} : { stills }),
  };
}
