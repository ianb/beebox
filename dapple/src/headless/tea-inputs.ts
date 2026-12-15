import { clockInput, type Reading } from "../core/wall-clock.js";
import { parsePathInput } from "./mousepath.js";
import { checkParam } from "../browser/param-validate.js";
import { InputsFileError } from "./errors.js";
import { pinchProblem, wheelProblem } from "./gestures-decl.js";
import type { PointerDetails } from "../core/clicks.js";
import type { HtmlMsg, MouseButton, ParamDecl, ParamsDecl, PointerType } from "../core/tea.js";

/** One entry in a TEA inputs file: scripted input, a param edit, a button, or a snapshot. */
export type TeaScriptInput =
  | { tick: number; type: "clock"; instant: string; reading?: Reading }
  | ({ tick: number; type: "mousedown" | "mouseup" | "mousemove"; x?: number; y?: number; target?: string; quiet?: true; cancelled?: true } & PointerDetails)
  | { tick: number; type: "wheel"; x?: number; y?: number; target?: string; dx: number; dy: number }
  | { tick: number; type: "pinch"; x?: number; y?: number; target?: string; scale: number }
  | { tick: number; type: "mouseleave" }
  | { tick: number; type: "keydown" | "keyup"; key?: string }
  | { tick: number; type: "param"; name: string; value: number | boolean | string }
  | { tick: number; type: "button"; name: string }
  | { tick: number; type: "snapshot"; label?: string }
  | ({ tick: number } & HtmlMsg);

type Unstamped<T> = T extends unknown ? Omit<T, "tick"> & { tick?: never } : never;
export type SequenceStep = Unstamped<TeaScriptInput> | { type: "advance"; ticks: number; label?: string; tick?: never } | { type: "rest"; label?: string; tick?: never };
export type ScriptEntry = TeaScriptInput | SequenceStep;

export function isTimeline(inputs: readonly ScriptEntry[]): inputs is readonly TeaScriptInput[] {
  return inputs.length > 0 && inputs.every(e => e.tick !== undefined);
}

const MOUSE_TYPES: ReadonlySet<string> = new Set(["mousedown", "mouseup", "mousemove"]);
const KEY_TYPES: ReadonlySet<string> = new Set(["keydown", "keyup"]);

function isMouseType(type: string): type is MouseType {
  return MOUSE_TYPES.has(type);
}
function isKeyType(type: string): type is KeyType {
  return KEY_TYPES.has(type);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readTick(record: Record<string, unknown>, where: string): number {
  const tick = record["tick"];
  if (typeof tick !== "number" || !Number.isSafeInteger(tick) || tick < 0) {
    throw new InputsFileError({ detail: `${where}: "tick" must be a non-negative integer` });
  }
  return tick;
}

function readOptionalNumber(params: { record: Record<string, unknown>; key: string; where: string }): number | undefined {
  const { record, key, where } = params;
  const value = record[key];
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new InputsFileError({ detail: `${where}: "${key}" must be a finite number` });
  }
  return value;
}

function readName(record: Record<string, unknown>, where: string): string {
  const name = record["name"];
  if (typeof name !== "string" || name.length === 0) {
    throw new InputsFileError({ detail: `${where}: "name" must be a non-empty string` });
  }
  return name;
}

function lookupParam(params: { decl: ParamsDecl; name: string; where: string }): ParamDecl {
  const { decl, name, where } = params;
  const found = Object.hasOwn(decl, name) ? decl[name] : undefined;
  if (found === undefined) {
    throw new InputsFileError({ detail: `${where}: no declared param named "${name}"` });
  }
  return found;
}

function validateParamValue(params: { param: ParamDecl; name: string; value: unknown; where: string }): number | boolean | string {
  const { param, name, value, where } = params;
  switch (param.type) {
    case "button":
      throw new InputsFileError({
        detail: `${where}: "${name}" is a button — use { "type": "button", "name": "${name}" }, not a param value`,
      });
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new InputsFileError({ detail: `${where}: param "${name}" expects a finite number` });
      }
      return value;
    case "boolean":
      if (typeof value !== "boolean") {
        throw new InputsFileError({ detail: `${where}: param "${name}" expects a boolean` });
      }
      return value;
    case "select":
      if (typeof value !== "string" || !param.options.includes(value)) {
        throw new InputsFileError({
          detail: `${where}: param "${name}" expects one of ${param.options.map((o) => `"${o}"`).join(", ")}`,
        });
      }
      return value;
    case "text": {
      const check = typeof value === "string" ? checkParam(param, value) : { ok: false as const, reason: "expects a string" };
      if (!check.ok) throw new InputsFileError({ detail: `${where}: param "${name}" ${check.reason}` });
      return check.value;
    }
  }
}

