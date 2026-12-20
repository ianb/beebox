import { checkMissingUpdate } from "./input-gate.js";
import { CliError } from "./errors.js";
import type { SizeExport } from "../core/figure-size.js";
import { readImagesExport } from "../scene/images/preload.js";
import { parseKeysDecl } from "./keys-decl.js";
import { parseGesturesDecl } from "./gestures-decl.js";
import type { Wake, AcceptsDecl, Voice, GesturesDecl, KeysDecl, ClickMsg, Msg, ParamDecl, ParamsDecl, ParamValues, UpdateTools, DrawTools } from "../core/tea.js";

/**
 * A TEA figure module after validation; the model is opaque to the runtime.
 * Defined HERE (the loader that produces it) rather than in tea-runtime/runner.ts so
 * that consumers of the validator — including the browser mount, whose type
 * graph must stay free of the node/napi-typed runner — never pull tea-runtime
 * into their program.
 */
export interface LoadedTeaModule {
  inputVersion?: 1;
  accepts?: AcceptsDecl;
  params: ParamsDecl;
  /** The `size` export: a size, or a function of the starting params. Read it with `figureSize` (core/figure-size.ts). */
  size: SizeExport | undefined;
  /** The keys the figure uses in a page (`undefined`: none). */
  keys?: KeysDecl;
  /** The wheel and pinch gestures the figure takes in a page (`undefined`: none). */
  gestures?: GesturesDecl;
  /** The image files `d.image` draws, as bytes; decoded before `init` (scene/images/preload.ts). */
  images?: Readonly<Record<string, Uint8Array>>;
  init(u: UpdateTools): unknown;
  update(model: unknown, msg: Msg | ClickMsg, u: UpdateTools): unknown;
  draw(d: DrawTools, model: unknown, p: ParamValues<ParamsDecl>): unknown;
  wake?: (model: unknown, p: ParamValues<ParamsDecl>) => Wake;
  sound?: (model: unknown, p: ParamValues<ParamsDecl>) => readonly Voice[];
  summary?: (model: unknown) => Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readFn<T>(mod: object, name: string): T | undefined {
  const value: unknown = Reflect.get(mod, name);
  if (typeof value !== "function") return undefined;
  // eslint-disable-next-line no-restricted-syntax -- parse boundary: dynamic figure exports are `unknown`; validated typeof === "function" above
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
  return { type: "select", options: [...options], default: fallback };
}

/** A text param's `suggestions`: a non-empty list of distinct strings, each one a value the box would accept. */
function textSuggestions(raw: unknown, a: { where: string; multiline: boolean; maxLength: number | undefined }): string[] {
  const { where, maxLength } = a;
  if (a.multiline) throw new CliError({ detail: `${where}: "suggestions" cannot be combined with "multiline": a multi-line box has no list to offer. Remove one of the two` });
  if (!Array.isArray(raw) || raw.length === 0 || !raw.every((s): s is string => typeof s === "string")) throw new CliError({ detail: `${where}: "suggestions" must be a non-empty list of strings` });
  if (new Set(raw).size !== raw.length) throw new CliError({ detail: `${where}: "suggestions" must be distinct` });
  const long = maxLength === undefined ? undefined : raw.find((s) => s.length > maxLength);
  if (long !== undefined) throw new CliError({ detail: `${where}: the suggestion ${JSON.stringify(long)} is longer than "maxLength" ${String(maxLength)}` });
  return [...raw];
}

function textParam(record: Record<string, unknown>, where: string): ParamDecl {
  const fallback = record["default"];
  if (typeof fallback !== "string") throw new CliError({ detail: `${where}: text param "default" must be a string ("" for empty)` });
  const decl: ParamDecl = { type: "text", default: fallback };
  const { placeholder, multiline, maxLength, suggestions } = record;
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
  if (suggestions !== undefined) decl.suggestions = textSuggestions(suggestions, { where, multiline: decl.multiline === true, maxLength: decl.maxLength });
  return decl;
}

function parseParam(raw: unknown, name: string): ParamDecl {
  const where = `params.${name}`;
  if (!isRecord(raw)) throw new CliError({ detail: `${where} must be an object` });
  const decl = parseParamKind(raw, where);
  const fields = {
    number: ["min", "max", "step", "control"], boolean: [], select: ["options"],
    text: ["placeholder", "multiline", "maxLength", "suggestions"], button: [],
  };
  const allowed = ["type", "label", "hint", "panel", ...fields[decl.type]];
  if (decl.type !== "button") {
    allowed.push("default", "notify");
    if ("notify" in raw) {
      if (raw["notify"] !== true) throw new CliError({ detail: `${where}.notify must be true or omitted` });
      decl.notify = true;
    }
  }
  only(raw, allowed, where);
  if (decl.type === "number" && (decl.min > decl.default || decl.default > decl.max || (decl.step ?? 1) <= 0)) {
    throw new CliError({ detail: `${where}: expected min <= default <= max and a positive step` });
  }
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
    case "button":
      return { type: "button" };
    default:
      throw new CliError({ detail: `${where}: "type" must be number|boolean|select|text|button` });
  }
}

