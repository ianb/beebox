import { checkParam } from "../browser/param-validate.js";
import { EventScriptError } from "./errors.js";
import { pinchProblem, wheelProblem } from "./gestures-decl.js";
import type { PointerDetails } from "../core/clicks.js";
import type { HtmlMsg, MouseButton, ParamDecl, ParamsDecl, PointerType } from "../core/tea.js";

/** One entry in a TEA events script: scripted input, a param edit, a trigger, or a snapshot. */
export type TeaScriptEvent =
  | ({ frame: number; type: "mousedown" | "mouseup" | "mousemove"; x?: number; y?: number; target?: string; quiet?: true; cancelled?: true } & PointerDetails)
  | { frame: number; type: "wheel"; x?: number; y?: number; target?: string; dx: number; dy: number }
  | { frame: number; type: "pinch"; x?: number; y?: number; target?: string; scale: number }
  | { frame: number; type: "mouseleave" }
  | { frame: number; type: "keydown" | "keyup"; key?: string }
  | { frame: number; type: "param"; name: string; value: number | boolean | string }
  | { frame: number; type: "trigger"; name: string }
  | { frame: number; type: "snapshot"; label?: string }
  | ({ frame: number } & HtmlMsg);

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

function readFrame(record: Record<string, unknown>, where: string): number {
  const frame = record["frame"];
  if (typeof frame !== "number" || !Number.isInteger(frame) || frame < 0) {
    throw new EventScriptError({ detail: `${where}: "frame" must be a non-negative integer` });
  }
  return frame;
}

function readOptionalNumber(params: { record: Record<string, unknown>; key: string; where: string }): number | undefined {
  const { record, key, where } = params;
  const value = record[key];
  if (value === undefined) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new EventScriptError({ detail: `${where}: "${key}" must be a finite number` });
  }
  return value;
}

function readName(record: Record<string, unknown>, where: string): string {
  const name = record["name"];
  if (typeof name !== "string" || name.length === 0) {
    throw new EventScriptError({ detail: `${where}: "name" must be a non-empty string` });
  }
  return name;
}

function lookupParam(params: { decl: ParamsDecl; name: string; where: string }): ParamDecl {
  const { decl, name, where } = params;
  const found = decl[name];
  if (found === undefined) {
    throw new EventScriptError({ detail: `${where}: no declared param named "${name}"` });
  }
  return found;
}

function validateParamValue(params: { param: ParamDecl; name: string; value: unknown; where: string }): number | boolean | string {
  const { param, name, value, where } = params;
  switch (param.type) {
    case "trigger":
      throw new EventScriptError({
        detail: `${where}: "${name}" is a trigger — use { "type": "trigger", "name": "${name}" }, not a param value`,
      });
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new EventScriptError({ detail: `${where}: param "${name}" expects a finite number` });
      }
      return value;
    case "boolean":
      if (typeof value !== "boolean") {
        throw new EventScriptError({ detail: `${where}: param "${name}" expects a boolean` });
      }
      return value;
    case "select":
      if (typeof value !== "string" || !param.options.includes(value)) {
        throw new EventScriptError({
          detail: `${where}: param "${name}" expects one of ${param.options.map((o) => `"${o}"`).join(", ")}`,
        });
      }
      return value;
    case "text": {
      const check = typeof value === "string" ? checkParam(param, value) : { ok: false as const, reason: "expects a string" };
      if (!check.ok) throw new EventScriptError({ detail: `${where}: param "${name}" ${check.reason}` });
      return check.value;
    }
  }
}

function parseParamEvent(params: { record: Record<string, unknown>; frame: number; decl: ParamsDecl; where: string }): TeaScriptEvent {
  const { record, frame, decl, where } = params;
  const name = readName(record, where);
  const param = lookupParam({ decl, name, where });
  const value = validateParamValue({ param, name, value: record["value"], where });
  return { frame, type: "param", name, value };
}

function parseTriggerEvent(params: { record: Record<string, unknown>; frame: number; decl: ParamsDecl; where: string }): TeaScriptEvent {
  const { record, frame, decl, where } = params;
  const name = readName(record, where);
  const param = lookupParam({ decl, name, where });
  if (param.type !== "trigger") {
    throw new EventScriptError({ detail: `${where}: param "${name}" is a ${param.type}, not a trigger` });
  }
  return { frame, type: "trigger", name };
}