function parseParamInput(params: { record: Record<string, unknown>; tick: number; decl: ParamsDecl; where: string }): TeaScriptInput {
  const { record, tick, decl, where } = params;
  const name = readName(record, where);
  const param = lookupParam({ decl, name, where });
  const value = validateParamValue({ param, name, value: record["value"], where });
  return { tick, type: "param", name, value };
}

function parseButtonInput(params: { record: Record<string, unknown>; tick: number; decl: ParamsDecl; where: string }): TeaScriptInput {
  const { record, tick, decl, where } = params;
  const name = readName(record, where);
  const param = lookupParam({ decl, name, where });
  if (param.type !== "button") {
    throw new InputsFileError({ detail: `${where}: param "${name}" is a ${param.type}, not a button` });
  }
  return { tick, type: "button", name };
}

type MouseType = "mousedown" | "mouseup" | "mousemove";
type KeyType = "keydown" | "keyup";

function parseKeyInput(params: { record: Record<string, unknown>; tick: number; type: KeyType; where: string }): TeaScriptInput {
  const { record, tick, type, where } = params;
  const key = record["key"];
  if (key !== undefined && typeof key !== "string") {
    throw new InputsFileError({ detail: `${where}: "key" must be a string` });
  }
  const input: TeaScriptInput = { tick, type };
  if (key !== undefined) input.key = key;
  return input;
}

const POINTER_TYPES: readonly string[] = ["mouse", "touch", "pen"] satisfies readonly PointerType[];
const BUTTONS: readonly string[] = ["left", "middle", "right", "back", "forward"] satisfies readonly MouseButton[];
const isPointerType = (v: unknown): v is PointerType => typeof v === "string" && POINTER_TYPES.includes(v);
const isButton = (v: unknown): v is MouseButton => typeof v === "string" && BUTTONS.includes(v);

/** The reserved pointer keys of a mouse entry, checked: a wrong type or value names the key; `button` only on a press or release. */
function readDetails(record: Record<string, unknown>, at: { where: string; press: boolean }): PointerDetails {
  const { where } = at;
  const out: PointerDetails = {};
  for (const key of ["shift", "alt", "ctrl", "meta"] as const) {
    const v = record[key];
    if (v === undefined) continue;
    if (typeof v !== "boolean") throw new InputsFileError({ detail: `${where}: "${key}" must be true or false` });
    out[key] = v;
  }
  const { pointerType, button } = record;
  if (pointerType !== undefined) {
    if (!isPointerType(pointerType)) throw new InputsFileError({ detail: `${where}: "pointerType" must be one of ${POINTER_TYPES.join(", ")}` });
    out.pointerType = pointerType;
  }
  if (button !== undefined) {
    if (!at.press) throw new InputsFileError({ detail: `${where}: "button" is for a mousedown or mouseup; a move has no button` });
    if (!isButton(button)) throw new InputsFileError({ detail: `${where}: "button" must be one of ${BUTTONS.join(", ")}` });
    out.button = button;
  }
  return out;
}

function parseMouseInput(params: { record: Record<string, unknown>; tick: number; type: MouseType; where: string }): TeaScriptInput {
  const { record, tick, type, where } = params;
  const x = readOptionalNumber({ record, key: "x", where });
  const y = readOptionalNumber({ record, key: "y", where });
  const details = readDetails(record, { where, press: type !== "mousemove" });
  const { cancelled } = record;
  if (cancelled !== undefined && (type !== "mouseup" || cancelled !== true)) throw new InputsFileError({ detail: `${where}: "cancelled" is true on a mouseup whose press was cancelled, and absent otherwise` });
  const more = { ...details, ...(cancelled === true ? { cancelled: true as const } : {}) };
  const target = record["target"];
  if (target === undefined) {
    const input: TeaScriptInput = { tick, type, ...more };
    if (x !== undefined) input.x = x;
    if (y !== undefined) input.y = y;
    return input;
  }
  if (typeof target !== "string" || target.length === 0) throw new InputsFileError({ detail: `${where}: "target" must be a non-empty string` });
  // Aiming by name picks the point; a given x or y would be a second answer.
  if (x !== undefined || y !== undefined) throw new InputsFileError({ detail: `${where}: give "target" or "x" and "y", not both` });
  return { tick, type, target, ...more };
}

/** Where a gesture line is: both `x` and `y`, or a `target`, never one coordinate alone and never both forms. */
function readGesturePoint(record: Record<string, unknown>, where: string): { x: number; y: number } | { target: string } {
  const x = readOptionalNumber({ record, key: "x", where });
  const y = readOptionalNumber({ record, key: "y", where });
  const target = record["target"];
  if (target !== undefined) {
    if (typeof target !== "string" || target.length === 0) throw new InputsFileError({ detail: `${where}: "target" must be a non-empty string` });
    if (x !== undefined || y !== undefined) throw new InputsFileError({ detail: `${where}: give "target" or "x" and "y", not both` });
    return { target };
  }
  if (x === undefined || y === undefined) throw new InputsFileError({ detail: `${where}: a ${String(record["type"])} needs both "x" and "y", or a "target" to aim at` });
  return { x, y };
}