function parseParamsDecl(raw: unknown): ParamsDecl {
  if (raw === undefined) return {};
  if (!isRecord(raw) || Array.isArray(raw)) throw new CliError({ detail: "accepts.params must be an object" });
  const decl: ParamsDecl = {};
  for (const [name, value] of Object.entries(raw)) {
    if (!name || name === "__proto__") throw new CliError({ detail: `invalid param name "${name}"` });
    decl[name] = parseParam(value, name);
  }
  return decl;
}

function only(record: Record<string, unknown>, ...[allowed, where]: [readonly string[], string]): void {
  for (const key of Object.keys(record)) {
    if (!allowed.includes(key)) throw new CliError({ detail: `unknown field ${where}.${key}` });
  }
}

function checkData(value: unknown, path: Set<object>): void {
  if (typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) return;
  const array = Array.isArray(value);
  if (!isRecord(value) || path.has(value) || (!array && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    throw new CliError({ detail: "accepts must be plain JSON data" });
  }
  if (array && (Object.keys(value).length !== value.length || Object.keys(value).some((k, i) => k !== String(i)))) {
    throw new CliError({ detail: "accepts must be plain JSON data" });
  }
  path.add(value);
  for (const key of Reflect.ownKeys(value)) {
    if (array && key === "length") continue;
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== "string" || !field?.enumerable || !("value" in field)) throw new CliError({ detail: "accepts must be plain JSON data" });
    checkData(field.value, path);
  }
  path.delete(value);
}

function immutable<T>(value: T): T {
  if (isRecord(value)) {
    for (const child of Object.values(value)) immutable(child);
    Object.freeze(value);
  }
  return value;
}

function list<const T extends string>(raw: unknown, ...[name, choices]: [string, readonly T[]]): T[] {
  const result: T[] = [];
  if (!Array.isArray(raw) || raw.length === 0) throw new CliError({ detail: `accepts.${name} must be a non-empty list` });
  for (const item of raw) {
    const found = choices.find((v) => v === item);
    if (!found || result.includes(found)) throw new CliError({ detail: `accepts.${name}: expected distinct values from ${choices.join(", ")}` });
    result.push(found);
  }
  return result;
}

/** Single declaration reader for the runtime loaders and the literal type check.
 * Already loaded modules have derived params, keys and gestures. Ignore those copies. */
export function parseDeclaration(mod: object, loaded?: boolean) {
  const raw: unknown = loaded || Object.hasOwn(mod, "accepts") ? Reflect.get(mod, "accepts") : {};
  if (!isRecord(raw) || Array.isArray(raw)) throw new CliError({ detail: "accepts must be an object" });
  checkData(raw, new Set());
  only(raw, ["time", "pointer", "keys", "html", "params", "clock", "hint", "hintCorner", "seed", "motion", "wheel", "pinch"], "accepts");
  const { keys, gestures, cue } = engagement(raw);
  const params = parseParamsDecl(raw["params"]);
  const accepts = { ...inputFields(raw, params), ...cue };
  const modes = accepts.pointer?.filter(p => p !== "hover") ?? [];
  if (modes.length > 1 && (modes.includes("drag") || modes.includes("click"))) throw new CliError({ detail: "accepts.pointer: drag and click each combine only with hover" });
  return immutable({ inputVersion: 1 as const, accepts, params, keys, gestures });
}

function engagement(raw: Record<string, unknown>) {
  const { hint, hintCorner } = raw;
  const use = ["wheel", "pinch"].filter((key) => raw[key]);
  const cue = { hint, hintCorner };
  const keys = raw["keys"] === undefined ? undefined : parseKeysDecl({ use: raw["keys"], ...cue }, "accepts.keys");
  const gestures = use.length === 0 ? undefined : parseGesturesDecl({ use, ...(!keys && cue) }, "accepts");
  if (Array.isArray(raw["keys"]) && new Set(raw["keys"]).size !== raw["keys"].length) throw new CliError({ detail: "accepts.keys must be distinct" });
  if ((hint !== undefined || hintCorner !== undefined) && !keys && !gestures) throw new CliError({ detail: "accepts.hint and hintCorner need keys or gestures" });
  const text = keys?.hint ?? gestures?.hint;
  const corner = keys?.hintCorner ?? gestures?.hintCorner;
  return { keys, gestures, cue: {
    ...(keys && { keys: keys.use }),
    ...(text !== undefined && { hint: text }),
    ...(corner && { hintCorner: corner }),
  } };
}