type MouseType = "mousedown" | "mouseup" | "mousemove";
type KeyType = "keydown" | "keyup";

function parseKeyEvent(params: { record: Record<string, unknown>; frame: number; type: KeyType; where: string }): TeaScriptEvent {
  const { record, frame, type, where } = params;
  const key = record["key"];
  if (key !== undefined && typeof key !== "string") {
    throw new EventScriptError({ detail: `${where}: "key" must be a string` });
  }
  const event: TeaScriptEvent = { frame, type };
  if (key !== undefined) event.key = key;
  return event;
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
    if (typeof v !== "boolean") throw new EventScriptError({ detail: `${where}: "${key}" must be true or false` });
    out[key] = v;
  }
  const { pointerType, button } = record;
  if (pointerType !== undefined) {
    if (!isPointerType(pointerType)) throw new EventScriptError({ detail: `${where}: "pointerType" must be one of ${POINTER_TYPES.join(", ")}` });
    out.pointerType = pointerType;
  }
  if (button !== undefined) {
    if (!at.press) throw new EventScriptError({ detail: `${where}: "button" is for a mousedown or mouseup; a move has no button` });
    if (!isButton(button)) throw new EventScriptError({ detail: `${where}: "button" must be one of ${BUTTONS.join(", ")}` });
    out.button = button;
  }
  return out;
}

function parseMouseEvent(params: { record: Record<string, unknown>; frame: number; type: MouseType; where: string }): TeaScriptEvent {
  const { record, frame, type, where } = params;
  const x = readOptionalNumber({ record, key: "x", where });
  const y = readOptionalNumber({ record, key: "y", where });
  const details = readDetails(record, { where, press: type !== "mousemove" });
  const { cancelled } = record;
  if (cancelled !== undefined && (type !== "mouseup" || cancelled !== true)) throw new EventScriptError({ detail: `${where}: "cancelled" is true on a mouseup whose press was cancelled, and absent otherwise` });
  const more = { ...details, ...(cancelled === true ? { cancelled: true as const } : {}) };
  const target = record["target"];
  if (target === undefined) {
    const event: TeaScriptEvent = { frame, type, ...more };
    if (x !== undefined) event.x = x;
    if (y !== undefined) event.y = y;
    return event;
  }
  if (typeof target !== "string" || target.length === 0) throw new EventScriptError({ detail: `${where}: "target" must be a non-empty string` });
  // Aiming by name picks the point; a given x or y would be a second answer.
  if (x !== undefined || y !== undefined) throw new EventScriptError({ detail: `${where}: give "target" or "x" and "y", not both` });
  return { frame, type, target, ...more };
}

/** Where a gesture line is: both `x` and `y`, or a `target`, never one coordinate alone and never both forms. */
function readGesturePoint(record: Record<string, unknown>, where: string): { x: number; y: number } | { target: string } {
  const x = readOptionalNumber({ record, key: "x", where });
  const y = readOptionalNumber({ record, key: "y", where });
  const target = record["target"];
  if (target !== undefined) {
    if (typeof target !== "string" || target.length === 0) throw new EventScriptError({ detail: `${where}: "target" must be a non-empty string` });
    if (x !== undefined || y !== undefined) throw new EventScriptError({ detail: `${where}: give "target" or "x" and "y", not both` });
    return { target };
  }
  if (x === undefined || y === undefined) throw new EventScriptError({ detail: `${where}: a ${String(record["type"])} needs both "x" and "y", or a "target" to aim at` });
  return { x, y };
}

/** `{ frame, type: "wheel", x, y, dx?, dy? }` or `{ frame, type: "pinch", target, scale }`. */
function parseGestureEvent(params: { record: Record<string, unknown>; frame: number; type: "wheel" | "pinch"; where: string }): TeaScriptEvent {
  const { record, frame, type, where } = params;
  const at = readGesturePoint(record, where);
  if (type === "wheel") {
    const dx = readOptionalNumber({ record, key: "dx", where }) ?? 0;
    const dy = readOptionalNumber({ record, key: "dy", where }) ?? 0;
    const problem = wheelProblem({ dx, dy });
    if (problem !== undefined) throw new EventScriptError({ detail: `${where}: ${problem}` });
    return { frame, type, ...at, dx, dy };
  }
  const scale = readOptionalNumber({ record, key: "scale", where }) ?? Number.NaN;
  const problem = pinchProblem(scale);
  if (problem !== undefined) throw new EventScriptError({ detail: `${where}: ${problem}` });
  return { frame, type, ...at, scale };
}

