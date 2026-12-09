// The HTML layer over a figure's canvas (plan:dapple-html-layer, track D):
// one element per `popup` and `buttons` key, kept across frames while the key
// returns, synced from the frame on screen (the surface's `onHtml`). Each
// node sits where its canvas anchor maps to as shown, placed by the pure
// function in scene/html/place.ts in CSS pixels. A press, a `#msg:` link and
// a close reach the runtime as `html` messages. Focus, selection, scroll and
// hover stay in the DOM: they are not the model's. figure.css styles it, its
// `--dapple-card-*` and `--dapple-button-*` variables theme it.
import type { HtmlMsg } from "../../core/tea.js";
import { anchorShown, placeButtons, placePopup } from "../../scene/html/place.js";
import type { ButtonsSpec, HtmlPlaced, PopupSpec } from "../../scene/html/nodes.js";
import type { Markdown } from "../../scene/html/markdown.js";
// A type only: the module itself loads with `import()` on the first popup.
import type * as MarkdownDom from "./markdown-dom.js";

/** CSS pixels between a popup and its anchor. */
const GAP = 8;
/** A button group's text size in logical pixels: it scales with the figure, as `v.control` does. */
const BUTTON_SIZE = 13;

type MarkdownModule = typeof MarkdownDom;

interface PopupEntry {
  readonly kind: "popup";
  readonly root: HTMLElement;
  readonly body: HTMLElement;
  readonly close: HTMLButtonElement;
  spec: PopupSpec;
  /** The Markdown the body shows, or is loading. */
  shown: string | undefined;
}

interface ButtonsEntry {
  readonly kind: "buttons";
  readonly root: HTMLElement;
  spec: ButtonsSpec;
  buttons: Map<string, HTMLButtonElement>;
}

type Entry = PopupEntry | ButtonsEntry;

/** What the layer sends to: the runtime, once the figure runs. */
export interface HtmlTarget {
  html(msg: HtmlMsg): void;
  enableSound(): void;
}

export class HtmlLayer {
  readonly element: HTMLElement;
  readonly #canvas: HTMLCanvasElement;
  readonly #size: { width: number; height: number };
  readonly #images: Readonly<Record<string, Uint8Array>>;
  readonly #urls = new Map<string, string>();
  readonly #entries = new Map<string, Entry>();
  #placed: readonly HtmlPlaced[] = [];
  #target: HtmlTarget | undefined;
  #markdown: Promise<MarkdownModule> | undefined;
  #torn = false;
  #inserted = false;
  /** Watches the canvas and each popup for a new size; made with the layer's first node. */
  #resized: ResizeObserver | undefined;

  constructor(canvas: HTMLCanvasElement, a: { size: { width: number; height: number }; images: Readonly<Record<string, Uint8Array>> | undefined }) {
    this.#canvas = canvas;
    this.#size = a.size;
    this.#images = a.images ?? {};
    // Made now, so the figure's focus and wheel wiring can hold it; put in the page only when a frame first draws an HTML node.
    this.element = document.createElement("div");
    this.element.className = "dapple-html";
  }

  /** The runtime the layer's messages go to. */
  bind(target: HtmlTarget): void {
    this.#target = target;
  }

  /** A stopped figure's controls take no input; a running one's do. */
  setInert(inert: boolean): void {
    this.element.inert = inert;
  }

  /** The frame on screen drew `placed`: make the layer show it. */
  sync(placed: readonly HtmlPlaced[]): void {
    // Called as a frame reaches the screen: a fault here must not stop the drawing.
    try {
      this.#sync(placed);
    } catch (error) {
      console.error("dapple: the HTML layer failed to show a frame's popups and buttons", error);
    }
  }

