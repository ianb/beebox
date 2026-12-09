// What a figure that takes keys shows over its canvas (plan:dapple-figure-keys):
// four corner brackets, like a viewfinder, and a small pill with a keyboard
// icon, the cue or the hint, and an Esc keycap. It lies over the canvas and
// takes no pointer input, except the pill: a press on it while the figure
// waits engages it, and one while engaged leaves. figure.css styles it; its variables theme it.
import type { KeysCorner } from "../../core/tea.js";
import type { Shown } from "./state.js";

const SVG = "http://www.w3.org/2000/svg";
export const PILL_ID = "dapple-keys-pill-";
let pillCount = 0;

/** A small keyboard: a rounded body, two rows of keys and a space bar. */
function keyboardIcon(): Element {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("class", "dapple-keys-icon");
  svg.setAttribute("viewBox", "0 0 16 12");
  svg.setAttribute("aria-hidden", "true");
  const shapes: [string, Record<string, string>][] = [
    ["rect", { x: "0.75", y: "0.75", width: "14.5", height: "10.5", rx: "2", fill: "none", stroke: "currentColor", "stroke-width": "1.5" }],
    ...[3, 6, 9, 12].map((x): [string, Record<string, string>] => ["rect", { x: String(x - 0.75), y: "3", width: "1.5", height: "1.5", fill: "currentColor" }]),
    ...[4.5, 7.5, 10.5].map((x): [string, Record<string, string>] => ["rect", { x: String(x - 0.75), y: "5.5", width: "1.5", height: "1.5", fill: "currentColor" }]),
    ["rect", { x: "4", y: "8", width: "8", height: "1.5", fill: "currentColor" }],
  ];
  for (const [tag, attrs] of shapes) {
    const shape = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attrs)) shape.setAttribute(name, value);
    svg.append(shape);
  }
  return svg;
}

export interface KeysOverlay {
  /** The pill's id, for the canvas's `aria-describedby`. */
  readonly pillId: string;
  /** The overlay element, for the figure's wheel listener (a wheel over the pill lands here, not on the canvas). */
  readonly element: HTMLElement;
  render(view: { shown: Shown; all: boolean; text: string }): void;
  /** Lay the overlay over the canvas again (its size or place changed). */
  place(): void;
  remove(): void;
}

/** Build the overlay right after `canvas`, as its sibling; `onPillPress` runs on a press of the pill, with what the figure showed. */
export function buildOverlay(canvas: HTMLCanvasElement, opts: { corner: KeysCorner; onPillPress: (shown: "wants" | "engaged") => void }): KeysOverlay {
  const overlay = document.createElement("div");
  overlay.className = "dapple-keys";
  overlay.setAttribute("data-corner", opts.corner);
  for (const at of ["tl", "tr", "bl", "br"]) {
    const corner = document.createElement("span");
    corner.className = "dapple-keys-corner";
    corner.setAttribute("data-at", at);
    overlay.append(corner);
  }
  const pill = document.createElement("div");
  pill.className = "dapple-keys-pill";
  const pillId = `${PILL_ID}${String(++pillCount)}`;
  pill.setAttribute("id", pillId);
  const text = document.createElement("span");
  text.className = "dapple-keys-text";
  const cap = document.createElement("kbd");
  cap.className = "dapple-keys-cap";
  cap.textContent = "Esc";
  pill.append(keyboardIcon(), text, cap);
  overlay.append(pill);
  const onPill = (e: PointerEvent): void => {
    const shown = overlay.getAttribute("data-dapple-keys");
    if ((shown !== "wants" && shown !== "engaged") || !e.isPrimary) return;
    // Keep the press from moving focus to the page: the figure decides where focus goes.
    e.preventDefault();
    opts.onPillPress(shown);
  };
  pill.addEventListener("pointerdown", onPill);
  canvas.after(overlay);

  const place = (): void => {
    overlay.style.left = `${String(canvas.offsetLeft)}px`;
    overlay.style.top = `${String(canvas.offsetTop)}px`;
    overlay.style.width = `${String(canvas.offsetWidth)}px`;
    overlay.style.height = `${String(canvas.offsetHeight)}px`;
  };
  place();
  return {
    pillId,
    element: overlay,
    render: ({ shown, all, text: words }) => {
      overlay.setAttribute("data-dapple-keys", shown);
      if (all && shown === "engaged") overlay.setAttribute("data-dapple-keys-all", "");
      else overlay.removeAttribute("data-dapple-keys-all");
      text.textContent = words;
      place();
    },
    place,
    remove: () => {
      pill.removeEventListener("pointerdown", onPill);
      overlay.remove();
    },
  };
}