function parseLeaveEvent(params: { record: Record<string, unknown>; frame: number; where: string }): TeaScriptEvent {
  const { record, frame, where } = params;
  const extra = Object.keys(record).filter((key) => key !== "frame" && key !== "type");
  if (extra.length > 0) throw new EventScriptError({ detail: `${where}: a mouseleave has no position or target, only "frame" and "type"; got ${extra.map((k) => `"${k}"`).join(", ")}` });
  return { frame, type: "mouseleave" };
}

const HTML_EVENTS: readonly HtmlMsg["event"][] = ["press", "link", "close"];

/**
 * `{ frame, type: "html", event, key, msg? }` (plan:canvas-loop-html-layer): the message's own shape, as a browser
 * records a press, a `#msg:` link or a close. Only the shape is checked; whether the frame drew that key is the runner's.
 */
function parseHtmlEvent(params: { record: Record<string, unknown>; frame: number; where: string }): TeaScriptEvent {
  const { record, frame, where } = params;
  const event = HTML_EVENTS.find((e) => e === record["event"]);
  if (event === undefined) throw new EventScriptError({ detail: `${where}: an html line's "event" must be ${HTML_EVENTS.map((e) => `"${e}"`).join(", ")}` });
  const key = record["key"];
  if (typeof key !== "string" || key.length === 0) throw new EventScriptError({ detail: `${where}: an html line needs "key", the popup or button it acts on` });
  const allowed = ["frame", "type", "event", "key", ...(event === "link" ? ["msg"] : []), "handled", "changed", "activity"];
  const extra = Object.keys(record).filter((k) => !allowed.includes(k));
  if (extra.length > 0) throw new EventScriptError({ detail: `${where}: an html ${event} line takes "frame", "type", "event", "key"${event === "link" ? ', "msg"' : ""}; got ${extra.map((k) => `"${k}"`).join(", ")}` });
  if (event !== "link") return { frame, type: "html", event, key };
  const msg = record["msg"];
  if (typeof msg !== "string") throw new EventScriptError({ detail: `${where}: an html link line needs "msg", the text after #msg: in the link` });
  return { frame, type: "html", event, key, msg };
}

function parseSnapshotEvent(params: { record: Record<string, unknown>; frame: number; where: string }): TeaScriptEvent {
  const { record, frame, where } = params;
  const label = record["label"];
  if (label !== undefined && typeof label !== "string") {
    throw new EventScriptError({ detail: `${where}: "label" must be a string` });
  }
  const event: TeaScriptEvent = { frame, type: "snapshot" };
  if (label !== undefined) event.label = label;
  return event;
}

/** Most moves one `mousepath` may expand to: a minute at 60 frames a second. */
const PATH_MOVES = 3600;

function readPoints(record: Record<string, unknown>, where: string): (readonly [number, number])[] {
  const points = record["points"];
  const ok = (p: unknown): p is [number, number] => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === "number" && Number.isFinite(n));
  if (!Array.isArray(points) || points.length < 2 || !points.every(ok)) throw new EventScriptError({ detail: `${where}: a mousepath's "points" must be a list of two or more [x, y] pairs of finite numbers` });
  return points;
}

/**
 * `{ frame, type: "mousepath", points, frames }`: one `mousemove` a frame
 * from `frame` to `frame + frames`, walking the polyline through `points` at
 * an even speed, first at its first point and last at its last. The moves
 * between are `quiet`: they do not make their frame a captured one.
 */
