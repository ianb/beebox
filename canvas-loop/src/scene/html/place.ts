// Where an HTML node goes (plan:canvas-loop-html-layer, D3), pure, in one
// unit for all its inputs (CSS pixels in a browser, canvas pixels headless).
// A popup opens on its side of the anchor, `gap` away; if it does not fit
// there it flips to the other side, and if it fits on neither it takes the
// roomier one. Across, it centres on the anchor. Then it shifts to stay inside
// the stage. A button group puts its corner on the anchor, then shifts inside.
import type { KeysCorner, PopupSide } from "../../core/tea.js";

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Size {
  readonly w: number;
  readonly h: number;
}

const OPPOSITE: Record<PopupSide, PopupSide> = { top: "bottom", bottom: "top", left: "right", right: "left" };

/** `start` moved so `[start, start + length]` lies in `[0, room]`; a length longer than the room starts at 0. */
function inside(start: number, a: { length: number; room: number }): number {
  return Math.max(0, Math.min(start, a.room - a.length));
}

/** The room on `side` of the anchor, less the gap. */
function roomOn(side: PopupSide, a: { anchor: readonly [number, number]; stage: Size; gap: number }): number {
  const [x, y] = a.anchor;
  switch (side) {
    case "top":
      return y - a.gap;
    case "bottom":
      return a.stage.h - y - a.gap;
    case "left":
      return x - a.gap;
    case "right":
      return a.stage.w - x - a.gap;
  }
}

/** The popup's rectangle and the side it took. */
export function placePopup(a: { anchor: readonly [number, number]; side: PopupSide; size: Size; stage: Size; gap: number }): { rect: Rect; side: PopupSide } {
  const vertical = a.side === "top" || a.side === "bottom";
  const need = vertical ? a.size.h : a.size.w;
  const other = OPPOSITE[a.side];
  const here = roomOn(a.side, a);
  const there = roomOn(other, a);
  const side = here >= need ? a.side : there >= need || there > here ? other : a.side;
  const [x, y] = a.anchor;
  const { w, h } = a.size;
  const main = { top: y - a.gap - h, bottom: y + a.gap, left: x - a.gap - w, right: x + a.gap }[side];
  if (vertical) return { side, rect: { x: inside(x - w / 2, { length: w, room: a.stage.w }), y: inside(main, { length: h, room: a.stage.h }), w, h } };
  return { side, rect: { x: inside(main, { length: w, room: a.stage.w }), y: inside(y - h / 2, { length: h, room: a.stage.h }), w, h } };
}

/** The button group's rectangle: `corner` on the anchor, kept inside the stage. */
export function placeButtons(a: { anchor: readonly [number, number]; corner: KeysCorner; size: Size; stage: Size }): Rect {
  const [x, y] = a.anchor;
  const { w, h } = a.size;
  const left = a.corner.endsWith("left") ? x : x - w;
  const top = a.corner.startsWith("top") ? y : y - h;
  return { x: inside(left, { length: w, room: a.stage.w }), y: inside(top, { length: h, room: a.stage.h }), w, h };
}

/** Whether the anchor is on the canvas (a node whose anchor is not hides). */
export function anchorShown(anchor: readonly [number, number], canvas: Size): boolean {
  return anchor[0] >= 0 && anchor[1] >= 0 && anchor[0] <= canvas.w && anchor[1] <= canvas.h;
}