function inputFields(raw: Record<string, unknown>, params: ParamsDecl): AcceptsDecl {
  const { time = "none", clock } = raw;
  if (time !== "none" && time !== "always" && time !== "request") throw new CliError({ detail: "accepts.time must be none, always or request" });
  if (clock !== undefined && clock !== "date" && clock !== "hour" && clock !== "minute" && clock !== "second") {
    throw new CliError({ detail: "accepts.clock must be date, hour, minute or second" });
  }
  for (const key of ["wheel", "pinch", "seed", "motion"]) {
    if (key in raw && raw[key] !== true) throw new CliError({ detail: `accepts.${key} must be true or omitted` });
  }
  const pointer = raw["pointer"] === undefined ? undefined : list(raw["pointer"], "pointer", ["down", "up", "drag", "hover", "click"]);
  const html = raw["html"] === undefined ? undefined : list(raw["html"], "html", ["press", "link", "close"]);
  return {
    time, ...(pointer && { pointer }), ...(html && { html }),
    ...(raw["params"] !== undefined && { params }), ...(clock && { clock }),
    ...(raw["wheel"] === true && { wheel: true }), ...(raw["pinch"] === true && { pinch: true }),
    ...(raw["seed"] === true && { seed: true }), ...(raw["motion"] === true && { motion: true }),
  };
}

function parseSize(raw: unknown): SizeExport | undefined {
  if (raw === undefined) return undefined;
  // A function of the starting params: `figureSize` calls it and checks what it returns.
  // eslint-disable-next-line no-restricted-syntax -- a loaded module's export is untyped; figureSize validates the result
  if (typeof raw === "function") return raw as Extract<SizeExport, (...args: never[]) => unknown>;
  if (!isRecord(raw)) throw new CliError({ detail: '"size" export must be { width, height }, or a function of the starting params that returns one' });
  return {
    width: requireFiniteNumber({ record: raw, key: "width", where: "size" }),
    height: requireFiniteNumber({ record: raw, key: "height", where: "size" }),
  };
}

// Stable defaults keep a still figure mounted across React renders.
function noModel(): undefined { return undefined; }
function unchanged(model: unknown): unknown { return model; }

function figureFunctions(mod: object, accepts: AcceptsDecl) {
  const draw = readFn<LoadedTeaModule["draw"]>(mod, "draw");
  if (!draw) throw new CliError({ detail: "TEA figure must export draw(d, model, p)" });
  const init = readFn<LoadedTeaModule["init"]>(mod, "init");
  const update = readFn<LoadedTeaModule["update"]>(mod, "update");
  if (!init && Object.hasOwn(mod, "init")) throw new CliError({ detail: 'the "init" export must be a function' });
  if (!update) checkMissingUpdate(accepts);
  if (!update && Object.hasOwn(mod, "update")) throw new CliError({ detail: 'the "update" export must be a function' });
  const wake: unknown = Reflect.get(mod, "wake");
  if (accepts.time === "request" ? typeof wake !== "function" : wake !== undefined) {
    throw new CliError({ detail: 'export wake(model, params) exactly when accepts.time is "request"' });
  }
  return { init: init ?? noModel, update: update ?? unchanged, draw };
}

/** Hosts also accept already loaded modules. Rebuild the aliases together
 * so a stale keys, gestures or params copy can never grant a capability. */
export function runtimeModule<T extends { draw: unknown; accepts?: AcceptsDecl; inputVersion?: 1; params?: ParamsDecl; keys?: KeysDecl; gestures?: GesturesDecl }>(mod: T) {
  const { keys: _keys, gestures: _gestures, params: _params, accepts: _accepts, ...rest } = mod;
  const { keys, gestures, params, inputVersion, accepts } = parseDeclaration(mod, mod.inputVersion === 1);
  return { ...rest, ...figureFunctions(mod, accepts), params, inputVersion, accepts, ...(keys && { keys }), ...(gestures && { gestures }) };
}

/** Validate a dynamically-imported module against the TEA contract. */
export function toTeaModule(mod: Record<string, unknown>): LoadedTeaModule {
  const { keys, gestures, params, inputVersion, accepts } = parseDeclaration(mod);
  const { init, update, draw } = figureFunctions(mod, accepts);
  if (mod["sound"] !== undefined && typeof mod["sound"] !== "function") {
    throw new CliError({ detail: "the \"sound\" export must be a function sound(model, p) returning voices" });
  }
  const sound = readFn<NonNullable<LoadedTeaModule["sound"]>>(mod, "sound");
  if (mod["summary"] !== undefined && typeof mod["summary"] !== "function") {
    throw new CliError({ detail: "the \"summary\" export must be a function summary(model) returning an object" });
  }
  const summary = readFn<NonNullable<LoadedTeaModule["summary"]>>(mod, "summary");
  const read = readImagesExport(mod["images"]);
  if ("problem" in read) throw new CliError({ detail: read.problem });
  const { images } = read;
  const wake = readFn<NonNullable<LoadedTeaModule["wake"]>>(mod, "wake");
  // A `renderer` export (the marker of the move to the scene renderer) is ignored: every figure draws on it.
  return {
    inputVersion, ...(wake && { wake }), accepts, params, size: parseSize(mod["size"]), init, update, draw,
    ...(keys === undefined ? {} : { keys }), ...(gestures === undefined ? {} : { gestures }), ...(sound === undefined ? {} : { sound }), ...(summary === undefined ? {} : { summary }), ...(images === undefined ? {} : { images }),
  };
}
