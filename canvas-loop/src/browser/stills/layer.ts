// The under layer (plan:canvas-loop-tiles, Track 4): a still the host has an
// image for is shown as an `<img>` beneath a transparent canvas, moved as each
// canvas frame is submitted. `.cl-under` is the stage's first child, over the
// canvas's box at `z-index: -1` inside the stage's isolated stacking context,
// so the canvas, placed inputs, the keyboard pill and the HTML layer keep
// their stacking. Its background is the canvas's own color with the frame's
// background color painted over it. While it shows, the stage's `cl-stage-under` class makes the
// canvas's background transparent; hiding it (a lost device, a failed
// figure, a frame with no under still) restores it. figure.css styles it.
import type { StillsDecl } from "../../core/tea.js";
import { DEFAULT_STILL_SCALE, stillTexels } from "../../scene/stills/decl.js";
import { underTransform } from "../../scene/stills/under-frame.js";
import type { SubmittedUnder } from "../../scene/stills/under-frame.js";

const SHOWN = "cl-stage-under";

/** Set a style property only when it changes, so a frame where nothing moved writes nothing. */
function css(el: HTMLElement, a: { property: string; value: string }): void {
  if (el.style.getPropertyValue(a.property) !== a.value) el.style.setProperty(a.property, a.value);
}

export class UnderLayer {
  readonly element: HTMLElement;
  readonly #canvas: HTMLCanvasElement;
  readonly #stills: StillsDecl;
  readonly #urls: Readonly<Record<string, string>>;
  readonly #images = new Map<string, HTMLImageElement>();
  /** The placement's `multiply`: a color over the shown image with `mix-blend-mode: multiply`, made the first time a frame sets one. */
  #multiply: HTMLElement | undefined;
  /** The last frame shown, placed again when the canvas's box changes size. */
  #last: SubmittedUnder | undefined;
  /**
   * Watches the canvas's box. A resize stretches the canvas's last frame to
   * the new box at once, and the frame drawn at the new size comes later.
   * Placing the shown frame again for the new box, in the same rendering
   * update, keeps the image registered with that stretched frame.
   */
  readonly #resized: ResizeObserver | undefined;
  #torn = false;

  /**
   * The layer for a figure whose host shows `urls` (still name → image URL);
   * undefined when the module declares none of them. A name the module does
   * not declare is the host's mistake: it warns and is left out.
   */
  static of(canvas: HTMLCanvasElement, a: { stills: StillsDecl | undefined; urls: Readonly<Record<string, string>> | undefined }): UnderLayer | undefined {
    if (a.urls === undefined || a.stills === undefined) return undefined;
    const stills = a.stills;
    const known = Object.entries(a.urls).filter(([name]) => {
      if (Object.hasOwn(stills, name)) return true;
      console.warn(`canvas-loop: stillImages names "${name}", which the sketch's stills do not declare; it is not shown`);
      return false;
    });
    return known.length === 0 ? undefined : new UnderLayer(canvas, { stills, urls: Object.fromEntries(known) });
  }

  private constructor(canvas: HTMLCanvasElement, a: { stills: StillsDecl; urls: Readonly<Record<string, string>> }) {
    this.#canvas = canvas;
    this.#stills = a.stills;
    this.#urls = a.urls;
    this.element = document.createElement("div");
    this.element.className = "cl-under";
    this.element.hidden = true;
    this.#resized = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => this.#reshow());
    this.#resized?.observe(canvas);
  }

