// The keyboard declaration, validated (plan:dapple-figure-keys). Shared by the
// loader (`toTeaModule`), the browser attach boundary, and host diagnostics
// for an inputs file that sends a key the figure does not declare.
import { CliError } from "./errors.js";
import type { KeysCorner, KeysDecl } from "../core/tea.js";

/** Longest hint: it shows on one line in a corner over the figure. */
export const HINT_MAX = 48;

/** The named (multi-character) keys a figure may declare. */
const NAMED_KEYS: ReadonlySet<string> = new Set([
  "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter", "Backspace", "Delete",
  "Home", "End", "PageUp", "PageDown", "Shift", "Alt",
  "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12",
]);

const CORNER_OF: Readonly<Record<string, KeysCorner>> = { "bottom-left": "bottom-left", "bottom-right": "bottom-right", "top-left": "top-left", "top-right": "top-right" };
const CORNERS = Object.values(CORNER_OF);
const isCorner = (v: unknown): v is KeysCorner => typeof v === "string" && Object.hasOwn(CORNER_OF, v);

/** Keys the page keeps: a figure cannot declare them. */
const SITE_KEYS: ReadonlySet<string> = new Set(["Escape", "Tab", "Control", "Meta"]);

function keyProblem(key: unknown): string | undefined {
  if (typeof key !== "string" || key === "") return "each entry must be a KeyboardEvent.key value, a non-empty string";
  if (key === "Space" || key === "Spacebar") return `"${key}" is not a key value: the space bar is " "`;
  if (SITE_KEYS.has(key)) return `"${key}" belongs to the page (Esc leaves a figure, Tab moves focus, Ctrl and Meta are browser shortcuts)`;
  // One character: a letter, digit, symbol or " ". `[...key]` counts code points, so "é" is one.
  if ([...key].length === 1 || NAMED_KEYS.has(key)) return undefined;
  return `"${key}" is not a key value a figure can use; use one character or one of ${[...NAMED_KEYS].join(", ")}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Validate normalized keys; `undefined` means the figure uses no keys. */
export function parseKeysDecl(raw: unknown, where?: string): KeysDecl | undefined {
  if (raw === undefined) return undefined;
  const fail = (detail: string): never => {
    throw new CliError({ detail: `${where ?? "accepts.keys"}: ${detail}` });
  };
  if (!isRecord(raw) || Array.isArray(raw)) return fail('must be { use: [...keys] | "all", hint?: string }');
  const { use, hint, hintCorner } = raw;
  if (hint !== undefined && (typeof hint !== "string" || hint.length > HINT_MAX)) fail(`"hint" must be a string of at most ${HINT_MAX} characters`);
  if (hintCorner !== undefined && !isCorner(hintCorner)) fail(`"hintCorner" must be one of ${CORNERS.join(", ")}`);
  const out = (u: KeysDecl["use"]): KeysDecl => ({ use: u, ...(typeof hint === "string" ? { hint } : {}), ...(isCorner(hintCorner) ? { hintCorner } : {}) });
  if (use === "all") return out("all");
  if (!Array.isArray(use) || use.length === 0) return fail('expected "all" or a non-empty array of key values');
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
  return key !== "" && !SITE_KEYS.has(key) && (keys.use === "all" || keys.use.includes(key));
}

/**
 * Host diagnostics, one per undeclared key. Replay rejects these before dispatch.
 */
export function undeclaredKeyInputs(inputs: readonly { type: string; key?: string }[], keys: KeysDecl | undefined): string[] {
  const seen = new Set<string>();
  const warnings: string[] = [];
  for (const input of inputs) {
    if ((input.type !== "keydown" && input.type !== "keyup") || input.key === undefined) continue;
    const site = SITE_KEYS.has(input.key);
    if ((!site && declaresKey(keys, input.key)) || seen.has(input.key)) continue;
    seen.add(input.key);
    if (site) {
      warnings.push(`${input.type} ${JSON.stringify(input.key)}: this key belongs to the page (Esc leaves a figure, Tab moves focus), so in a page it never reaches the figure (docs/embed-html.md#keys)`);
      continue;
    }
    const why = keys === undefined ? "the figure declares no keys" : `accepts.keys does not include it (${JSON.stringify(keys.use)})`;
    warnings.push(`${input.type} ${JSON.stringify(input.key)}: ${why}, so in a page this key would not reach the figure; add it to accepts.keys (docs/embed-html.md#keys)`);
  }
  return warnings;
}
