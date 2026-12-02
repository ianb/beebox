// The under layer (plan:canvas-loop-tiles, Track 4; tiles,
// plan:canvas-loop-tiles-phase2.subplan, Track 2): a still the host has built tiles
// for is shown as `<img>` tiles beneath a transparent canvas, moved as each
// canvas frame is submitted (stills/tiles.ts). `.cl-under` is the stage's
// first child, over the canvas's box at `z-index: -1` inside the stage's
// isolated stacking context, so the canvas, placed inputs, the keyboard pill
// and the HTML layer keep their stacking. Its background is the canvas's own
// color with the frame's background color painted over it, so a tile not yet
// loaded shows the coarser level or that color. While it shows, the stage's
// `cl-stage-under` class makes the canvas's background transparent; hiding it
// (a lost device, a failed figure, a frame with no under still) restores it.
// figure.css styles it.
import type { StillsDecl } from "../../core/tea.js";
import type { SubmittedUnder } from "../../scene/stills/under-frame.js";
import { StillTiles, TileLoads, css } from "./tiles.js";

const SHOWN = "cl-stage-under";

/** What a host passes per still: the URL of the still's tile directory, ending in `/`. */
export interface StillImage {
  readonly tiles: string;
}

export class UnderLayer {
  readonly element: HTMLElement;
  readonly #canvas: HTMLCanvasElement;
  readonly #stills: StillsDecl;
  readonly #images: Readonly<Record<string, StillImage>>;
  readonly #shown = new Map<string, StillTiles>();
  /** A tile that shows may complete the coarsest level, which the multiply color waits for. */
  readonly #loads = new TileLoads({ shown: () => this.#reshow() });
  /** The placement's `multiply`: a color over the still's rectangle with `mix-blend-mode: multiply`, made the first time a frame sets one. */
  #multiply: HTMLElement | undefined;
  /** The last frame shown, placed again when the canvas's box changes size. */
  #last: SubmittedUnder | undefined;
  /**
   * Watches the canvas's box. A resize stretches the canvas's last frame to
   * the new box at once, and the frame drawn at the new size comes later.
   * Placing the shown frame again for the new box, in the same rendering
   * update, keeps the tiles registered with that stretched frame.
   */
  readonly #resized: ResizeObserver | undefined;
  #torn = false;

  /**
   * The layer for a figure whose host shows `images` (still name → tile
   * directory); undefined when the module declares none of them. A name the
   * module does not declare, or a directory URL without its trailing `/`,
   * is the host's mistake: it warns and is left out.
   */
  static of(canvas: HTMLCanvasElement, a: { stills: StillsDecl | undefined; images: Readonly<Record<string, StillImage>> | undefined }): UnderLayer | undefined {
    if (a.images === undefined || a.stills === undefined) return undefined;
    const stills = a.stills;
    const known = Object.entries(a.images).filter(([name, image]) => {
      if (!Object.hasOwn(stills, name)) console.warn(`canvas-loop: stillImages names "${name}", which the sketch's stills do not declare; it is not shown`);
      else if (!image.tiles.endsWith("/")) console.warn(`canvas-loop: stillImages["${name}"].tiles must be the still's tile directory, ending in "/"; got "${image.tiles}"; it is not shown`);
      else return true;
      return false;
    });
    return known.length === 0 ? undefined : new UnderLayer(canvas, { stills, images: Object.fromEntries(known) });
  }

  private constructor(canvas: HTMLCanvasElement, a: { stills: StillsDecl; images: Readonly<Record<string, StillImage>> }) {
    this.#canvas = canvas;
    this.#stills = a.stills;
    this.#images = a.images;
    this.element = document.createElement("div");
    this.element.className = "cl-under";
    this.element.hidden = true;
    this.#resized = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(() => this.#reshow());
    this.#resized?.observe(canvas);
  }

  /** The stills the layer can show: what the scene surface reads as `stillImages`. */
  get names(): ReadonlySet<string> {
    return new Set(Object.keys(this.#images));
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
    const stage = this.#canvas.parentElement;
    if (this.#torn || stage === null) return;
    const tiles = this.#tiles(under.still);
    if (tiles === undefined) return;
    if (this.element.parentElement !== stage) stage.prepend(this.element);
    const c = this.#canvas;
    css(this.element, { property: "left", value: `${String(c.offsetLeft)}px` });
    css(this.element, { property: "top", value: `${String(c.offsetTop)}px` });
    css(this.element, { property: "width", value: `${String(c.offsetWidth)}px` });
    css(this.element, { property: "height", value: `${String(c.offsetHeight)}px` });
    // The frame's color over the layer's own backing (the canvas's #05070d, figure.css), as the live canvas paints it over its CSS background.
    css(this.element, { property: "background-image", value: under.background === undefined ? "" : `linear-gradient(${under.background}, ${under.background})` });
    const placed = tiles.place(under, { box: { width: c.clientWidth, height: c.clientHeight } });
    for (const [name, other] of this.#shown) {
      if (name === under.still || other.element.hidden) continue;
      other.element.hidden = true;
      other.park();
      other.dropUnfinished();
    }
    if (tiles.element.hidden) tiles.element.hidden = false;
    this.#loads.replace(placed.queue);
    // Over a still whose coarsest level has not loaded, the color would tint the bare background.
    this.#multiplyOver(tiles.coarseShown ? under.multiply : undefined, placed.top);
    if (this.element.hidden) this.element.hidden = false;
    if (!stage.classList.contains(SHOWN)) stage.classList.add(SHOWN);
  }

  /** The multiply color over the still's declared rectangle only, as the canvas multiplies the still's colors and not the background. */
  #multiplyOver(color: string | undefined, top: { transform: string; width: number; height: number }): void {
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
    css(m, { property: "width", value: `${String(top.width)}px` });
    css(m, { property: "height", value: `${String(top.height)}px` });
    css(m, { property: "transform", value: top.transform });
    css(m, { property: "background-color", value: color });
    if (m.hidden) m.hidden = false;
  }

  /** The still's tiles, made the first time it is placed; undefined for a still the host has none of. */
  #tiles(name: string): StillTiles | undefined {
    const had = this.#shown.get(name);
    if (had !== undefined) return had;
    const decl = this.#stills[name];
    const image = this.#images[name];
    if (decl === undefined || image === undefined) return undefined;
    const tiles = new StillTiles({ name, decl, base: image.tiles });
    this.#shown.set(name, tiles);
    // Beneath the multiply color, which goes over whichever still shows.
    this.element.prepend(tiles.element);
    return tiles;
  }

  /** Hide the layer and give the canvas its background back (a lost device, a failed figure, a frame with no under still); tiles not yet loaded are dropped. The next frame with one shows it again. */
  hide(): void {
    this.#last = undefined;
    this.#loads.replace([]);
    for (const tiles of this.#shown.values()) tiles.dropUnfinished();
    if (!this.element.hidden) this.element.hidden = true;
    this.#canvas.parentElement?.classList.remove(SHOWN);
  }

  /** Teardown: remove the layer and its tiles, and ignore loads still in flight. Idempotent. */
  remove(): void {
    this.#torn = true;
    this.#resized?.disconnect();
    this.hide();
    this.#loads.teardown();
    this.element.remove();
    this.#shown.clear();
  }
}
