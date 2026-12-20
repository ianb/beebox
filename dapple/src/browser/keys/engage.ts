// Key and wheel engagement on a figure's canvas (plan:dapple-figure-keys,
// plan:dapple-wheel-and-pinch): the DOM half of state.ts. A figure with
// no `keys` and no wheel gets no tab stop, no overlay and no key input. One
// that declares keys gets a tab stop, corner brackets and a hint over the
// canvas (overlay.ts), and its declared keys while engaged: each keydown is
// kept from the page (repeats too) and sent once; its keyup is paired by the
// physical key, whatever the modifiers are by then. One that declares the
// wheel gets the same overlay, is focusable by a press but is no tab stop
// unless it takes keys too, and gets the wheel while engaged. A pinch
// (Ctrl-wheel) goes to a figure that declares it whenever it runs.
import type { GesturesDecl, KeysDecl } from "../../core/tea.js";
import { declaresKey } from "../../headless/keys-decl.js";
import { declaresGesture, parseEngagement } from "../../headless/gestures-decl.js";
import type { Runtime } from "../runtime/engine.js";
import { coords, shownScale } from "../canvas-dom.js";
import { buildOverlay, PILL_ID } from "./overlay.js";
import { wheelGesture } from "./wheel.js";
import { cardScrolls, inLayer } from "../html/layer.js";
import { cue, initialKeyState, nextKeyState, shownState, VISIBLE_ENOUGH, type KeyEffect, type KeyEvent, type KeyState } from "./state.js";

export interface KeysHandle {
  /** The figure drew a frame, or recovered after a lost device. */
  running(): void;
  /** The figure failed or lost its device: it takes no keys until it runs again. */
  stopped(): void;
  teardown(): void;
}

const NOOP: KeysHandle = { running: () => {}, stopped: () => {}, teardown: () => {} };

/**
 * The observer's thresholds, as shares of the canvas's area: 0, 1, and the
 * one where the visible height crosses the engagement cutoff for this canvas
 * and viewport, so a scroll across the cutoff is always reported.
 */
function thresholds(canvasHeight: number, viewportHeight: number): number[] {
  if (canvasHeight <= 0) return [0, 1];
  const cut = (VISIBLE_ENOUGH * Math.min(canvasHeight, viewportHeight)) / canvasHeight;
  // Every 2% as well: a canvas also clipped sideways crosses the height cutoff at a smaller area share.
  const steps = Array.from({ length: 51 }, (_, i) => i / 50);
  return [...new Set([...steps, Math.min(1, Math.max(0, cut))])].toSorted((a, b) => a - b);
}


/** The visible share of the canvas, out of what the viewport could show of it. */
function visibleShare(entry: IntersectionObserverEntry): number {
  const full = Math.min(entry.boundingClientRect.height, entry.rootBounds?.height ?? Number.POSITIVE_INFINITY);
  return full <= 0 ? 0 : Math.min(1, entry.intersectionRect.height / full);
}

/**
 * Clear what an earlier key engagement left on a reused canvas (a React
 * figure swapping modules). Only engagement's own marks: a host's tabindex
 * or description on a canvas never engaged stays.
 */
function clearCanvas(canvas: HTMLCanvasElement): void {
  if (canvas.getAttribute("aria-describedby")?.startsWith(PILL_ID) === true) canvas.removeAttribute("aria-describedby");
  if (canvas.getAttribute("data-dapple-keys") === null) return;
  for (const name of ["tabindex", "data-dapple-keys"]) canvas.removeAttribute(name);
}

/**
 * Watch for anything the person does on the page before a figure that is the
 * page starts: started before the figure's async start, so a Tab or a click
 * during it cancels the page start (keys.ts's `userActed`).
 */
export function watchActed(): { acted: () => boolean; stop: () => void } {
  let acted = false;
  const mark = (): void => void (acted = true);
  // A wheel too: a reader scrolling while a whole-page figure starts keeps the page's scroll.
  const types = ["pointerdown", "keydown", "focusin", "wheel"] as const;
  for (const type of types) document.addEventListener(type, mark, true);
  return { acted: () => acted, stop: () => { for (const type of types) document.removeEventListener(type, mark, true); } };
}

/**
 * A figure's device notice that also drives its keys: a lost device stops
 * them, its recovery (no message) starts them again. Without a host
 * `onNotice`, a notice is a console warning.
 */
export function noticeWithKeys(keys: () => KeysHandle | undefined, onNotice: ((message: string | undefined) => void) | undefined): (message: string | undefined) => void {
  return (message) => {
    if (message === undefined) keys()?.running();
    else keys()?.stopped();
    if (onNotice !== undefined) onNotice(message);
    else if (message !== undefined) console.warn(`dapple: ${message} (docs/embed-html.md#mountfigure)`);
  };
}