/** `{ tick, type: "wheel", x, y, dx?, dy? }` or `{ tick, type: "pinch", target, scale }`. */
function parseGestureInput(params: { record: Record<string, unknown>; tick: number; type: "wheel" | "pinch"; where: string }): TeaScriptInput {
  const { record, tick, type, where } = params;
  const at = readGesturePoint(record, where);
  if (type === "wheel") {
    const dx = readOptionalNumber({ record, key: "dx", where }) ?? 0;
    const dy = readOptionalNumber({ record, key: "dy", where }) ?? 0;
    const problem = wheelProblem({ dx, dy });
    if (problem !== undefined) throw new InputsFileError({ detail: `${where}: ${problem}` });
    return { tick, type, ...at, dx, dy };
  }
  const scale = readOptionalNumber({ record, key: "scale", where }) ?? Number.NaN;
  const problem = pinchProblem(scale);
  if (problem !== undefined) throw new InputsFileError({ detail: `${where}: ${problem}` });
  return { tick, type, ...at, scale };
}

function parseLeaveInput(params: { record: Record<string, unknown>; tick: number; where: string }): TeaScriptInput {
  const { record, tick, where } = params;
  const extra = Object.keys(record).filter((key) => key !== "tick" && key !== "type");
  if (extra.length > 0) throw new InputsFileError({ detail: `${where}: a mouseleave has no position or target, only "tick" and "type"; got ${extra.map((k) => `"${k}"`).join(", ")}` });
  return { tick, type: "mouseleave" };
}

const HTML_EVENTS: readonly HtmlMsg["event"][] = ["press", "link", "close"];

/**
 * `{ tick, type: "html", event, key, msg? }` (plan:dapple-html-layer): the message's own shape, as a browser
 * records a press, a `#msg:` link or a close. Only the shape is checked; whether the tick drew that key is the runner's.
 */
function parseHtmlInput(params: { record: Record<string, unknown>; tick: number; where: string }): TeaScriptInput {
  const { record, tick, where } = params;
  const event = HTML_EVENTS.find((e) => e === record["event"]);
  if (event === undefined) throw new InputsFileError({ detail: `${where}: an html line's "event" must be ${HTML_EVENTS.map((e) => `"${e}"`).join(", ")}` });
  const key = record["key"];
  if (typeof key !== "string" || key.length === 0) throw new InputsFileError({ detail: `${where}: an html line needs "key", the popup or button it acts on` });
  const allowed = ["tick", "type", "event", "key", ...(event === "link" ? ["msg"] : []), "handled", "changed", "summary"];
  const extra = Object.keys(record).filter((k) => !allowed.includes(k));
  if (extra.length > 0) throw new InputsFileError({ detail: `${where}: an html ${event} line takes "tick", "type", "event", "key"${event === "link" ? ', "msg"' : ""}; got ${extra.map((k) => `"${k}"`).join(", ")}` });
  if (event !== "link") return { tick, type: "html", event, key };
  const msg = record["msg"];
  if (typeof msg !== "string") throw new InputsFileError({ detail: `${where}: an html link line needs "msg", the text after #msg: in the link` });
  return { tick, type: "html", event, key, msg };
}

function parseSnapshotInput(params: { record: Record<string, unknown>; tick: number; where: string }): TeaScriptInput {
  const { record, tick, where } = params;
  const label = record["label"];
  if (label !== undefined && typeof label !== "string") {
    throw new InputsFileError({ detail: `${where}: "label" must be a string` });
  }
  const input: TeaScriptInput = { tick, type: "snapshot" };
  if (label !== undefined) input.label = label;
  return input;
}

