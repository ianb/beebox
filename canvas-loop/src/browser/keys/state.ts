// Key engagement as a pure reducer (plan:canvas-loop-figure-keys). A figure
// whose sketch declares keys is in one of three shown states: "none" (not
// running), "wants" (it takes keys, but not now) or "engaged" (keys go to it,
// and are kept from the page). The ring, the chip and the key claim all read
// `shownState`, so what the figure shows is where keys go. engage.ts applies
// the effects to the canvas.

/** Below this share of what could be visible, a figure is not in view. */
export const VISIBLE_ENOUGH = 1 / 3;

export type Shown = "none" | "wants" | "engaged";

export interface KeyState {
  /** The sketch declared `use: "all"`: it engages only by a press or Enter. */
  readonly all: boolean;
  /** `"page"`: the figure is the page, and engages once at start. */
  readonly engage: "press" | "page";
  readonly running: boolean;
  readonly focused: boolean;
  /** Visible share, 0..1; undefined until the first report (counted as visible). */
  readonly visible: number | undefined;
  /** An all-keys figure that was started (a press or Enter); others ignore it. */
  readonly armed: boolean;
  /** The page start: waiting for the first frame and visibility report, or settled. */
  readonly pageStart: "pending" | "settled";
}

export type KeyEvent =
  | { type: "running" }
  | { type: "stopped" }
  | { type: "press" }
  | { type: "focus" }
  | { type: "blur" }
  | { type: "escape" }
  | { type: "enter" }
  | { type: "visible"; fraction: number }
  | { type: "userActed" }
  | { type: "windowBlur" }
  | { type: "hidden" };

export type KeyEffect = "focus" | "focusQuietly" | "blur" | "scrollIntoView" | "releaseHeld" | "tabStop" | "noTabStop";

export function initialKeyState(opts: { all: boolean; engage: "press" | "page" }): KeyState {
  return { all: opts.all, engage: opts.engage, running: false, focused: false, visible: undefined, armed: false, pageStart: opts.engage === "page" ? "pending" : "settled" };
}

const inView = (s: KeyState): boolean => s.visible === undefined || s.visible >= VISIBLE_ENOUGH;

export function shownState(s: KeyState): Shown {
  if (!s.running) return "none";
  return s.focused && inView(s) && (!s.all || s.armed) ? "engaged" : "wants";
}

/** The chip's cue: how to enter or leave, never cut off. */
export function cue(s: KeyState): string {
  switch (shownState(s)) {
    case "none":
      return "";
    case "wants":
      return s.all && s.focused ? "Enter to start" : "Click to use keys";
    case "engaged":
      return s.all ? "Esc to leave" : "Keys on";
  }
}

function step(s: KeyState, event: KeyEvent): { state: KeyState; effects: KeyEffect[] } {
  switch (event.type) {
    case "running":
      return { state: { ...s, running: true }, effects: s.running ? [] : ["tabStop"] };
    case "stopped":
      // Held keys are released into the runtime's queue: a recovered figure resumes its model, so it must hear them go up.
      return { state: { ...s, running: false, armed: false }, effects: ["releaseHeld", "noTabStop", ...(s.focused ? ["blur" as const] : [])] };
    case "press":
      // A stopped figure takes no press: recovery must not find it focused and armed.
      if (!s.running) return { state: s, effects: [] };
      return { state: { ...s, armed: s.all ? true : s.armed }, effects: s.focused ? [] : ["focus"] };
    case "focus":
      return { state: { ...s, focused: true }, effects: inView(s) ? [] : ["scrollIntoView"] };
    case "blur":
      return { state: { ...s, focused: false, armed: false }, effects: [] };
    case "escape":
      // An all-keys figure stops and keeps focus, so Enter starts it again; any other leaves.
      if (s.all && s.armed) return { state: { ...s, armed: false }, effects: [] };
      return { state: s, effects: s.focused ? ["blur"] : [] };
    case "enter":
      return { state: { ...s, armed: s.all && s.focused ? true : s.armed }, effects: [] };
    case "visible": {
      const next = { ...s, visible: event.fraction };
      // Scrolled away while engaged: leave. A figure focused while out of view stays focused, so a scroll into view engages it.
      return { state: next, effects: shownState(s) === "engaged" && !inView(next) ? ["blur"] : [] };
    }
    case "userActed":
      return { state: { ...s, pageStart: "settled" }, effects: [] };
    case "windowBlur":
    case "hidden":
      return { state: s, effects: [] };
  }
}

/** The page start, once the figure runs and its visibility is known; settled either way. */
function startPage(s: KeyState): { state: KeyState; effects: KeyEffect[] } {
  if (s.pageStart !== "pending" || !s.running || s.visible === undefined) return { state: s, effects: [] };
  const settled = { ...s, pageStart: "settled" as const };
  return { state: settled, effects: !s.all && inView(s) && !s.focused ? ["focusQuietly"] : [] };
}

/**
 * The next state and what to do. Leaving "engaged" releases held keys, a
 * stop included (they queue for a recovered runtime; a failed one never
 * reads them).
 * Switching window or tab releases them and keeps the state.
 */
export function nextKeyState(s: KeyState, event: KeyEvent): { state: KeyState; effects: KeyEffect[] } {
  const stepped = step(s, event);
  const started = startPage(stepped.state);
  const effects = [...stepped.effects, ...started.effects];
  const left = shownState(s) === "engaged" && shownState(started.state) !== "engaged";
  const away = event.type === "windowBlur" || event.type === "hidden";
  if ((left || away) && started.state.running && !effects.includes("releaseHeld")) effects.unshift("releaseHeld");
  // A blur effect will also arrive as a blur event, which leaves nothing more to release.
  return { state: started.state, effects };
}
