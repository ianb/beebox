// HTML nodes (plan:canvas-loop-html-layer, track A): `v.popup` and
// `v.buttons` return an empty `at` node whose spec sits in a side map, as a
// paper scope's does. The resolve walk meets the node where the sketch
// returned it, maps its anchor through the `at` scopes around it into canvas
// pixels, adds it to the frame's HTML list and leaves it out of the scene, so
// no renderer or hit test sees it. The checks run on that real occurrence: a
// node returned inside a picture body or mask artwork, returned twice, or
// sharing a key is refused there.
import { SketchUsageError } from "../../core/errors.js";
import type { Vec2 } from "../../core/paint.js";
import type { ButtonItem, ButtonsAnchor, KeysCorner, PopupOptions, PopupSide, Vec2Like } from "../../core/tea.js";
import { apply } from "../mat.js";
import type { Mat, SceneNode } from "../nodes.js";
import { checkNumbers } from "./checks.js";
import { checkKeys } from "./options.js";
import type { ButtonSpecItem, ButtonsSpec, HtmlPlaced, HtmlSpec, PopupSpec } from "../html/nodes.js";

export { escapeMarkdown } from "../html/escape.js";

/** What a call made: its spec and its point in the coordinates where it was drawn. */
export interface HtmlMade {
  readonly spec: HtmlSpec;
  readonly at: Vec2;
}

const SIDES: readonly PopupSide[] = ["top", "bottom", "left", "right"];
const CORNERS: readonly KeysCorner[] = ["top-left", "top-right", "bottom-left", "bottom-right"];
const DEFAULT_MAX_WIDTH = 280;
/** Elements (popups, button groups and their buttons) one frame may hold. */
export const MOST_ELEMENTS = 64;
/** Markdown characters one frame may hold. */
export const MOST_MARKDOWN = 65_536;
const MOST_LABEL = 80;

function checkKey(...[call, key, what]: [string, unknown, string?]): string {
  if (typeof key !== "string" || key.length === 0 || key.length > 64) throw new SketchUsageError({ detail: `${call}: ${what ?? "key"} must be a string of 1 to 64 characters, got ${typeof key === "string" ? JSON.stringify(key) : String(key)}` });
  return key;
}

function checkAnchor(call: string, anchor: unknown): Vec2 {
  if (typeof anchor !== "object" || anchor === null || !("x" in anchor) || !("y" in anchor)) throw new SketchUsageError({ detail: `${call}: the anchor must be { x, y }` });
  const { x, y } = anchor;
  if (typeof x !== "number" || typeof y !== "number") throw new SketchUsageError({ detail: `${call}: the anchor's x and y must be numbers` });
  checkNumbers(call, { values: { x, y } });
  return [x, y];
}

/** The spec and local anchor for `v.popup(key, anchor, markdown, options)`, checked at the call. */
export function popupSpec(...[key, anchor, markdown, options]: [unknown, Vec2Like, unknown, PopupOptions | undefined]): { spec: PopupSpec; at: Vec2 } {
  const call = "popup";
  const k = checkKey(call, key);
  const at = checkAnchor(call, anchor);
  if (typeof markdown !== "string") throw new SketchUsageError({ detail: `popup("${k}"): markdown must be a string` });
  const o = options ?? {};
  checkKeys(call, { options: o, keys: ["side", "maxWidth", "close"], what: "option" });
  const side = SIDES.find((s) => s === (o.side ?? "top"));
  if (side === undefined) throw new SketchUsageError({ detail: `popup("${k}"): side must be one of ${SIDES.join(", ")}, got ${String(o.side)}` });
  const maxWidth = o.maxWidth ?? DEFAULT_MAX_WIDTH;
  checkNumbers(call, { values: { maxWidth }, nonNegative: ["maxWidth"] });
  if (o.close !== undefined && typeof o.close !== "boolean") throw new SketchUsageError({ detail: `popup("${k}"): close must be true or false` });
  return { spec: { kind: "popup", key: k, markdown, side, maxWidth, close: o.close === true }, at };
}

