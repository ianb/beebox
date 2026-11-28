// A DOM wheel event as a figure gesture (plan:canvas-loop-wheel-and-pinch),
// pure. Ctrl-wheel is how every desktop browser reports a trackpad pinch, so
// it is a pinch first, whatever the figure declares; anything else is a
// scroll. Deltas go to CSS pixels by the event's mode (a line is 25 CSS
// pixels, a page is the canvas's shown height), then to canvas pixels by the
// canvas's display scale. A pinch's scale is `2 ** (-dy * 0.02)` for `dy` in
// CSS pixels, after d3-zoom's `defaultWheelDelta`.

/** CSS pixels a line-mode delta (`deltaMode` 1, a Firefox mouse wheel) stands for. */
export const LINE_PX = 25;
/** Log2 zoom per CSS pixel of pinch delta. */
const PINCH_RATE = 0.02;

export interface WheelInput {
  readonly deltaX: number;
  readonly deltaY: number;
  /** 0 pixels, 1 lines, 2 pages. */
  readonly deltaMode: number;
  readonly ctrlKey: boolean;
}

/** The canvas as shown: its CSS height, and canvas pixels per CSS pixel on each axis. */
export interface WheelView {
  readonly cssHeight: number;
  readonly scaleX: number;
  readonly scaleY: number;
}

export type WheelGesture = { kind: "pinch"; scale: number } | { kind: "scroll"; dx: number; dy: number };

function cssPixels(delta: number, at: { mode: number; view: WheelView }): number {
  const { mode, view } = at;
  if (mode === 1) return delta * LINE_PX;
  if (mode === 2) return delta * view.cssHeight;
  return delta;
}

/** What a wheel event is over a figure: a pinch with its scale, or a scroll with its canvas-pixel deltas. */
export function wheelGesture(e: WheelInput, view: WheelView): WheelGesture {
  // deltaMode first: Firefox reports a line-mode wheel's deltas in pixels, in pixel mode, if a delta is read before the mode.
  const mode = e.deltaMode;
  const dx = cssPixels(e.deltaX, { mode, view });
  const dy = cssPixels(e.deltaY, { mode, view });
  if (e.ctrlKey) return { kind: "pinch", scale: 2 ** (-dy * PINCH_RATE) };
  return { kind: "scroll", dx: dx * view.scaleX, dy: dy * view.scaleY };
}