function parseOne(params: { raw: unknown; index: number; decl: ParamsDecl }): TeaScriptInput | TeaScriptInput[] {
  const { raw, index, decl } = params;
  const where = `input[${index}]`;
  if (!isRecord(raw)) throw new InputsFileError({ detail: `${where} must be an object` });
  // MIGRATION-HINT
  if (Object.hasOwn(raw, "frame")) throw new InputsFileError({ detail: where + ': "frame" was renamed to "tick"' });
  // MIGRATION-HINT
  if (raw["type"] === "mousepath" && Object.hasOwn(raw, "frames")) throw new InputsFileError({ detail: where + ': mousepath "frames" was renamed to "ticks"' });
  // The file's date, not an input (inputs-file.ts reads it).
  if (raw["type"] === "today") return [];
  const tick = readTick(raw, where);
  const type = raw["type"];
  if (typeof type !== "string") throw new InputsFileError({ detail: `${where}: "type" must be a string` });
  if (type === "clock") return { type, tick, ...clockInput(raw) };
  if (type === "param") return parseParamInput({ record: raw, tick, decl, where });
  // MIGRATION-HINT
  if (type === "trigger") throw new InputsFileError({ detail: `${where}: type "trigger" was renamed to "button"` });
  if (type === "button") return parseButtonInput({ record: raw, tick, decl, where });
  if (type === "snapshot") return parseSnapshotInput({ record: raw, tick, where });
  if (type === "mouseleave") return parseLeaveInput({ record: raw, tick, where });
  if (type === "mousepath") return parsePathInput({ record: raw, tick, where, details: readDetails(raw, { where, press: false }) });
  if (isMouseType(type)) return parseMouseInput({ record: raw, tick, type, where });
  if (isKeyType(type)) return parseKeyInput({ record: raw, tick, type, where });
  if (type === "wheel" || type === "pinch") return parseGestureInput({ record: raw, tick, type, where });
  if (type === "html") return parseHtmlInput({ record: raw, tick, where });
  throw new InputsFileError({
    detail: `${where}: "type" must be one of mousedown|mouseup|mousemove|mousepath|mouseleave|keydown|keyup|wheel|pinch|html|param|button|snapshot|clock|today`,
  });
}

/** The inputs of an inputs file, its `today` line skipped: `parseTeaScript` reads that line. */
export function parseInputLines(raw: unknown, decl: ParamsDecl): ScriptEntry[] {
  if (!Array.isArray(raw)) {
    throw new InputsFileError({ detail: "top level must be a JSON array of inputs" });
  }
  let timeline: boolean | undefined;
  return raw.flatMap((entry: unknown, index): ScriptEntry[] => {
    if (!isRecord(entry) || entry["type"] === "today") return [parseOne({ raw: entry, index, decl })].flat();
    const where = `input[${index}]`;
    timeline ??= "tick" in entry;
    if (timeline !== ("tick" in entry)) throw new InputsFileError({ detail: `${where}: cannot mix a sequence and a timeline. Give every entry a tick or omit all ticks.` });
    if (timeline) return [parseOne({ raw: entry, index, decl })].flat();
    const { type, ticks, label } = entry;
    if (type === "advance" || type === "rest") {
      const allowed = type === "advance" ? ["type", "ticks", "label"] : ["type", "label"];
      if (Object.keys(entry).some(k => !allowed.includes(k)) || (label !== undefined && typeof label !== "string")) {
        throw new InputsFileError({ detail: `${where}: ${type} takes ${allowed.join(", ")} with an optional string label` });
      }
      const named = label === undefined ? {} : { label };
      if (type === "rest") return [{ type, ...named }];
      if (typeof ticks !== "number" || !Number.isSafeInteger(ticks) || ticks < 1) throw new InputsFileError({ detail: `${where}: advance needs a positive integer "ticks"` });
      return [{ type, ticks, ...named }];
    }
    // MIGRATION-HINT
    if (type === "mousepath" && "frames" in entry) return [parseOne({ raw: entry, index, decl })].flat();
    const parsed = type === "mousepath"
      ? parsePathInput({ record: entry, tick: 0, where, details: readDetails(entry, { where, press: false }), sequence: true })
      : parseOne({ raw: { ...entry, tick: 0 }, index, decl });
    return [parsed].flat().map(({ tick: _tick, ...action }) => action);
  });
}

/**
 * Validate and normalize a TEA inputs JSON array against the figure's param
 * declaration; a `mousepath` becomes its moves, in its place in file order. A
 * file with a `today` line (a recording) is refused: its date would be lost.
 */
export function parseTeaInputs(raw: unknown, decl: ParamsDecl): ScriptEntry[] {
  const today = Array.isArray(raw) ? raw.findIndex((entry) => isRecord(entry) && entry["type"] === "today") : -1;
  if (today >= 0) throw new InputsFileError({ detail: `input[${today}] is a "today" line, the date the recording ran on: read the file with parseTeaScript and give its today to the run` });
  if (Array.isArray(raw) && raw.some(entry => isRecord(entry) && ["motion", "clock-start"].includes(String(entry["type"])))) throw new InputsFileError({ detail: "use parseTeaScript to preserve the motion preference or initial clock" });
  return parseInputLines(raw, decl);
}

/** Group inputs by tick, preserving file order within each tick. */
export function bucketTeaByTick(inputs: readonly TeaScriptInput[]): Map<number, TeaScriptInput[]> {
  const byTick = new Map<number, TeaScriptInput[]>();
  for (const input of inputs) {
    const list = byTick.get(input.tick);
    if (list === undefined) byTick.set(input.tick, [input]);
    else list.push(input);
  }
  return byTick;
}