/** The spec and local anchor for `v.buttons(key, anchor, items)`, checked at the call. */
export function buttonsSpec(...[key, anchor, items]: [unknown, ButtonsAnchor, unknown]): { spec: ButtonsSpec; at: Vec2 } {
  const call = "buttons";
  const k = checkKey(call, key);
  const at = checkAnchor(call, anchor);
  checkKeys(call, { options: anchor, keys: ["x", "y", "corner", "direction"], what: "anchor key" });
  const corner = CORNERS.find((c) => c === (anchor.corner ?? "top-left"));
  if (corner === undefined) throw new SketchUsageError({ detail: `buttons("${k}"): corner must be one of ${CORNERS.join(", ")}, got ${String(anchor.corner)}` });
  const direction = (["row", "column"] as const).find((d) => d === (anchor.direction ?? "row"));
  if (direction === undefined) throw new SketchUsageError({ detail: `buttons("${k}"): direction must be "row" or "column", got ${String(anchor.direction)}` });
  if (!Array.isArray(items) || items.length === 0) throw new SketchUsageError({ detail: `buttons("${k}"): items must be a non-empty list of { key, label }` });
  const list = items.map((raw: unknown, i): ButtonSpecItem => {
    if (typeof raw !== "object" || raw === null) throw new SketchUsageError({ detail: `buttons("${k}"): item ${i} must be { key, label }` });
    const item: Partial<ButtonItem> = raw;
    checkKeys(call, { options: item, keys: ["key", "label", "pressed", "disabled"], what: "item key" });
    const label = item.label;
    if (typeof label !== "string" || label.length === 0 || label.length > MOST_LABEL) throw new SketchUsageError({ detail: `buttons("${k}"): item ${i}'s label must be a string of 1 to ${MOST_LABEL} characters` });
    for (const flag of ["pressed", "disabled"] as const) {
      if (item[flag] !== undefined && typeof item[flag] !== "boolean") throw new SketchUsageError({ detail: `buttons("${k}"): item ${i}'s ${flag} must be true or false` });
    }
    return { key: checkKey(call, item.key, `item ${i}'s key`), label, pressed: item.pressed, disabled: item.disabled === true };
  });
  return { spec: { kind: "buttons", key: k, corner, direction, items: list }, at };
}

/** Where the resolve walk is when it meets an HTML node. */
export interface HtmlAt {
  readonly matrix: Mat;
  readonly picture: string | undefined;
  readonly inMask: boolean;
}

/** The frame's HTML nodes, gathered by the resolve walk. */
export class HtmlCollector {
  readonly #specs = new WeakMap<SceneNode, HtmlMade>();
  #placed: HtmlPlaced[] = [];
  #seen = new Set<SceneNode>();
  #keys = new Set<string>();
  #elements = 0;
  #markdown = 0;

  /** Keep `node`'s spec for the walk. */
  made(node: SceneNode, made: HtmlMade): void {
    this.#specs.set(node, made);
  }

  /** Whether `node` is an HTML node (`v.popup`, `v.buttons`). */
  has(node: SceneNode): boolean {
    return this.#specs.has(node);
  }

  /** Start a frame. */
  begin(): void {
    this.#placed = [];
    this.#seen = new Set();
    this.#keys = new Set();
    this.#elements = 0;
    this.#markdown = 0;
  }

  /** The frame's nodes in draw order. */
  take(): readonly HtmlPlaced[] {
    return this.#placed;
  }

  /** Whether `node` is an HTML node; if so, gather it here (the walk drops it from the scene). */
  collect(node: SceneNode, where: HtmlAt): boolean {
    const made = this.#specs.get(node);
    if (made === undefined) return false;
    const { spec } = made;
    const call = `${spec.kind}("${spec.key}")`;
    if (where.picture !== undefined) throw new SketchUsageError({ detail: `${call} inside the body of ${where.picture}: an HTML node sits over the canvas, not in a picture; return it from draw outside the picture` });
    if (where.inMask) throw new SketchUsageError({ detail: `${call} in mask artwork: an HTML node is not drawing; return it outside the mask` });
    if (this.#seen.has(node)) throw new SketchUsageError({ detail: `${call} returned twice in one frame: make one node per card` });
    this.#seen.add(node);
    const keys = spec.kind === "popup" ? [spec.key] : [spec.key, ...spec.items.map((i) => i.key)];
    for (const key of keys) {
      if (this.#keys.has(key)) throw new SketchUsageError({ detail: `${call}: key "${key}" is used twice in this frame; HTML node and button keys are unique` });
      this.#keys.add(key);
    }
    this.#elements += keys.length;
    if (spec.kind === "popup") this.#markdown += spec.markdown.length;
    if (this.#elements > MOST_ELEMENTS) throw new SketchUsageError({ detail: `${call}: more than ${MOST_ELEMENTS} HTML elements (popups, button groups and buttons) in one frame` });
    if (this.#markdown > MOST_MARKDOWN) throw new SketchUsageError({ detail: `${call}: more than ${MOST_MARKDOWN} characters of popup Markdown in one frame` });
    this.#placed.push({ spec, anchor: apply(where.matrix, made.at) });
    return true;
  }
}
