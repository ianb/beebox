// How a scripted input engaged the sketch, shared by the headless runner and
// the browser replay: the verdict text, and folding repeated "(unhandled)"
// lines so a stream of moves the sketch ignores does not bury the rest.
import type { GestureMsg, Msg } from "./tea.js";

/** The Msg an interaction folds as: the Msg union minus tick and param, and the gesture messages. */
export type InteractionMsg = Exclude<Msg, { type: "tick" } | { type: "param" }> | GestureMsg;

/** The names under an input that has a place: a mouse or gesture message; none for the rest. */
function targetsOf(msg: InteractionMsg): readonly string[] {
  return "targets" in msg ? msg.targets : [];
}


/** The engagement verdict: named acknowledgment wins, else a model-reference change, else unhandled. */
export function verdict(a: { handled: readonly string[]; changed: boolean }): string {
  if (a.handled.length > 0) return a.handled.join(", ");
  return a.changed ? "Δmodel" : "(unhandled)";
}

/** ` on X in Y` for a mouse message with named drawings under it; empty otherwise. */
function onText(msg: InteractionMsg): string {
  const targets = targetsOf(msg);
  return targets.length === 0 ? "" : ` on ${targets.join(" in ")}`;
}

/**
 * Shows the first "(unhandled)" per input type and target path, and counts
 * the rest. The path is part of the key so that a named click the sketch did
 * not handle still shows after an earlier miss in empty space.
 */
export class UnhandledFold {
  #seen = new Set<string>();
  /** Per key: the line the summary names, and how many were hidden. */
  #more = new Map<string, { label: string; count: number }>();

  /** True when this input's line should be shown. */
  show(msg: InteractionMsg, text: string): boolean {
    if (text !== "(unhandled)") return true;
    // The names as a list: a name may itself contain " in ", so the printed path is not a key.
    const key = JSON.stringify([msg.type, targetsOf(msg)]);
    if (!this.#seen.has(key)) {
      this.#seen.add(key);
      return true;
    }
    const more = this.#more.get(key);
    this.#more.set(key, { label: msg.type + onText(msg), count: (more?.count ?? 0) + 1 });
    return false;
  }

  /** One line per input type and target path with hidden "(unhandled)" lines. */
  summary(): string[] {
    return [...this.#more.values()].map(({ label, count }) => `${label}: ${count} more unhandled (not listed)`);
  }
}

/** A mouse message's details that differ from the defaults, each with a space before it: ` shift right ×2`. */
function detailText(msg: Extract<InteractionMsg, { type: "mousedown" | "mouseup" | "mousemove" }>): string {
  const words: string[] = (["shift", "alt", "ctrl", "meta"] as const).filter((k) => msg[k] === true);
  if (msg.pointerType !== undefined && msg.pointerType !== "mouse") words.push(msg.pointerType);
  if (msg.type !== "mousemove") {
    if (msg.button !== undefined && msg.button !== "left") words.push(msg.button);
    if (msg.clicks !== undefined && msg.clicks > 1) words.push(`×${msg.clicks}`);
  }
  if (msg.type === "mouseup" && msg.cancelled === true) words.push("cancelled");
  return words.map((w) => ` ${w}`).join("");
}

/** A gesture's amount, short: at most three decimals. */
const short = (n: number): string => String(Number(n.toFixed(3)));

/** Human description of an interaction for the transcript (`mousedown (297,288) shift ×2 on weight-2 in pan-left`, `wheel (400,300) dy 120 on park`, `keydown ArrowUp`, `trigger reset`). */
export function describeInput(msg: InteractionMsg): string {
  switch (msg.type) {
    case "mousedown":
    case "mouseup":
    case "mousemove":
      return `${msg.type} (${msg.x},${msg.y})${detailText(msg)}${onText(msg)}`;
    case "wheel": {
      const amounts = [msg.dx === 0 ? "" : ` dx ${short(msg.dx)}`, msg.dy === 0 ? "" : ` dy ${short(msg.dy)}`].join("");
      return `wheel (${msg.x},${msg.y})${amounts}${onText(msg)}`;
    }
    case "pinch":
      return `pinch (${msg.x},${msg.y}) ×${short(msg.scale)}${onText(msg)}`;
    case "mouseleave":
      return "mouseleave";
    case "keydown":
    case "keyup":
      return `${msg.type} ${msg.key}`;
    case "trigger":
      return `trigger ${msg.name}`;
  }
}