  /** The stills the layer can show: what the scene surface reads as `stillImages`. */
  get names(): ReadonlySet<string> {
    return new Set(Object.keys(this.#urls));
  }

  /** A frame was submitted: show its under still where the canvas would have drawn it, or hide the layer for a frame with none. */
  submitted(under: SubmittedUnder | undefined): void {
    // Called inside the renderer's submit: a fault here must not fail the frame.
    try {
      this.#last = under;
      if (under === undefined) this.hide();
      else this.#show(under);
    } catch (error) {
      console.error("canvas-loop: the under layer failed to place a frame's still", error);
    }
  }

  #reshow(): void {
    try {
      if (this.#last !== undefined && !this.element.hidden) this.#show(this.#last);
    } catch (error) {
      console.error("canvas-loop: the under layer failed to follow a resize", error);
    }
  }

  #show(under: SubmittedUnder): void {
    const decl = this.#stills[under.still];
    const url = this.#urls[under.still];
    const stage = this.#canvas.parentElement;
    if (this.#torn || decl === undefined || url === undefined || stage === null) return;
    if (this.element.parentElement !== stage) stage.prepend(this.element);
    const c = this.#canvas;
    css(this.element, { property: "left", value: `${String(c.offsetLeft)}px` });
    css(this.element, { property: "top", value: `${String(c.offsetTop)}px` });
    css(this.element, { property: "width", value: `${String(c.offsetWidth)}px` });
    css(this.element, { property: "height", value: `${String(c.offsetHeight)}px` });
    // The frame's color over the layer's own backing (the canvas's #05070d, figure.css), as the live canvas paints it over its CSS background.
    css(this.element, { property: "background-image", value: under.background === undefined ? "" : `linear-gradient(${under.background}, ${under.background})` });
    const scale = decl.scale ?? DEFAULT_STILL_SCALE;
    const img = this.#image(under.still, { url, texels: stillTexels({ width: decl.width, height: decl.height, scale }) });
    const t = underTransform({ matrix: under.matrix, backing: under, box: { width: c.clientWidth, height: c.clientHeight }, still: { scale } });
    css(img, { property: "transform", value: `translate(${String(t.translate[0])}px, ${String(t.translate[1])}px) scale(${String(t.scale[0])}, ${String(t.scale[1])})` });
    for (const [name, other] of this.#images) if (other.hidden !== (name !== under.still)) other.hidden = name !== under.still;
    this.#multiplyOver(under.multiply, { size: img.style, transform: img.style.getPropertyValue("transform") });
    if (this.element.hidden) this.element.hidden = false;
    if (!stage.classList.contains(SHOWN)) stage.classList.add(SHOWN);
  }

  /** The multiply color over the image's rectangle only, as the canvas multiplies the still's colors and not the background. */
  #multiplyOver(color: string | undefined, a: { size: CSSStyleDeclaration; transform: string }): void {
    if (color === undefined) {
      if (this.#multiply !== undefined && !this.#multiply.hidden) this.#multiply.hidden = true;
      return;
    }
    if (this.#multiply === undefined) {
      this.#multiply = document.createElement("div");
      this.#multiply.className = "cl-under-multiply";
      this.element.append(this.#multiply);
    }
    const m = this.#multiply;
    css(m, { property: "width", value: a.size.getPropertyValue("width") });
    css(m, { property: "height", value: a.size.getPropertyValue("height") });
    css(m, { property: "transform", value: a.transform });
    css(m, { property: "background-color", value: color });
    if (m.hidden) m.hidden = false;
  }

  /** The still's `<img>`, made the first time it is placed, at its natural size in texels. */
  #image(name: string, a: { url: string; texels: { width: number; height: number } }): HTMLImageElement {
    const had = this.#images.get(name);
    if (had !== undefined) return had;
    const img = document.createElement("img");
    img.alt = "";
    img.decoding = "async";
    img.draggable = false;
    img.style.setProperty("width", `${String(a.texels.width)}px`);
    img.style.setProperty("height", `${String(a.texels.height)}px`);
    img.src = a.url;
    this.#images.set(name, img);
    // Before the multiply color, which goes over whichever image shows.
    this.element.prepend(img);
    return img;
  }

  /** Hide the layer and give the canvas its background back (a lost device, a failed figure, a frame with no under still). The next frame with one shows it again. */
  hide(): void {
    this.#last = undefined;
    if (!this.element.hidden) this.element.hidden = true;
    this.#canvas.parentElement?.classList.remove(SHOWN);
  }

  /** Teardown: remove the layer and its images. Idempotent. */
  remove(): void {
    this.#torn = true;
    this.#resized?.disconnect();
    this.hide();
    this.element.remove();
    this.#images.clear();
  }
}
