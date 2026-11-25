// Key engagement on a figure's canvas (plan:canvas-loop-figure-keys): the DOM
// half of state.ts. A sketch with no `keys` gets no tab stop, no chip and
// no key input. One that declares keys gets a tab stop, a chip under the
// canvas, and its declared keys while engaged: each keydown is kept from the
// page (repeats too) and sent once; its keyup is paired by the physical key,
// whatever the modifiers are by then.
import type { KeysDecl } from "../../core/tea.js";
import { declaresKey } from "../../headless/keys-decl.js";
import type { Runtime } from "../runtime/engine.js";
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

let chipCount = 0;
const CHIP_ID = "cl-keys-chip-";

/** The visible share of the canvas, out of what the viewport could show of it. */
function visibleShare(entry: IntersectionObserverEntry): number {
  const full = Math.min(entry.boundingClientRect.height, entry.rootBounds?.height ?? Number.POSITIVE_INFINITY);
  return full <= 0 ? 0 : Math.min(1, entry.intersectionRect.height / full);
}

function buildChip(): { chip: HTMLElement; hint: HTMLElement; cueText: HTMLElement } {
  const chip = document.createElement("div");
  chip.className = "cl-keys-chip";
  chip.setAttribute("id", `${CHIP_ID}${String(++chipCount)}`);
  const hint = document.createElement("span");
  hint.className = "cl-keys-hint";
  const cueText = document.createElement("span");
  cueText.className = "cl-keys-cue";
  chip.append(hint, cueText);
  return { chip, hint, cueText };
}

/**
 * Wire key engagement onto `canvas` for a sketch declaring `keys`; the chip
 * goes right after `chipAfter` (default: the canvas). Returns the handle the
 * figure drives with its running state.
 */
/**
 * Clear what an earlier key engagement left on a reused canvas (a React
 * figure swapping sketches). Only engagement's own marks: a host's tabindex
 * or description on a canvas never engaged stays.
 */
function clearCanvas(canvas: HTMLCanvasElement): void {
  if (canvas.getAttribute("aria-describedby")?.startsWith(CHIP_ID) === true) canvas.removeAttribute("aria-describedby");
  if (canvas.getAttribute("data-cl-keys") === null) return;
  for (const name of ["tabindex", "data-cl-keys", "data-cl-keys-all"]) canvas.removeAttribute(name);
}

/**
 * Watch for anything the person does on the page before a figure that is the
 * page starts: started before the figure's async start, so a Tab or a click
 * during it cancels the page start (keys.ts's `userActed`).
 */
export function watchActed(): { acted: () => boolean; stop: () => void } {
  let acted = false;
  const mark = (): void => void (acted = true);
  const types = ["pointerdown", "keydown", "focusin"] as const;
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
    else if (message !== undefined) console.warn(`canvas-loop: ${message}`);
  };
}

export function wireKeys(canvas: HTMLCanvasElement, opts: { runtime: Runtime; keys: KeysDecl | undefined; engage: "press" | "page"; chipAfter?: HTMLElement; actedBefore?: boolean }): KeysHandle {
  const { runtime, keys } = opts;
  clearCanvas(canvas);
  if (keys === undefined) return NOOP;
  let state: KeyState = initialKeyState({ all: keys.use === "all", engage: opts.engage });
  if (opts.actedBefore === true) state = nextKeyState(state, { type: "userActed" }).state;
  const held = new Map<string, string>();
  const { chip, hint, cueText } = buildChip();
  hint.textContent = keys.hint === undefined ? "⌨" : `⌨ ${keys.hint}`;
  (opts.chipAfter ?? canvas).after(chip);
  canvas.setAttribute("aria-describedby", chip.getAttribute("id") ?? "");

  const render = (): void => {
    const shown = shownState(state);
    canvas.setAttribute("data-cl-keys", shown);
    if (state.all && shown === "engaged") canvas.setAttribute("data-cl-keys-all", "");
    else canvas.removeAttribute("data-cl-keys-all");
    chip.setAttribute("data-cl-keys", shown);
    cueText.textContent = cue(state);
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
    tabStop: () => canvas.setAttribute("tabindex", "0"),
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

  const onKeyDown = (e: KeyboardEvent): void => {
    // A key that confirms IME composition (Safari reports keyCode 229) is the input method's, not the sketch's.
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") return send({ type: "escape" });
    if (e.ctrlKey || e.metaKey) return;
    if (state.all && state.focused && !state.armed && e.key === "Enter" && !e.repeat) {
      e.preventDefault();
      return send({ type: "enter" });
    }
    if (shownState(state) !== "engaged" || e.key === "Tab" || !declaresKey(keys, e.key)) return;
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
  const onBlur = (): void => send({ type: "blur" });
  const onWindowBlur = (): void => send({ type: "windowBlur" });
  const onVisibility = (): void => {
    if (document.visibilityState === "hidden") send({ type: "hidden" });
  };
  // Any input before a page start cancels it: the person has started doing something else.
  const onActed = (): void => {
    if (state.pageStart === "pending") send({ type: "userActed" });
  };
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
  const resized = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(observe);
  resized?.observe(canvas);
  win?.addEventListener("resize", observe);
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
      win?.removeEventListener("blur", onWindowBlur);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("pointerdown", onActed, true);
      document.removeEventListener("keydown", onActed, true);
      document.removeEventListener("focusin", onActed, true);
      win?.removeEventListener("resize", observe);
      resized?.disconnect();
      observer?.disconnect();
      held.clear();
      chip.remove();
      if (document.activeElement === canvas) canvas.blur();
      clearCanvas(canvas);
    },
  };
}
