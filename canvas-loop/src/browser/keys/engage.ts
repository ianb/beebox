// Key engagement on a figure's canvas (plan:canvas-loop-figure-keys): the DOM
// half of state.ts. A sketch with no `keys` gets no tab stop, no chip and
// no key input. One that declares keys gets a tab stop, a chip under the
// canvas, and its declared keys while engaged: each keydown is kept from the
// page (repeats too) and sent once; its keyup is paired by the physical key,
// whatever the modifiers are by then.
import type { KeysDecl } from "../../core/tea.js";
import { declaresKey } from "../../headless/keys-decl.js";
import type { Runtime } from "../runtime/engine.js";
import { cue, initialKeyState, nextKeyState, shownState, type KeyEffect, type KeyEvent, type KeyState } from "./state.js";

export interface KeysHandle {
  /** The figure drew a frame, or recovered after a lost device. */
  running(): void;
  /** The figure failed or lost its device: it takes no keys until it runs again. */
  stopped(): void;
  teardown(): void;
}

const NOOP: KeysHandle = { running: () => {}, stopped: () => {}, teardown: () => {} };

/** Visibility thresholds: every 5%, so a partly visible canvas keeps reporting while it scrolls. */
const THRESHOLDS = Array.from({ length: 21 }, (_, i) => i / 20);

let chipCount = 0;

/** The visible share of the canvas, out of what the viewport could show of it. */
function visibleShare(entry: IntersectionObserverEntry): number {
  const full = Math.min(entry.boundingClientRect.height, entry.rootBounds?.height ?? Number.POSITIVE_INFINITY);
  return full <= 0 ? 0 : Math.min(1, entry.intersectionRect.height / full);
}

function buildChip(): { chip: HTMLElement; hint: HTMLElement; cueText: HTMLElement } {
  const chip = document.createElement("div");
  chip.className = "cl-keys-chip";
  chip.setAttribute("id", `cl-keys-chip-${String(++chipCount)}`);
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
export function wireKeys(canvas: HTMLCanvasElement, opts: { runtime: Runtime; keys: KeysDecl | undefined; engage: "press" | "page"; chipAfter?: HTMLElement }): KeysHandle {
  const { runtime, keys } = opts;
  if (keys === undefined) {
    canvas.removeAttribute("tabindex");
    return NOOP;
  }
  let state: KeyState = initialKeyState({ all: keys.use === "all", engage: opts.engage });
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
    dropHeld: () => held.clear(),
    tabStop: () => void (canvas.tabIndex = 0),
    noTabStop: () => void (canvas.tabIndex = -1),
  };
  const send = (event: KeyEvent): void => {
    const next = nextKeyState(state, event);
    state = next.state;
    render();
    for (const name of next.effects) effect[name]();
  };

  const onKeyDown = (e: KeyboardEvent): void => {
    // A key that confirms IME composition (Safari reports keyCode 229) is the input method's, not the sketch's.
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") return send({ type: "escape" });
    if (state.all && state.focused && !state.armed && e.key === "Enter") {
      e.preventDefault();
      return send({ type: "enter" });
    }
    if (shownState(state) !== "engaged" || e.ctrlKey || e.metaKey || e.key === "Tab" || !declaresKey(keys, e.key)) return;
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
  const observer = typeof IntersectionObserver === "undefined" ? undefined : new IntersectionObserver((entries) => {
    const last = entries.at(-1);
    if (last !== undefined) send({ type: "visible", fraction: visibleShare(last) });
  }, { threshold: THRESHOLDS });
  observer?.observe(canvas);
  canvas.tabIndex = -1;
  render();

  return {
    running: () => send({ type: "running" }),
    stopped: () => send({ type: "stopped" }),
    teardown: () => {
      canvas.removeEventListener("keydown", onKeyDown);
      canvas.removeEventListener("keyup", onKeyUp);
      canvas.removeEventListener("pointerdown", onPress);
      canvas.removeEventListener("focus", onFocus);
      canvas.removeEventListener("blur", onBlur);
      win?.removeEventListener("blur", onWindowBlur);
      document.removeEventListener("visibilitychange", onVisibility);
      document.removeEventListener("pointerdown", onActed, true);
      document.removeEventListener("keydown", onActed, true);
      observer?.disconnect();
      held.clear();
      chip.remove();
    },
  };
}
