// Wheel and pinch input at the runtime's door (plan:canvas-loop-wheel-and-pinch):
// a host can call `Runtime.wheel`/`pinch` past the DOM layer, so each call is
// checked here. An undeclared gesture is a usage error; a sample that would
// not parse back from the events log (non-finite, no movement, a scale of 1)
// is dropped, so every recorded line replays.
import { SketchUsageError } from "../../core/errors.js";
import { declaresGesture, pinchProblem, wheelProblem } from "../../headless/gestures-decl.js";
import type { GestureMsg, GestureName, GesturesDecl } from "../../core/tea.js";

export type GestureIntent = { type: "wheel"; x: number; y: number; dx: number; dy: number } | { type: "pinch"; x: number; y: number; scale: number };

/** The intents to queue for a gesture sample: it, or none to drop it; throws when the sketch does not declare the gesture. */
export function gestureIntent(gestures: GesturesDecl | undefined, sample: GestureIntent): GestureIntent[] {
  const name: GestureName = sample.type;
  if (!declaresGesture(gestures, name)) throw new SketchUsageError({ detail: `runtime.${name}(): the sketch's gestures do not include "${name}", so its update does not take it; add it to export const gestures = { use: [...] }` });
  if (!Number.isFinite(sample.x) || !Number.isFinite(sample.y)) return [];
  const problem = sample.type === "wheel" ? wheelProblem(sample) : pinchProblem(sample.scale);
  return problem === undefined ? [sample] : [];
}

/** A queued gesture as the message `update` gets, with the named drawings at its point. */
export function gestureMsg(intent: { type: "wheel"; x?: number; y?: number; dx: number; dy: number } | { type: "pinch"; x?: number; y?: number; scale: number }, hit: { target: string | undefined; targets: readonly string[] }): GestureMsg {
  const where = { x: intent.x ?? 0, y: intent.y ?? 0, target: hit.target, targets: hit.targets };
  return intent.type === "wheel" ? { type: "wheel", ...where, dx: intent.dx, dy: intent.dy } : { type: "pinch", ...where, scale: intent.scale };
}
