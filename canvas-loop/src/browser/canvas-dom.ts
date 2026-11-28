// The figure canvas in the DOM: its device-pixel sizing, pointer and key
// input wired into a runtime (shared by `attachSketch` and the playground), and
// what `mountSketch` builds around the canvas: the stage, the lost-device
// notice and the transport toolbar.
import type { MouseButton, PointerType } from "../core/tea.js";
import type { Runtime } from "./runtime/engine.js";
import { fillWidth, logicalSizeOf, setDensity } from "./density.js";

export { fillWidth, fitRatio, logicalSizeOf, pixelRatioOf, setDensity } from "./density.js";

const BUTTONS: readonly MouseButton[] = ["left", "middle", "right", "back", "forward"];
/** The UI Events button number as a name; a number the spec does not define is the left button. */
const buttonName = (n: number): MouseButton => BUTTONS[n] ?? "left";

/**
 * Wire pointer listeners on the canvas straight into the runtime's input
 * methods — the same dispatch path scripted events take. Keys are wired by
 * `wireKeys` (keys/engage.ts), from the sketch's `keys` export. Pointer events cover
 * mouse, touch and pen; each reaches the sketch as `mousedown`/`mousemove`/
 * `mouseup`/`mouseleave`, so sketches and events files are the same for every
 * device.
 * Returns a teardown that removes every listener.
 */
export function wireInput(canvas: HTMLCanvasElement, runtime: Runtime): () => void {
  // A drag that starts on the canvas belongs to the sketch, not to page scrolling.
  canvas.style.touchAction = "none";
  // The one pointer (finger or mouse) that pressed, with its button; others are ignored until it lifts.
  let pressedId: number | undefined;
  let pressedButton: MouseButton = "left";
  const send = (type: "mousedown" | "mousemove" | "mouseup", e: PointerEvent): void => {
    const p = coords(canvas, e);
    const pointerType: PointerType = e.pointerType === "touch" || e.pointerType === "pen" ? e.pointerType : "mouse";
    runtime.pointer({ type, x: p.x, y: p.y, shift: e.shiftKey, alt: e.altKey, ctrl: e.ctrlKey, meta: e.metaKey, pointerType, ...(type === "mousemove" ? {} : { button: pressedButton }), ...(type === "mouseup" && e.type !== "pointerup" ? { cancelled: true as const } : {}) });
  };
  const onDown = (e: PointerEvent): void => {
    if (!e.isPrimary || pressedId !== undefined) return;
    runtime.enableSound();
    pressedId = e.pointerId;
    pressedButton = buttonName(e.button);
    // Keep this pointer's moves and its release even when it slides off the canvas.
    canvas.setPointerCapture(e.pointerId);
    send("mousedown", e);
  };
  // Every move of the primary pointer is sent, pressed or not (as in a scripted
  // events file), so a sketch can react to hover; a finger only moves while down.
  const onMove = (e: PointerEvent): void => {
    if (!e.isPrimary || (pressedId !== undefined && e.pointerId !== pressedId)) return;
    send("mousemove", e);
  };
  // A lift, a cancel (the browser took the touch) and a lost capture all end the press once, with the press's button; the last two as `cancelled: true`:
  // a cancel or a lost capture carries button -1.
  const release = (e: PointerEvent): void => {
    // iOS unlocks audio on a touch's end, not its start, so a lift asks too.
    if (e.type === "pointerup") runtime.enableSound();
    if (e.pointerId !== pressedId) return;
    pressedId = undefined;
    if (canvas.hasPointerCapture(e.pointerId)) canvas.releasePointerCapture(e.pointerId);
    send("mouseup", e);
  };
  // The primary pointer left the canvas, or a finger lifted. While pressed, capture keeps its moves; the leave comes after the release.
  const onLeave = (e: PointerEvent): void => {
    if (!e.isPrimary || pressedId !== undefined) return;
    runtime.pointer({ type: "mouseleave" });
  };
  const listeners = [
    ["pointerdown", onDown],
    ["pointermove", onMove],
    ["pointerup", release],
    ["pointercancel", release],
    ["lostpointercapture", release],
    ["pointerleave", onLeave],
  ] as const;
  for (const [type, fn] of listeners) canvas.addEventListener(type, fn);
  return () => {
    for (const [type, fn] of listeners) canvas.removeEventListener(type, fn);
  };
}