/** The figure's wheel listener: a pinch to a pinch figure that runs, a scroll to an engaged wheel figure; anything else is the page's. */
function wheelListener(canvas: HTMLCanvasElement, a: { runtime: Runtime; pinch: boolean; wheel: boolean; running: () => boolean; engaged: () => boolean }): (e: WheelEvent) => void {
  return (e) => {
    const gesture = wheelGesture(e, shownScale(canvas));
    const at = coords(canvas, e);
    if (gesture.kind === "pinch") {
      // Ctrl-wheel is a pinch whatever else the figure takes: one that does not take pinch leaves it to the page's zoom.
      if (!a.pinch || !a.running()) return;
      e.preventDefault();
      a.runtime.pinch({ ...at, scale: gesture.scale });
      return;
    }
    // A card over the canvas that can scroll that way keeps the wheel.
    if (!a.wheel || !a.engaged() || cardScrolls(e)) return;
    e.preventDefault();
    a.runtime.wheel({ ...at, dx: gesture.dx, dy: gesture.dy });
  };
}

/** A figure that takes only pinch: no overlay and no tab stop, the wheel listener while it runs. */
function wirePinchOnly(canvas: HTMLCanvasElement, a: { runtime: Runtime; layer: HTMLElement | undefined }): KeysHandle {
  let running = false;
  const onWheel = wheelListener(canvas, { runtime: a.runtime, pinch: true, wheel: false, running: () => running, engaged: () => false });
  // A pinch over the HTML layer (a card) is the figure's too.
  const targets = a.layer === undefined ? [canvas] : [canvas, a.layer];
  for (const target of targets) target.addEventListener("wheel", onWheel, { passive: false });
  return {
    running: () => void (running = true),
    stopped: () => void (running = false),
    teardown: () => {
      for (const target of targets) target.removeEventListener("wheel", onWheel);
    },
  };
}

/** The figure's HTML layer (html/layer.ts), as engagement uses it. */
export interface FigureHtml {
  readonly element: HTMLElement;
  /** Close the topmost closable popup on screen; false when none shows. */
  closeTop(): boolean;
}

/**
 * Engagement over the figure's HTML layer. A press on its buttons, cards and
 * links engages the figure as a press on the canvas does, and still acts;
 * Tab, Enter and Space on a button do not move focus. Focus leaving the layer
 * for the page, not back to the canvas, is a blur. Esc over an engaged figure
 * closes its topmost closable card first, sent as that card's close (Esc is
 * never a figure key); with none open, Esc leaves. A held Esc acts once.
 */
function wireLayer(canvas: HTMLCanvasElement, a: { html: FigureHtml | undefined; send: (event: KeyEvent) => void; engaged: () => boolean }): { closeCard: (e: KeyboardEvent) => boolean; teardown: () => void } {
  const layer = a.html?.element;
  const closeCard = (e: KeyboardEvent): boolean => {
    if (!a.engaged() || a.html?.closeTop() !== true) return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  };
  // On the figure's buttons, or in a card with no close (a closable card closes itself, layer.ts); with no card to close, it leaves, as on the canvas. Focus stays where it is.
  const onKey = (e: KeyboardEvent): void => {
    if (e.key !== "Escape" || e.isComposing || e.repeat || closeCard(e) || !a.engaged()) return;
    a.send({ type: "blur" });
  };
  const onPress = (e: PointerEvent): void => {
    if (!e.isPrimary) return;
    a.send({ type: "press" });
    // Focus already in the layer (Tab to a button, then a click on it) still counts as the figure's, so the press moves none: give it to the canvas, where keys are read.
    const active = typeof document === "undefined" ? null : document.activeElement;
    if (active !== canvas && inLayer(layer, active)) canvas.focus({ preventScroll: true });
  };
  const onOut = (e: FocusEvent): void => {
    if (e.relatedTarget !== canvas && !inLayer(layer, e.relatedTarget)) a.send({ type: "blur" });
  };
  layer?.addEventListener("focusout", onOut);
  layer?.addEventListener("keydown", onKey);
  layer?.addEventListener("pointerdown", onPress);
  return {
    closeCard,
    teardown: () => {
      layer?.removeEventListener("focusout", onOut);
      layer?.removeEventListener("keydown", onKey);
      layer?.removeEventListener("pointerdown", onPress);
    },
  };
}