  #sync(placed: readonly HtmlPlaced[]): void {
    // A figure that draws no HTML node pays nothing per frame.
    if (this.#torn || (placed.length === 0 && this.#entries.size === 0)) return;
    if (!this.#inserted && placed.length > 0) {
      this.#inserted = true;
      this.#canvas.after(this.element);
      this.#resized = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => this.#layout());
      this.#resized?.observe(this.#canvas);
    }
    this.#placed = placed;
    const live = new Set<string>();
    for (const p of placed) {
      live.add(p.spec.key);
      const was = this.#entries.get(p.spec.key);
      if (was !== undefined && was.kind !== p.spec.kind) this.#drop(p.spec.key);
      if (p.spec.kind === "popup") this.#popup(p.spec);
      else this.#buttons(p.spec);
    }
    for (const key of [...this.#entries.keys()]) if (!live.has(key)) this.#drop(key);
    this.#order(placed);
    this.#layout();
  }

  /** The nodes' elements in draw order (Tab order and paint order); moved only when they are out of it. */
  #order(placed: readonly HtmlPlaced[]): void {
    const roots = placed.flatMap((p) => {
      const root = this.#entries.get(p.spec.key)?.root;
      return root === undefined ? [] : [root];
    });
    const now = [...this.element.children];
    if (roots.length === now.length && roots.every((r, i) => r === now[i])) return;
    for (const root of roots) this.element.append(root);
  }

  remove(): void {
    this.#torn = true;
    this.#resized?.disconnect();
    for (const key of [...this.#entries.keys()]) this.#drop(key);
    for (const url of this.#urls.values()) URL.revokeObjectURL(url);
    this.#urls.clear();
    this.element.remove();
  }

  #send(msg: HtmlMsg): void {
    this.#target?.enableSound();
    this.#target?.html(msg);
  }

  /** Focus to the canvas when it can take it, else the layer's first control, else the figure's container (made focusable for this). */
  #refocus(leaving?: HTMLElement): void {
    if (this.#canvas.hasAttribute("tabindex")) {
      this.#canvas.focus({ preventScroll: true });
      return;
    }
    // Not a control in the card being closed, nor in a hidden node.
    const control = [...this.element.querySelectorAll("button:not([disabled]), a[href]")].find((el) => leaving?.contains(el) !== true && el.closest("[hidden]") === null);
    if (control instanceof HTMLElement) {
      control.focus({ preventScroll: true });
      return;
    }
    const container = this.#canvas.parentElement;
    if (container === null) return;
    if (!container.hasAttribute("tabindex")) container.setAttribute("tabindex", "-1");
    container.focus({ preventScroll: true });
  }

  /**
   * Close the topmost closable popup on screen, the one drawn last, as its
   * close button does (Esc over an engaged figure, keys/engage.ts). False
   * when no closable popup shows.
   */
  closeTop(): boolean {
    const top = this.#placed.findLast((p) => p.spec.kind === "popup" && p.spec.close && this.#entries.get(p.spec.key)?.root.hidden === false);
    if (top === undefined) return false;
    this.#send({ type: "html", event: "close", key: top.spec.key });
    return true;
  }

  /** A pointer click on a card's words (not a link or button, not ending a selection) gives focus back to the canvas, so its keys work again. */
  #clickedCard(ev: MouseEvent): void {
    if (ev.detail === 0 || !this.#canvas.hasAttribute("tabindex")) return;
    if (ev.target instanceof Element && ev.target.closest("a[href], button") !== null) return;
    if (document.getSelection()?.isCollapsed === false) return;
    this.#canvas.focus({ preventScroll: true });
  }

  #drop(key: string): void {
    const e = this.#entries.get(key);
    if (e === undefined) return;
    const focused = document.activeElement instanceof Node && e.root.contains(document.activeElement);
    this.#resized?.unobserve(e.root);
    e.root.remove();
    this.#entries.delete(key);
    if (focused) this.#refocus();
  }

  #popup(spec: PopupSpec): void {
    let e = this.#entries.get(spec.key);
    if (e?.kind !== "popup") {
      const root = document.createElement("section");
      root.className = "dapple-popup";
      root.setAttribute("aria-label", spec.key);
      // Focusable by a press: a press on its words keeps focus in the figure, so the figure stays engaged (keys/engage.ts).
      root.tabIndex = -1;
      const close = document.createElement("button");
      close.type = "button";
      close.className = "dapple-popup-close";
      close.setAttribute("aria-label", "Close");
      close.textContent = "×";
      const body = document.createElement("div");
      body.className = "dapple-popup-body";
      root.append(close, body);
      const entry: PopupEntry = { kind: "popup", root, body, close, spec, shown: undefined };
      // As a button's press, a press on the close keeps focus where it was.
      close.addEventListener("pointerdown", (ev) => ev.preventDefault());
      close.addEventListener("click", () => this.#send({ type: "html", event: "close", key: entry.spec.key }));
      root.addEventListener("click", (ev) => this.#clickedCard(ev));
      root.addEventListener("keydown", (ev) => {
        if (ev.key !== "Escape" || ev.repeat || !entry.spec.close) return;
        ev.preventDefault();
        ev.stopPropagation();
        this.#send({ type: "html", event: "close", key: entry.spec.key });
        this.#refocus(root);
      });
      this.element.append(root);
      // A card that grows (an image loading, a font arriving) is placed again; placement measures its border box.
      this.#resized?.observe(root, { box: "border-box" });
      this.#entries.set(spec.key, entry);
      e = entry;
    }
    e.spec = spec;
    if (e.close.hidden !== !spec.close) e.close.hidden = !spec.close;
    if (e.shown !== spec.markdown) this.#fill(e, spec.markdown);
  }

  /** Build the body for `source`; applied only if the popup still shows that source when the module arrives. */
  #fill(e: PopupEntry, source: string): void {
    e.shown = source;
    this.#markdown ??= import("./markdown-dom.js");
    this.#markdown.then(
      (m) => {
        if (this.#torn || this.#entries.get(e.spec.key) !== e || e.shown !== source) return;
        const md: Markdown = m.readMarkdown(source, new Set(Object.keys(this.#images)));
        e.body.replaceChildren(...m.markdownNodes(md, { onMsg: (msg) => this.#send({ type: "html", event: "link", key: e.spec.key, msg }), imageUrl: (name) => this.#imageUrl(name) }));
        this.#layout();
      },
      (error: unknown) => {
        // Offline after a deploy, say: the card still shows its words.
        console.error("dapple: the Markdown module did not load; the popup shows its source", error);
        if (e.shown === source) e.body.textContent = source;
      },
    );
  }

  #imageUrl(name: string): string | undefined {
    const bytes = Object.hasOwn(this.#images, name) ? this.#images[name] : undefined;
    if (bytes === undefined) return undefined;
    let url = this.#urls.get(name);
    if (url === undefined) {
      url = URL.createObjectURL(new Blob([new Uint8Array(bytes)]));
      this.#urls.set(name, url);
    }
    return url;
  }

  #buttons(spec: ButtonsSpec): void {
    let e = this.#entries.get(spec.key);
    const same = e?.kind === "buttons" && e.spec.items.length === spec.items.length && e.spec.items.every((item, i) => item.key === spec.items[i]?.key);
    if (e?.kind !== "buttons" || !same) {
      if (e !== undefined) this.#drop(spec.key);
      const root = document.createElement("div");
      root.className = "dapple-buttons";
      root.setAttribute("role", "group");
      root.setAttribute("aria-label", spec.key);
      const buttons = new Map<string, HTMLButtonElement>();
      for (const item of spec.items) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "dapple-button";
        // A press keeps focus where it was (an engaged canvas stays engaged); Tab still reaches the button.
        b.addEventListener("pointerdown", (ev) => ev.preventDefault());
        b.addEventListener("click", () => this.#send({ type: "html", event: "press", key: item.key }));
        buttons.set(item.key, b);
        root.append(b);
      }
      this.element.append(root);
      e = { kind: "buttons", root, spec, buttons };
      this.#entries.set(spec.key, e);
    }
    e.spec = spec;
    // Written only when they change: a write each frame would make every frame lay the page out again.
    attr(e.root, "data-direction", spec.direction);
    for (const item of spec.items) {
      const b = e.buttons.get(item.key);
      if (b === undefined) continue;
      if (b.textContent !== item.label) b.textContent = item.label;
      if (b.disabled !== item.disabled) b.disabled = item.disabled;
      attr(b, "aria-pressed", item.pressed === undefined ? undefined : String(item.pressed));
    }
  }

  /**
   * Lay the layer over the canvas, then each node by its anchor: the canvas's box and the nodes' sizes are read
   * before positions are written, every value is written only when it changes, and a node moves by `transform`, so a
   * frame where only positions change lays nothing out again.
   */
  #layout(): void {
    const c = this.#canvas;
    const at = { left: c.offsetLeft, top: c.offsetTop, w: c.offsetWidth, h: c.offsetHeight };
    css(this.element, "left", `${String(at.left)}px`);
    css(this.element, "top", `${String(at.top)}px`);
    css(this.element, "width", `${String(at.w)}px`);
    css(this.element, "height", `${String(at.h)}px`);
    const stage = { w: at.w, h: at.h };
    // CSS pixels per logical pixel, on each axis.
    const k = this.#size.width > 0 && stage.w > 0 ? stage.w / this.#size.width : 1;
    const ky = this.#size.height > 0 && stage.h > 0 ? stage.h / this.#size.height : k;
    const logical = { w: this.#size.width, h: this.#size.height };
    // Three passes, so a resize lays the page out once: what decides each node's size, then every size, then every position.
    const shown = this.#placed.flatMap((p) => {
      const e = this.#entries.get(p.spec.key);
      if (e === undefined) return [];
      const visible = anchorShown(p.anchor, logical);
      if (e.root.hidden !== !visible) e.root.hidden = !visible;
      if (!visible) return [];
      if (e.kind === "popup") {
        const most = Math.min(e.spec.maxWidth * k, stage.w);
        css(e.root, "max-width", `${String(most)}px`);
        css(e.root, "min-width", `min(8em, ${String(most)}px)`);
        css(e.root, "max-height", `${String(stage.h)}px`);
      } else css(e.root, "font-size", `${String(BUTTON_SIZE * k)}px`);
      return [{ e, anchor: [p.anchor[0] * k, p.anchor[1] * ky] as const }];
    });
    const sized = shown.map((n) => ({ ...n, size: { w: n.e.root.offsetWidth, h: n.e.root.offsetHeight } }));
    for (const { e, anchor, size } of sized) {
      if (e.kind === "popup") {
        const { rect, side } = placePopup({ anchor, side: e.spec.side, size, stage, gap: GAP });
        attr(e.root, "data-side", side);
        css(e.root, "transform", `translate(${String(rect.x)}px, ${String(rect.y)}px)`);
      } else {
        const rect = placeButtons({ anchor, corner: e.spec.corner, size, stage });
        css(e.root, "transform", `translate(${String(rect.x)}px, ${String(rect.y)}px)`);
      }
    }
  }
}

/** The inline style values the layer last wrote, per element: compared with what it would write, not with the browser's serialization of it. */
const written = new WeakMap<HTMLElement, Map<string, string>>();

/** Set an inline style property only when it differs from what the layer last wrote there. */
function css(...[el, property, value]: [HTMLElement, string, string]): void {
  const last = written.get(el) ?? new Map<string, string>();
  if (last.get(property) === value) return;
  last.set(property, value);
  written.set(el, last);
  el.style.setProperty(property, value);
}

/** Set an attribute (or remove it, for undefined) only when it changes. */
function attr(...[el, name, value]: [Element, string, string | undefined]): void {
  if (el.getAttribute(name) === (value ?? null)) return;
  if (value === undefined) el.removeAttribute(name);
  else el.setAttribute(name, value);
}

/** Whether a plain wheel over a popup's body would scroll that body (it then keeps the wheel). */
export function cardScrolls(e: WheelEvent): boolean {
  const body = typeof Element !== "undefined" && e.target instanceof Element ? e.target.closest(".dapple-popup-body") : null;
  if (body === null || !(body instanceof HTMLElement)) return false;
  if (e.deltaY > 0) return body.scrollTop + body.clientHeight < body.scrollHeight - 1;
  if (e.deltaY < 0) return body.scrollTop > 0;
  return false;
}

/** Whether `target` (a focus or wheel event's) is inside `layer`. */
export function inLayer(layer: HTMLElement | undefined, target: EventTarget | null | undefined): boolean {
  if (layer === undefined || target === null || target === undefined || typeof Node === "undefined") return false;
  return target instanceof Node && layer.contains(target);
}
