// What a frame's HTML nodes are (plan:canvas-loop-html-layer): the specs the
// recorder gathers from `v.popup` and `v.buttons` (scene/recorder/html.ts),
// which the browser layer shows and a headless run draws and lists.
import type { Vec2 } from "../../core/paint.js";
import type { KeysCorner, PopupSide } from "../../core/tea.js";

/** A popup card: Markdown on a side of its anchor. */
export interface PopupSpec {
  readonly kind: "popup";
  readonly key: string;
  readonly markdown: string;
  readonly side: PopupSide;
  /** Logical pixels. */
  readonly maxWidth: number;
  readonly close: boolean;
}

/** A button: `pressed` undefined for a plain one, true or false for a toggle. */
export interface ButtonSpecItem {
  readonly key: string;
  readonly label: string;
  readonly pressed: boolean | undefined;
  readonly disabled: boolean;
}

/** A group of buttons with a corner on its anchor. */
export interface ButtonsSpec {
  readonly kind: "buttons";
  readonly key: string;
  readonly corner: KeysCorner;
  readonly direction: "row" | "column";
  readonly items: readonly ButtonSpecItem[];
}

export type HtmlSpec = PopupSpec | ButtonsSpec;

/** One HTML node of a frame: its spec and its anchor in canvas pixels. */
export interface HtmlPlaced {
  readonly spec: HtmlSpec;
  readonly anchor: Vec2;
}
