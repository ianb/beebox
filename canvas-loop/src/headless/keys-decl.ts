// The `keys` export, validated (plan:canvas-loop-figure-keys). Shared by the
// loader (`toTeaModule`), the browser attach boundary, and the replay warning
// for an events file that sends a key the sketch does not declare.
import { CliError } from "./errors.js";
import type { KeysCorner, KeysDecl } from "../core/tea.js";

/** Longest hint: it shows on one line in a corner over the figure. */
export const HINT_MAX = 48;

/** The named (multi-character) keys a sketch may declare. */
const NAMED_KEYS: ReadonlySet<string> = new Set([
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Backspace", "Delete",
  "Home", "End", "PageUp", "PageDown", "Shift", "Alt",
  "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12",
]);

const CORNER_OF: Readonly<Record<string, KeysCorner>> = { "bottom-left": "bottom-left", "bottom-right": "bottom-right", "top-left": "top-left", "top-right": "top-right" };
const CORNERS = Object.values(CORNER_OF);
const isCorner = (v: unknown): v is KeysCorner => typeof v === "string" && Object.hasOwn(CORNER_OF, v);

/** Keys the page keeps: a sketch cannot declare them. */
const SITE_KEYS: ReadonlySet<string> = new Set(["Escape", "Tab", "Control", "Meta"]);

function keyProblem(key: unknown): string | undefined {
  if (typeof key !== "string" || key === "") return "each entry must be a KeyboardEvent.key value, a non-empty string";
  if (key === "Space" || key === "Spacebar") return `"${key}" is not a key value: the space bar is " "`;
  if (SITE_KEYS.has(key)) return `"${key}" belongs to the page (Esc leaves a figure, Tab moves focus, Ctrl and Meta are browser shortcuts)`;
  // One character: a letter, digit, symbol or " ". `[...key]` counts code points, so "é" is one.
  if ([...key].length === 1 || NAMED_KEYS.has(key)) return undefined;
  return `"${key}" is not a key value a sketch can use; use one character or one of ${[...NAMED_KEYS].join(", ")}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Validate a `keys` export; `undefined` means the sketch uses no keys. */
export function parseKeysDecl(raw: unknown): KeysDecl | undefined {
  if (raw === undefined) return undefined;
  const fail = (detail: string): never => {
    throw new CliError({ detail: `the "keys" export: ${detail}` });
  };
  if (!isRecord(raw) || Array.isArray(raw)) return fail('must be { use: [...keys] | "all", hint?: string }');
  const { use, hint, hintCorner } = raw;
  if (hint !== undefined && (typeof hint !== "string" || hint.length > HINT_MAX)) fail(`"hint" must be a string of at most ${HINT_MAX} characters`);
  if (hintCorner !== undefined && !isCorner(hintCorner)) fail(`"hintCorner" must be one of ${CORNERS.join(", ")}`);
  const out = (u: KeysDecl["use"]): KeysDecl => ({ use: u, ...(typeof hint === "string" ? { hint } : {}), ...(isCorner(hintCorner) ? { hintCorner } : {}) });
  if (use === "all") return out("all");
  if (!Array.isArray(use) || use.length === 0) return fail('"use" must be "all" or a non-empty array of key values');
  const keys: string[] = [];
  for (const key of use) {
    const problem = keyProblem(key);
    if (problem !== undefined) fail(problem);
    if (typeof key === "string" && !keys.includes(key)) keys.push(key);
  }
  return out(keys);
}

/** Whether `key` is one the declaration takes. */
export function declaresKey(keys: KeysDecl | undefined, key: string): boolean {
  if (keys === undefined) return false;
  return keys.use === "all" || keys.use.includes(key);
}

/**
 * One warning per key an events file sends that the sketch does not declare:
 * replay delivers it, but in a page it would never reach the sketch.
 */
export function undeclaredKeyEvents(events: readonly { type: string; key?: string }[], keys: KeysDecl | undefined): string[] {
  const seen = new Set<string>();
  const warnings: string[] = [];
  for (const event of events) {
    if ((event.type !== "keydown" && event.type !== "keyup") || event.key === undefined) continue;
    const site = SITE_KEYS.has(event.key);
    if ((!site && declaresKey(keys, event.key)) || seen.has(event.key)) continue;
    seen.add(event.key);
    if (site) {
      warnings.push(`${event.type} ${JSON.stringify(event.key)}: this key belongs to the page (Esc leaves a figure, Tab moves focus), so in a page it never reaches the sketch`);
      continue;
    }
    const why = keys === undefined ? "the sketch exports no keys" : `the sketch's keys do not include it (${JSON.stringify(keys.use)})`;
    warnings.push(`${event.type} ${JSON.stringify(event.key)}: ${why}, so in a page this key would not reach the sketch; add it to the "keys" export`);
  }
  return warnings;
}
