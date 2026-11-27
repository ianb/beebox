// Events-file lines to messages (plan:canvas-loop-wheel-and-pinch, "Message
// categories"): events files and browser recordings keep their line names
// (`mousedown`, `keyup`, …); both runtimes build the `pointer` and `key`
// messages `update` receives here, so the translation is written once.
import type { GesturePoint, KeyMsg, PinchMsg, Pointer, PointerMsg, Press, WheelMsg } from "./tea.js";

/** An events line that becomes a pointer message with a position. */
export type MouseLine = "mousedown" | "mouseup" | "mousemove";

/** The pointer message for a mouse line: its place and hit, its filled details, and for a release whether it was cancelled. */
export function pointerMsg(type: MouseLine, a: { at: Pointer & Press; cancelled: boolean }): Exclude<PointerMsg, { phase: "leave" }> {
  const { at } = a;
  switch (type) {
    case "mousedown":
      return { type: "pointer", phase: "down", ...at };
    case "mouseup":
      return { type: "pointer", phase: "up", ...at, ...(a.cancelled ? { cancelled: true } : {}) };
    case "mousemove": {
      const { button: _button, clicks: _clicks, ...move } = at;
      return { type: "pointer", phase: "move", ...move };
    }
  }
}

/** The key message for a `keydown` or `keyup` line. */
export function keyMsg(type: "keydown" | "keyup", key: string): KeyMsg {
  return type === "keydown" ? { type: "key", phase: "down", key } : { type: "key", phase: "up", key };
}

/** The message for a wheel or pinch line or intent, at its point with the named drawings there. */
export function gestureMsg(g: { type: "wheel"; dx: number; dy: number } | { type: "pinch"; scale: number }, where: GesturePoint): WheelMsg | PinchMsg {
  return g.type === "wheel" ? { type: "wheel", ...where, dx: g.dx, dy: g.dy } : { type: "pinch", ...where, scale: g.scale };
}