const media = (query: string): boolean => typeof matchMedia === "function" && matchMedia(query).matches;
const coarsePointer = (): boolean => media("(pointer: coarse)");
/** A phone or a tablet on its own: a finger, nothing that hovers, no mouse or trackpad. No keyboard or wheel is likely, so the overlay would offer what the device cannot do. */
const touchOnly = (): boolean => media("(hover: none) and (pointer: coarse)") && !media("(any-pointer: fine)");
/** On the overlay while the device is touch-only and no key has been pressed: figure.css hides it. */
export const TOUCH_ONLY = "data-dapple-keys-touch";

/** On a touch-only device, keep the overlay out of sight until a key is pressed (a keyboard was joined to it after all). Returns the stop. */
function hideOnTouchOnly(overlay: HTMLElement): () => void {
  if (!touchOnly()) return () => {};
  const stop = (): void => document.removeEventListener("keydown", onKey, true);
  const onKey = (): void => {
    overlay.removeAttribute(TOUCH_ONLY);
    stop();
  };
  overlay.setAttribute(TOUCH_ONLY, "");
  document.addEventListener("keydown", onKey, true);
  return stop;
}

/**
 * Wire engagement onto `canvas` for a figure declaring `keys` or gestures;
 * its overlay goes right after the canvas. Returns the handle the figure
 * drives with its running state.
 */
