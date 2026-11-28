// How a scripted input engaged the sketch, shared by the headless runner and
// the browser replay: the verdict text, and folding repeated "(unhandled)"
// lines so a stream of moves the sketch ignores does not bury the rest.
import type { Msg, PointerMsg } from "./tea.js";

/** The Msg an interaction folds as: the Msg union minus tick and param. */
export type InteractionMsg = Exclude<Msg, { type: "tick" } | { type: "param" }>;

/** The input's kind as the transcript names it: its type, and its phase when it has one (`pointer move`). */
const kindOf = (msg: InteractionMsg): string => ("phase" in msg ? `${msg.type} ${msg.phase}` : msg.type);

/** The names under an input that has a place: a pointer or gesture message; none for the rest. */
function targetsOf(msg: InteractionMsg): readonly string[] {
  return "targets" in msg ? msg.targets : [];
}


/** The engagement verdict: named acknowledgment wins, else a model-reference change, else unhandled. */
export function verdict(a: { handled: readonly string[]; changed: boolean }): string {
  if (a.handled.length > 0) return a.handled.join(", ");
  return a.changed ? "Δmodel" : "(unhandled)";
}

/** ` on X in Y` for a pointer or gesture message with named drawings under it; empty otherwise. */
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
    const key = JSON.stringify([kindOf(msg), targetsOf(msg)]);
    if (!this.#seen.has(key)) {
      this.#seen.add(key);
      return true;
    }
    const more = this.#more.get(key);
    this.#more.set(key, { label: kindOf(msg) + onText(msg), count: (more?.count ?? 0) + 1 });
    return false;
  }

  /** One line per input type and target path with hidden "(unhandled)" lines. */
  summary(): string[] {
    return [...this.#more.values()].map(({ label, count }) => `${label}: ${count} more unhandled (not listed)`);
  }
}

/** A pointer message's details that differ from the defaults, each with a space before it: ` shift right ×2`. */
function detailText(msg: Exclude<PointerMsg, { phase: "leave" }>): string {
  const words: string[] = (["shift", "alt", "ctrl", "meta"] as const).filter((k) => msg[k] === true);
  if (msg.pointerType !== undefined && msg.pointerType !== "mouse") words.push(msg.pointerType);
  if (msg.phase !== "move") {
    if (msg.button !== undefined && msg.button !== "left") words.push(msg.button);
    if (msg.clicks !== undefined && msg.clicks > 1) words.push(`×${msg.clicks}`);
  }
  if (msg.phase === "up" && msg.cancelled === true) words.push("cancelled");
  return words.map((w) => ` ${w}`).join("");
}

/** A gesture's amount, short (at most three decimals), unless rounding would show a movement as none (`dy 0`, `×1`). */
const short = (n: number, none: number): string => {
  const rounded = Number(n.toFixed(3));
  return rounded === none && n !== none ? String(n) : String(rounded);
};

/** Human description of an interaction for the transcript (`pointer down (297,288) shift ×2 on weight-2 in pan-left`, `wheel (400,300) dy 120 on park`, `key down ArrowUp`, `trigger reset`). */
export function describeInput(msg: InteractionMsg): string {
  switch (msg.type) {
    case "pointer":
      return msg.phase === "leave" ? "pointer leave" : `pointer ${msg.phase} (${msg.x},${msg.y})${detailText(msg)}${onText(msg)}`;
    case "wheel": {
      const amounts = [msg.dx === 0 ? "" : ` dx ${short(msg.dx, 0)}`, msg.dy === 0 ? "" : ` dy ${short(msg.dy, 0)}`].join("");
      return `wheel (${msg.x},${msg.y})${amounts}${onText(msg)}`;
    }
    case "pinch":
      return `pinch (${msg.x},${msg.y}) ×${short(msg.scale, 1)}${onText(msg)}`;
    case "key":
      return `key ${msg.phase} ${msg.key}`;
    case "trigger":
      return `trigger ${msg.name}`;
    case "html":
      return msg.event === "link" ? `html link ${msg.key} ${JSON.stringify(msg.msg)}` : `html ${msg.event} ${msg.key}`;
  }
}
