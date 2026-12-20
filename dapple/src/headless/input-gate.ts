// Raw actions and messages differ: a setting always changes its value but
// only sometimes notifies. A completed click consumes several raw actions.
import { checkParam } from "../browser/param-validate.js";
import type { WallClock } from "../core/wall-clock.js";
import { CliError, InputsFileError, SketchUsageError } from "./errors.js";
import { declaresKey } from "./keys-decl.js";
import { declaresGesture, wheelProblem, pinchProblem } from "./gestures-decl.js";
import type { ScriptEntry, TeaScriptInput } from "./tea-inputs.js";
import type { ClickMsg, AcceptsDecl, Msg, PointerMsg, UpdateTools } from "../core/tea.js";
import type { LoadedTeaModule } from "./tea-load.js";

type Contract = Pick<LoadedTeaModule, "accepts" | "keys" | "gestures" | "params">;

function moved(start: { x: number; y: number } | undefined, end: { x: number; y: number }): boolean {
  return !!start && Math.hypot(start.x - end.x, start.y - end.y) > 6;
}

function validPosition(input: TeaScriptInput): boolean {
  if (!Number.isInteger(input.tick) || input.tick < 0) return false;
  return (!("x" in input) || Number.isFinite(input.x)) && (!("y" in input) || Number.isFinite(input.y));
}

export interface GateSnapshot {
  readonly pressed: boolean;
  readonly click: Extract<PointerMsg, { phase: "down" }> | undefined;
}

/** One gate per run. Feed it actions in dispatch order, including cancellations. */
export class InputGate {
  readonly #contract: Contract;
  #pressed = false;
  #click: Extract<PointerMsg, { phase: "down" }> | undefined;

  constructor(contract: Contract) {
    this.#contract = contract;
  }