function parsePathEvent(params: { record: Record<string, unknown>; frame: number; where: string }): TeaScriptEvent[] {
  const { record, frame, where } = params;
  const extra = Object.keys(record).filter((key) => !["frame", "type", "points", "frames", "shift", "alt", "ctrl", "meta", "pointerType"].includes(key));
  if (extra.length > 0) throw new EventScriptError({ detail: `${where}: a mousepath takes "frame", "type", "points", "frames" and the modifier keys and "pointerType"; got ${extra.map((k) => `"${k}"`).join(", ")}` });
  const details = readDetails(record, { where, press: false });
  const points = readPoints(record, where);
  const frames = record["frames"];
  if (typeof frames !== "number" || !Number.isInteger(frames) || frames < 1 || frames >= PATH_MOVES) throw new EventScriptError({ detail: `${where}: a mousepath's "frames" must be a whole number 1..${PATH_MOVES - 1}: the frames it takes from its first point to its last` });
  const cum = [0];
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1] ?? [0, 0];
    const [bx, by] = points[i] ?? [0, 0];
    cum.push((cum[i - 1] ?? 0) + Math.hypot(bx - ax, by - ay));
  }
  const total = cum.at(-1) ?? 0;
  const round = (n: number): number => Math.round(n * 100) / 100;
  const at = (d: number): [number, number] => {
    let i = 1;
    while (i < points.length - 1 && (cum[i] ?? 0) < d) i++;
    const [ax, ay] = points[i - 1] ?? [0, 0];
    const [bx, by] = points[i] ?? [0, 0];
    const span = (cum[i] ?? 0) - (cum[i - 1] ?? 0);
    const t = span === 0 ? 1 : (d - (cum[i - 1] ?? 0)) / span;
    return [round(ax + (bx - ax) * t), round(ay + (by - ay) * t)];
  };
  return Array.from({ length: frames + 1 }, (_, k) => {
    const [x, y] = at((total * k) / frames);
    return k === 0 || k === frames ? { frame: frame + k, type: "mousemove", x, y, ...details } : { frame: frame + k, type: "mousemove", x, y, quiet: true, ...details };
  });
}

function parseOne(params: { raw: unknown; index: number; decl: ParamsDecl }): TeaScriptEvent | TeaScriptEvent[] {
  const { raw, index, decl } = params;
  const where = `event[${index}]`;
  if (!isRecord(raw)) {
    throw new EventScriptError({ detail: `${where} must be an object` });
  }
  // The file's date, not an event (events-file.ts reads it).
  if (raw["type"] === "today") return [];
  const frame = readFrame(raw, where);
  const type = raw["type"];
  if (typeof type !== "string") {
    throw new EventScriptError({ detail: `${where}: "type" must be a string` });
  }
  if (type === "param") return parseParamEvent({ record: raw, frame, decl, where });
  if (type === "trigger") return parseTriggerEvent({ record: raw, frame, decl, where });
  if (type === "snapshot") return parseSnapshotEvent({ record: raw, frame, where });
  if (type === "mouseleave") return parseLeaveEvent({ record: raw, frame, where });
  if (type === "mousepath") return parsePathEvent({ record: raw, frame, where });
  if (isMouseType(type)) return parseMouseEvent({ record: raw, frame, type, where });
  if (isKeyType(type)) return parseKeyEvent({ record: raw, frame, type, where });
  if (type === "wheel" || type === "pinch") return parseGestureEvent({ record: raw, frame, type, where });
  if (type === "html") return parseHtmlEvent({ record: raw, frame, where });
  throw new EventScriptError({
    detail: `${where}: "type" must be one of mousedown|mouseup|mousemove|mousepath|mouseleave|keydown|keyup|wheel|pinch|html|param|trigger|snapshot|today`,
  });
}

/** The events of an events file, its `today` line skipped: `parseTeaScript` reads that line. */
export function parseEventLines(raw: unknown, decl: ParamsDecl): TeaScriptEvent[] {
  if (!Array.isArray(raw)) {
    throw new EventScriptError({ detail: "top level must be a JSON array of events" });
  }
  return raw.flatMap((entry, index) => parseOne({ raw: entry, index, decl }));
}

/**
 * Validate and normalize a TEA events JSON array against the sketch's param
 * declaration; a `mousepath` becomes its moves, in its place in file order. A
 * file with a `today` line (a recording) is refused: its date would be lost.
 */
export function parseTeaEvents(raw: unknown, decl: ParamsDecl): TeaScriptEvent[] {
  const today = Array.isArray(raw) ? raw.findIndex((entry) => isRecord(entry) && entry["type"] === "today") : -1;
  if (today >= 0) throw new EventScriptError({ detail: `event[${today}] is a "today" line, the date the recording ran on: read the file with parseTeaScript and give its today to the run` });
  return parseEventLines(raw, decl);
}

/** Group events by frame, preserving file order within each frame. */
export function bucketTeaByFrame(events: readonly TeaScriptEvent[]): Map<number, TeaScriptEvent[]> {
  const byFrame = new Map<number, TeaScriptEvent[]>();
  for (const event of events) {
    const list = byFrame.get(event.frame);
    if (list === undefined) byFrame.set(event.frame, [event]);
    else list.push(event);
  }
  return byFrame;
}