/** CSS→canvas coordinate mapping for a pointer event (accounts for display scaling). */
/**
 * Size a canvas for the screen's pixel density: `size` logical pixels shown at
 * that size, backed by `size × devicePixelRatio` device pixels, so drawing is
 * sharp on a high-density display. The ratio is kept on the element.
 */
export function sizeCanvas(canvas: HTMLCanvasElement, size: { width: number; height: number }): void {
  setDensity(canvas, size);
  canvas.style.width = `${size.width}px`;
}

/** The canvas as shown: its CSS box, and logical (sketch) pixels per CSS pixel on each axis, from the declared size (the backing store's is rounded). */
export function shownScale(canvas: HTMLCanvasElement): { left: number; top: number; cssHeight: number; scaleX: number; scaleY: number } {
  const rect = canvas.getBoundingClientRect();
  const size = logicalSizeOf(canvas);
  return { left: rect.left, top: rect.top, cssHeight: rect.height, scaleX: rect.width === 0 ? 1 : size.width / rect.width, scaleY: rect.height === 0 ? 1 : size.height / rect.height };
}

/** Where a pointer or wheel event is, in whole logical canvas pixels. */
export function coords(canvas: HTMLCanvasElement, e: MouseEvent): { x: number; y: number } {
  const s = shownScale(canvas);
  return { x: Math.round((e.clientX - s.left) * s.scaleX), y: Math.round((e.clientY - s.top) * s.scaleY) };
}

/** The DOM a figure is built in; made at once, so the figure takes its space while the device opens. */
export interface Shell {
  readonly container: HTMLElement;
  readonly stage: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  readonly frameLabel: HTMLElement;
}

export function buildShell(size: { width: number; height: number }): Shell {
  const container = document.createElement("div");
  container.className = "cl-figure";
  // The stage is exactly as wide as the canvas, so over-canvas inputs (`v.control`) position against it.
  // It fills the host's width, but no wider than keeps the canvas within 90% of the viewport's height.
  const stage = document.createElement("div");
  stage.className = "cl-stage";
  stage.style.position = "relative";
  stage.style.width = fillWidth(size);
  const canvas = document.createElement("canvas");
  canvas.className = "cl-canvas";
  // The layout keeps the declared shape whatever the backing store's rounding.
  canvas.style.aspectRatio = `${size.width} / ${size.height}`;
  setDensity(canvas, size);
  stage.append(canvas);
  container.append(stage);
  const frameLabel = document.createElement("span");
  frameLabel.className = "cl-frame";
  frameLabel.textContent = "frame 0";
  return { container, stage, canvas, frameLabel };
}

/** A notice over the canvas (a lost device); clicking it tries to draw again. */
export function buildNotice(stage: HTMLElement, onRetry: () => void): (message: string | undefined) => void {
  const notice = document.createElement("button");
  notice.type = "button";
  notice.className = "cl-error";
  Object.assign(notice.style, { position: "absolute", left: "8px", right: "8px", top: "8px", display: "none", cursor: "pointer", textAlign: "left", font: "inherit" });
  notice.addEventListener("click", onRetry);
  stage.append(notice);
  return (message) => {
    if (message === undefined) {
      notice.style.display = "none";
      return;
    }
    notice.textContent = `${message} Click to try again.`;
    notice.style.display = "";
  };
}

/** The transport toolbar: frame readout + play/pause + restart. */
export function buildTransport(deps: { runtime: Runtime; frameLabel: HTMLElement; renderPanel: () => void }): HTMLElement {
  const { runtime } = deps;
  const toolbar = document.createElement("div");
  toolbar.className = "cl-toolbar";
  const playPause = document.createElement("button");
  playPause.type = "button";
  playPause.className = "cl-btn";
  playPause.textContent = runtime.paused ? "Play" : "Pause";
  playPause.addEventListener("click", () => {
    runtime.setPaused(!runtime.paused);
    playPause.textContent = runtime.paused ? "Play" : "Pause";
  });
  const restart = document.createElement("button");
  restart.type = "button";
  restart.className = "cl-btn";
  restart.textContent = "Restart";
  restart.addEventListener("click", () => {
    runtime.restart(runtime.seed);
    deps.renderPanel();
  });
  toolbar.append(deps.frameLabel, playPause, restart);
  return toolbar;
}