  /** The press in progress, to return to with `restore` (a browser seek's checkpoint). */
  snapshot(): GateSnapshot {
    return { pressed: this.#pressed, click: this.#click };
  }

  restore(s: GateSnapshot): void {
    this.#pressed = s.pressed;
    this.#click = s.click;
  }

  /** A rejected action cannot change the gate or enter the recording. */
  accepts(input: TeaScriptInput): boolean {
    const { accepts, params, keys, gestures } = this.#contract;
    if (!validPosition(input)) return false;
    switch (input.type) {
      case "clock": return !!accepts?.clock;
      case "snapshot": return true;
      case "keydown":
      case "keyup": return declaresKey(keys, input.key ?? "");
      case "wheel": return declaresGesture(gestures, "wheel") && !wheelProblem(input);
      case "pinch": return declaresGesture(gestures, "pinch") && !pinchProblem(input.scale);
      case "html": return accepts?.html?.includes(input.event) === true;
      case "button": return Object.hasOwn(params, input.name) && params[input.name]?.type === "button";
      case "param": {
        const param = Object.hasOwn(params, input.name) && params[input.name];
        // Scripts may explore finite numbers outside the live slider bounds.
        return !!param && checkParam(param, input.value).ok;
      }
      case "mousedown":
      case "mouseup":
      case "mousemove":
      case "mouseleave": return this.#pointer(input.type);
    }
  }

  #pointer(type: "mousedown" | "mouseup" | "mousemove" | "mouseleave"): boolean {
    const { accepts } = this.#contract;
    const pointer = accepts?.pointer;
    switch (type) {
      case "mousedown":
        if (!pointer?.some((p) => p === "down" || p === "drag" || p === "click")) return false;
        this.#pressed = true;
        return true;
      case "mouseup":
        if (!pointer?.some((p) => p === "up" || p === "drag" || p === "click")) return false;
        this.#pressed = false;
        return true;
      case "mousemove": return !!pointer?.includes("hover") || (this.#pressed && !!pointer?.some((p) => p === "drag" || p === "click"));
      case "mouseleave": return !!pointer?.includes("hover");
    }
  }

  /** Apply the message policy after hit testing, before calling update. */
  message<T extends Msg>(msg: T): T | ClickMsg | undefined {
    const { accepts } = this.#contract;
    if (!accepts) return undefined;
    if (msg.type === "clock" && !accepts.clock) return undefined;
    if (msg.type === "tick" && accepts.time !== "always" && accepts.time !== "request") return undefined;
    if (msg.type === "param") {
      const p = accepts.params?.[msg.name];
      if (!p || p.type === "button" || !p.notify) return undefined;
    }
    if (msg.type !== "pointer" || msg.phase === "leave" || !accepts.pointer?.includes("click")) return msg;
    if (msg.phase === "down") {
      this.#click = msg;
      return undefined;
    }
    if (moved(this.#click, msg)) this.#click = undefined;
    if (msg.phase === "move") return accepts.pointer.includes("hover") ? msg : undefined;
    const press = this.#click;
    this.#click = undefined;
    if (!press || msg.cancelled || press.target !== msg.target || press.button !== msg.button || press.pointerType !== msg.pointerType) return undefined;
    const up: Extract<PointerMsg, { phase: "up" }> = msg;
    const { cancelled: _cancelled, ...at } = up;
    return { ...at, phase: "click" };
  }
}

/** Used by the literal checker too, so a missing update names every source of messages. */
export function checkMissingUpdate(accepts: AcceptsDecl): void {
  const sources: string[] = [];
  if (accepts.time === "always" || accepts.time === "request") sources.push("accepts.time");
  for (const key of ["pointer", "keys", "wheel", "pinch", "html", "clock"] as const) {
    if (accepts[key]) sources.push(`accepts.${key}`);
  }
  for (const [name, param] of Object.entries(accepts.params ?? {})) {
    if (param.type === "button") sources.push(`accepts.params.${name} (button)`);
    else if (param.notify) sources.push(`accepts.params.${name}.notify`);
  }
  if (sources.length > 0) throw new CliError({ detail: `export update(model, msg, u) to handle messages from ${sources.join(", ")}` });
}

/** Show a legal edit to the existing declaration, preserving its other pointer kinds. */
function pointerHint(type: ScriptEntry["type"], declared: AcceptsDecl["pointer"]): string {
  const pointer = declared ?? [];
  const kind = type === "mouseup" ? "up" : type === "mousedown" ? "down" : type === "mousemove" || type === "mouseleave" ? "hover" : undefined;
  if (!kind) return "";
  const required = kind !== "hover" ? `"${kind}", "drag" or "click"` : type === "mousemove" ? '"hover" (or "drag" or "click" during a press)' : '"hover"';
  const list = (items: readonly string[]) => "[" + items.map(p => JSON.stringify(p)).join(", ") + "]";
  const alternative = kind === "up" && pointer.includes("down") ? " For a press alone, keep mousedown and omit mouseup." : "";
  const phase = type === "mousemove" ? "move" : type === "mouseleave" ? "leave" : kind;
  return `. figure.ts accepts.pointer is ${list(pointer)}. ${type} needs ${required}. In accepts use pointer: ${list([...pointer, kind])} and handle phase "${phase}" in update.${alternative}`;
}

/** Fail before opening a device, even for a programmatic run or --no-typecheck. */
export function checkActions(contract: Contract, inputs: readonly ScriptEntry[]): void {
  const gate = new InputGate(contract);
  const ordered = inputs.map((entry, index) => ({ entry, index })).toSorted((a, b) => (a.entry.tick ?? a.index) - (b.entry.tick ?? b.index));
  for (const { entry, index } of ordered) {
    if (entry.type === "advance" || entry.type === "rest") continue;
    if (gate.accepts({ ...entry, tick: entry.tick ?? index })) continue;
    const name = "name" in entry ? entry.name : "event" in entry ? entry.event : "key" in entry ? entry.key : undefined;
    throw new InputsFileError({ detail: `input[${index}] ${entry.type}${name ? " " + JSON.stringify(name) : ""} ${entry.tick === undefined ? "in sequence" : "at tick " + entry.tick} is not allowed by accepts${pointerHint(entry.type, contract.accepts?.pointer)}` });
  }
}

function deny(tools: object, ...[name, field]: [string, string]): void {
  Object.defineProperty(tools, name, {
    get(): never { throw new SketchUsageError({ detail: `${name} is unavailable. Declare accepts.${field}` }); },
  });
}

/** Restrict the per-run utility before handing it to any figure code. */
export function restrictTools(tools: UpdateTools, options: { accepts: AcceptsDecl | undefined; reducedMotion: boolean; clock: WallClock | undefined }): void {
  const { accepts = {}, reducedMotion } = options;

  if (!accepts.seed) {
    deny(tools, "random", "seed");
    deny(tools, "randomChoice", "seed");
  }
  if (accepts.clock && options.clock) Object.defineProperty(tools, "clock", { get: () => options.clock?.reading });
  else deny(tools, "clock", "clock");
  if (accepts.motion) Object.defineProperty(tools, "reducedMotion", { value: reducedMotion });
  else deny(tools, "reducedMotion", "motion");
}

const restricted = new WeakSet<object>();

/** A recorder belongs to one run and can record many frames and hit scenes. */
export function restrictDrawing<T>(d: T, accepts: AcceptsDecl | undefined): T {
  if (typeof d === "object" && d !== null && !accepts?.seed && !restricted.has(d)) {
    deny(d, "noise", "seed");
    restricted.add(d);
  }
  return d;
}
