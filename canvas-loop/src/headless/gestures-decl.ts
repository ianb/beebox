// The `gestures` export, validated (plan:canvas-loop-wheel-and-pinch). Shared
// by the loader (`toTeaModule`), the browser attach boundary, the browser
// runtime's enqueue check, and `teaRun`'s check of an events file's gesture
// lines against the declaration.
import { CliError, EventScriptError } from "./errors.js";
import { HINT_MAX, parseKeysDecl } from "./keys-decl.js";
import type { GestureName, GesturesDecl, KeysCorner, KeysDecl } from "../core/tea.js";

const GESTURE_OF: Readonly<Record<string, GestureName>> = { wheel: "wheel", pinch: "pinch" };
const CORNER_OF: Readonly<Record<string, KeysCorner>> = { "bottom-left": "bottom-left", "bottom-right": "bottom-right", "top-left": "top-left", "top-right": "top-right" };
const GESTURES = Object.values(GESTURE_OF);
const CORNERS = Object.values(CORNER_OF);
const isGesture = (v: unknown): v is GestureName => typeof v === "string" && Object.hasOwn(GESTURE_OF, v);
const isCorner = (v: unknown): v is KeysCorner => typeof v === "string" && Object.hasOwn(CORNER_OF, v);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Validate a `gestures` export; `undefined` means the sketch takes no gestures. */
export function parseGesturesDecl(raw: unknown): GesturesDecl | undefined {
  if (raw === undefined) return undefined;
  const fail = (detail: string): never => {
    throw new CliError({ detail: `the "gestures" export: ${detail}` });
  };
  if (!isRecord(raw) || Array.isArray(raw)) return fail('must be { use: ["wheel", "pinch"], hint?: string }');
  const { use, hint, hintCorner } = raw;
  if (hint !== undefined && (typeof hint !== "string" || hint.length > HINT_MAX)) fail(`"hint" must be a string of at most ${HINT_MAX} characters`);
  if (hintCorner !== undefined && !isCorner(hintCorner)) fail(`"hintCorner" must be one of ${CORNERS.join(", ")}`);
  if (!Array.isArray(use) || use.length === 0) return fail(`"use" must be a non-empty array of ${GESTURES.map((g) => `"${g}"`).join(" and ")}`);
  const names: GestureName[] = [];
  for (const name of use) {
    if (!isGesture(name)) return fail(`${JSON.stringify(name)} is not a gesture; "use" lists "wheel" (the scroll wheel, once the figure is clicked) and "pinch"`);
    if (names.includes(name)) return fail(`"${name}" is listed twice`);
    names.push(name);
  }
  return { use: names, ...(typeof hint === "string" ? { hint } : {}), ...(isCorner(hintCorner) ? { hintCorner } : {}) };
}

/** Whether the declaration takes `name`. */
export function declaresGesture(gestures: GesturesDecl | undefined, name: GestureName): boolean {
  return gestures?.use.includes(name) === true;
}

/** The one hint and corner a figure shows, from `keys` or `gestures`; an error when both set the hint or both set the corner. */
export function parseEngagement(keys: KeysDecl | undefined, gestures: GesturesDecl | undefined): { hint: string | undefined; corner: KeysCorner } {
  if (keys?.hint !== undefined && gestures?.hint !== undefined) throw new CliError({ detail: 'the "keys" and "gestures" exports both set "hint": the figure shows one hint; write it once, in keys or in gestures' });
  if (keys?.hintCorner !== undefined && gestures?.hintCorner !== undefined) throw new CliError({ detail: 'the "keys" and "gestures" exports both set "hintCorner": write it once, in keys or in gestures' });
  return { hint: keys?.hint ?? gestures?.hint, corner: keys?.hintCorner ?? gestures?.hintCorner ?? "bottom-left" };
}

/** The `keys` and `gestures` exports validated together, and whether the figure engages (it takes keys or the wheel). */
export function parseFigureInputs(rawKeys: unknown, rawGestures: unknown): { keys: KeysDecl | undefined; gestures: GesturesDecl | undefined; engages: boolean } {
  const keys = parseKeysDecl(rawKeys);
  const gestures = parseGesturesDecl(rawGestures);
  parseEngagement(keys, gestures);
  return { keys, gestures, engages: keys !== undefined || declaresGesture(gestures, "wheel") };
}

/** Why a wheel sample cannot be a message (non-finite, or no movement), or undefined. */
export function wheelProblem(s: { dx: number; dy: number }): string | undefined {
  if (!Number.isFinite(s.dx) || !Number.isFinite(s.dy)) return '"dx" and "dy" must be finite numbers';
  return s.dx === 0 && s.dy === 0 ? '"dx" and "dy" are both 0: a wheel line moves' : undefined;
}

/** Why a pinch scale cannot be a message (not finite, not above 0, or 1), or undefined. */
export function pinchProblem(scale: number): string | undefined {
  if (!Number.isFinite(scale) || scale <= 0) return '"scale" must be a finite number above 0';
  return scale === 1 ? '"scale" is 1: a pinch line zooms (above 1 in, below 1 out)' : undefined;
}

/**
 * One error per gesture type an events file sends that the sketch does not
 * declare, at its first frame. In a page it would never reach the sketch, so
 * a replay that delivered it would test what never happens: the run fails.
 */
export function gestureEventProblems(events: readonly { frame: number; type: string }[], gestures: GesturesDecl | undefined): EventScriptError[] {
  const out: EventScriptError[] = [];
  const seen = new Set<string>();
  for (const event of events) {
    if (!isGesture(event.type) || declaresGesture(gestures, event.type) || seen.has(event.type)) continue;
    seen.add(event.type);
    const why = gestures === undefined ? "the sketch exports no gestures" : `the sketch's gestures do not include it (${JSON.stringify(gestures.use)})`;
    out.push(new EventScriptError({ detail: `${event.type} at frame ${event.frame}: ${why}, so in a page this never reaches it; add "${event.type}" to export const gestures = { use: [...] }` }));
  }
  return out;
}
