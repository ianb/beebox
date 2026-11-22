// The click count on `mousedown` and `mouseup`, from simulation frames, so a
// recording replays to the same counts at any frame rate. A press continues a
// series when the series' last press came at most 30 frames earlier, that
// press was released within 6 canvas px of where it went down, this press is
// within 6 px of it, and the button and pointer type are the same. Only the
// ends of a press count: a drag that ends where it started is a click.
import type { MouseButton, Pointer, PointerType, Press } from "./tea.js";

const FRAMES = 30;
const SLOP = 6;

/** The last press of the current series, and where it was released (undefined while it is down). */
export interface ClickState {
  readonly press: { readonly frame: number; readonly x: number; readonly y: number; readonly button: MouseButton; readonly pointerType: PointerType; readonly clicks: number } | undefined;
  readonly up: readonly [number, number] | undefined;
}

export const NO_CLICKS: ClickState = { press: undefined, up: undefined };

/** One press or release, as the runtime sees it. */
export interface PressInput {
  readonly type: "mousedown" | "mouseup";
  readonly frame: number;
  readonly x: number;
  readonly y: number;
  readonly button: MouseButton;
  readonly pointerType: PointerType;
}

/** The count this press or release carries, and the state after it; a release carries its press's count. */
export function nextClicks(state: ClickState, input: PressInput): { clicks: number; state: ClickState } {
  const last = state.press;
  if (input.type === "mouseup") {
    // A release with no press down (a stray scripted one) counts 1 and leaves the series as it was.
    if (last === undefined || state.up !== undefined) return { clicks: 1, state };
    return { clicks: last.clicks, state: { press: last, up: [input.x, input.y] } };
  }
  const near = (a: readonly [number, number], b: readonly [number, number]): boolean => Math.hypot(a[0] - b[0], a[1] - b[1]) <= SLOP;
  const continues = last !== undefined && state.up !== undefined && input.frame - last.frame <= FRAMES && near(state.up, [last.x, last.y])
    && near([input.x, input.y], [last.x, last.y]) && input.button === last.button && input.pointerType === last.pointerType;
  const clicks = continues ? last.clicks + 1 : 1;
  const { frame, x, y, button, pointerType } = input;
  return { clicks, state: { press: { frame, x, y, button, pointerType, clicks }, up: undefined } };
}

/** Modifier keys, pointer type and button as an events file or a browser recording gives them; absent means false, `"mouse"` and `"left"`. */
export interface PointerDetails {
  shift?: boolean;
  alt?: boolean;
  ctrl?: boolean;
  meta?: boolean;
  pointerType?: PointerType;
  button?: MouseButton;
}

type Details = Required<Pick<Pointer, "shift" | "alt" | "ctrl" | "meta" | "pointerType">> & Press;

/** A mouse message's details with every default filled, and for a press or release its button and click count; the click state after it. */
export function pointerDetails(state: ClickState, e: { readonly type: "mousedown" | "mouseup" | "mousemove"; readonly frame: number; readonly x: number; readonly y: number } & PointerDetails): { details: Details; state: ClickState } {
  const base = { shift: e.shift ?? false, alt: e.alt ?? false, ctrl: e.ctrl ?? false, meta: e.meta ?? false, pointerType: e.pointerType ?? "mouse" } as const;
  if (e.type === "mousemove") return { details: base, state };
  const button = e.button ?? "left";
  const next = nextClicks(state, { type: e.type, frame: e.frame, x: e.x, y: e.y, button, pointerType: base.pointerType });
  return { details: { ...base, button, clicks: next.clicks }, state: next.state };
}

/** Only the details that differ from the defaults, as a recording keeps them; a move has no button. */
export function recordedDetails(e: { readonly type: "mousedown" | "mouseup" | "mousemove" } & PointerDetails): PointerDetails {
  const out: PointerDetails = {};
  for (const key of ["shift", "alt", "ctrl", "meta"] as const) if (e[key] === true) out[key] = true;
  if (e.pointerType !== undefined && e.pointerType !== "mouse") out.pointerType = e.pointerType;
  if (e.button !== undefined && e.button !== "left" && e.type !== "mousemove") out.button = e.button;
  return out;
}