export function wireKeys(canvas: HTMLCanvasElement, opts: { runtime: Runtime; keys: KeysDecl | undefined; gestures?: GesturesDecl | undefined; engage: "press" | "page"; actedBefore?: boolean; html?: FigureHtml }): KeysHandle {
  const { runtime, keys, gestures, html } = opts;
  const layer = html?.element;
  clearCanvas(canvas);
  const takesWheel = declaresGesture(gestures, "wheel");
  const takesPinch = declaresGesture(gestures, "pinch");
  if (keys === undefined && !takesWheel) return takesPinch ? wirePinchOnly(canvas, { runtime, layer }) : NOOP;
  const look = parseEngagement(keys, gestures);
  let state: KeyState = initialKeyState({ all: keys?.use === "all", engage: opts.engage, inputs: { keys: keys !== undefined, wheel: takesWheel }, coarse: coarsePointer() });
  if (opts.actedBefore === true) state = nextKeyState(state, { type: "userActed" }).state;
  const held = new Map<string, string>();
  // The pill's press engages while waiting, as a press on the canvas does, and leaves while engaged; `send` is defined below and runs later.
  const overlay = buildOverlay(canvas, { corner: look.corner, onPillPress: (shown) => send({ type: shown === "wants" ? "press" : "leave" }) });
  canvas.setAttribute("aria-describedby", overlay.pillId);
  const stopTouchWatch = hideOnTouchOnly(overlay.element);

  const render = (): void => {
    const shown = shownState(state);
    canvas.setAttribute("data-dapple-keys", shown);
    // Engaged, the pill shows the figure's hint; otherwise how to start.
    overlay.render({ shown, all: state.all, text: shown === "engaged" ? (look.hint ?? cue(state)) : cue(state) });
  };
  const release = (): void => {
    for (const key of held.values()) runtime.key({ type: "keyup", key });
    held.clear();
  };
  const effect: Record<KeyEffect, () => void> = {
    focus: () => canvas.focus(),
    focusQuietly: () => canvas.focus({ preventScroll: true }),
    blur: () => canvas.blur(),
    scrollIntoView: () => canvas.scrollIntoView({ block: "nearest" }),
    releaseHeld: release,
    // A figure that takes only the wheel is focusable by a press, not a tab stop.
    tabStop: () => canvas.setAttribute("tabindex", keys === undefined ? "-1" : "0"),
    // No tabindex at all: a stopped canvas cannot take focus, by Tab or by a press.
    noTabStop: () => canvas.removeAttribute("tabindex"),
  };
  let torn = false;
  const send = (event: KeyEvent): void => {
    // An observer entry queued before teardown must not mark a canvas that has moved on.
    if (torn) return;
    const next = nextKeyState(state, event);
    state = next.state;
    render();
    for (const name of next.effects) effect[name]();
  };

  const figureHtml = wireLayer(canvas, { html, send, engaged: () => shownState(state) === "engaged" });
  const onKeyDown = (e: KeyboardEvent): void => {
    // A key that confirms IME composition (Safari reports keyCode 229) is the input method's, not the figure's.
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") return e.repeat || figureHtml.closeCard(e) ? undefined : send({ type: "escape" });
    if (e.ctrlKey || e.metaKey) return;
    if (state.all && state.focused && !state.armed && e.key === "Enter" && !e.repeat) {
      e.preventDefault();
      return send({ type: "enter" });
    }
    if (keys === undefined || shownState(state) !== "engaged" || e.key === "Tab" || !declaresKey(keys, e.key)) return;
    // Before the repeat check: a held key's auto-repeats would scroll the page too.
    e.preventDefault();
    const id = e.code === "" ? e.key : e.code;
    if (e.repeat || held.has(id)) return;
    runtime.enableSound();
    held.set(id, e.key);
    runtime.key({ type: "keydown", key: e.key });
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    const id = e.code === "" ? e.key : e.code;
    const key = held.get(id);
    if (key === undefined) return;
    held.delete(id);
    runtime.key({ type: "keyup", key });
  };
  const onPress = (e: PointerEvent): void => {
    if (e.isPrimary) send({ type: "press" });
  };
  const onFocus = (): void => send({ type: "focus" });
  // Focus into the figure's own HTML (a card, a button) keeps it engaged, but held keys end: their keyups go elsewhere.
  const onBlur = (e: FocusEvent): void => (inLayer(layer, e.relatedTarget) ? release() : send({ type: "blur" }));
  const onWindowBlur = (): void => send({ type: "windowBlur" });
  const onVisibility = (): void => {
    if (document.visibilityState === "hidden") send({ type: "hidden" });
  };
  // Any input before a page start cancels it: the person has started doing something else.
  const onActed = (): void => {
    if (state.pageStart === "pending") send({ type: "userActed" });
  };
  const onWheel = wheelListener(canvas, { runtime, pinch: takesPinch, wheel: takesWheel, running: () => state.running, engaged: () => shownState(state) === "engaged" });
  // Only with a gesture declared: a non-passive wheel listener holds up the page's scrolling. On the overlay too: a wheel over the pill lands on it, not on the canvas.
  const wheelTargets = takesWheel || takesPinch ? [canvas, overlay.element, ...(layer === undefined ? [] : [layer])] : [];
  for (const target of wheelTargets) target.addEventListener("wheel", onWheel, { passive: false });
  canvas.addEventListener("keydown", onKeyDown);
  canvas.addEventListener("keyup", onKeyUp);
  canvas.addEventListener("pointerdown", onPress);
  canvas.addEventListener("focus", onFocus);
  canvas.addEventListener("blur", onBlur);
  const win = typeof window === "undefined" ? undefined : window;
  win?.addEventListener("blur", onWindowBlur);
  document.addEventListener("visibilitychange", onVisibility);
  document.addEventListener("pointerdown", onActed, true);
  document.addEventListener("keydown", onActed, true);
  document.addEventListener("focusin", onActed, true);
  document.addEventListener("wheel", onActed, { capture: true, passive: true });
  // The cutoff threshold depends on the canvas and viewport heights: rebuild the observer when either changes.
  let observer: IntersectionObserver | undefined;
  let observedFor = "";
  const observe = (): void => {
    if (typeof IntersectionObserver === "undefined") return;
    const heights = [canvas.getBoundingClientRect().height, win?.innerHeight ?? 0];
    const key = heights.map((h) => h.toFixed(0)).join("x");
    if (key === observedFor) return;
    observedFor = key;
    observer?.disconnect();
    observer = new IntersectionObserver((entries) => {
      const last = entries.at(-1);
      if (last !== undefined) send({ type: "visible", fraction: visibleShare(last) });
    }, { threshold: thresholds(heights[0] ?? 0, heights[1] ?? 0) });
    observer.observe(canvas);
  };
  // The overlay copies the canvas's place: a window resize can move the canvas (a host row wrapping) without resizing it.
  const relayout = (): void => {
    observe();
    overlay.place();
  };
  const resized = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(relayout);
  resized?.observe(canvas);
  win?.addEventListener("resize", relayout);
  observe();
  render();

  return {
    running: () => send({ type: "running" }),
    stopped: () => send({ type: "stopped" }),
    teardown: () => {
      torn = true;
      canvas.removeEventListener("keydown", onKeyDown);
      canvas.removeEventListener("keyup", onKeyUp);
      canvas.removeEventListener("pointerdown", onPress);
      canvas.removeEventListener("focus", onFocus);
      canvas.removeEventListener("blur", onBlur);
      figureHtml.teardown();
      win?.removeEventListener("blur", onWindowBlur);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("pointerdown", onActed, true);
      document.removeEventListener("keydown", onActed, true);
      stopTouchWatch();
      document.removeEventListener("focusin", onActed, true);
      document.removeEventListener("wheel", onActed, true);
      for (const target of wheelTargets) target.removeEventListener("wheel", onWheel);
      win?.removeEventListener("resize", relayout);
      resized?.disconnect();
      observer?.disconnect();
      held.clear();
      overlay.remove();
      if (document.activeElement === canvas) canvas.blur();
      clearCanvas(canvas);
    },
  };
}
