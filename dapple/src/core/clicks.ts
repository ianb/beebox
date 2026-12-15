import type { MouseButton, Pointer, PointerType, Press } from "./tea.js";

/** Modifier keys, pointer type and button as an inputs file or a browser recording gives them; absent means false, `"mouse"` and `"left"`. */
export interface PointerDetails {
  shift?: boolean;
  alt?: boolean;
  ctrl?: boolean;
  meta?: boolean;
  pointerType?: PointerType;
  button?: MouseButton;
}

type Details = Required<Pick<Pointer, "shift" | "alt" | "ctrl" | "meta" | "pointerType">> & Press;

/** Fill defaults without exposing simulated time through a click count. */
export function pointerDetails(e: PointerDetails & { type: "mousedown" | "mouseup" | "mousemove" }): Details {
  const base = { shift: e.shift ?? false, alt: e.alt ?? false, ctrl: e.ctrl ?? false, meta: e.meta ?? false, pointerType: e.pointerType ?? "mouse" } as const;
  return e.type === "mousemove" ? base : { ...base, button: e.button ?? "left" };
}

/** Only the details that differ from the defaults, as a recording keeps them; a move has no button. */
export function recordedDetails(e: { readonly type: "mousedown" | "mouseup" | "mousemove" } & PointerDetails): PointerDetails {
  const out: PointerDetails = {};
  for (const key of ["shift", "alt", "ctrl", "meta"] as const) if (e[key] === true) out[key] = true;
  if (e.pointerType !== undefined && e.pointerType !== "mouse") out.pointerType = e.pointerType;
  if (e.button !== undefined && e.button !== "left" && e.type !== "mousemove") out.button = e.button;
  return out;
}
