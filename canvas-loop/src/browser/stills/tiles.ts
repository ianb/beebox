// One built still's tiles in the under layer (plan:canvas-loop-tiles-phase2.subplan,
// Track 2). Each level is a `.cl-under-level` container (`data-level` k)
// placed by `underTransform` at its own scale and sized to the declared
// rectangle in its texels, so it clips its tiles to the rectangle. The
// coarsest level's tiles are all attached, beneath; the level nearest the
// frame's zoom has the tiles in view plus one tile of margin attached, and
// every other level none. A tile is an `<img>` at its texel offset and size
// (overlap included), hidden until it has loaded. Loads go through
// `TileLoads`: at most 6 at a time, the coarsest level first and then the
// tiles nearest the view's center. A tile that fails stays out and the
// coarser level shows there; the console warns once per still.
import type { StillDecl } from "../../core/tea.js";
import { DEFAULT_STILL_SCALE, TILE, stillLevels, tileRect } from "../../scene/stills/decl.js";
import type { StillLevel } from "../../scene/stills/decl.js";
import { stillTileFile } from "../../scene/stills/manifest.js";
import { allTiles, levelFor, tilesByDistance, tilesInView } from "../../scene/stills/tile-view.js";
import type { TileRange } from "../../scene/stills/tile-view.js";
import { underTransform } from "../../scene/stills/under-frame.js";
import type { SubmittedUnder, UnderImageTransform } from "../../scene/stills/under-frame.js";

/** At most this many tile requests in flight (WebKit bug 302801: many parallel decodes can crash iOS Safari). */
export const TILE_LOADS = 6;

/** One tile's `<img>` and where its load stands. */
export interface Tile {
  readonly img: HTMLImageElement;
  readonly url: string;
  state: "queued" | "loading" | "shown" | "dropped";
  readonly failed: (error: unknown) => void;
}

/** Set a style property only when it changes, so a frame where nothing moved writes nothing. */
export function css(el: HTMLElement, a: { property: string; value: string }): void {
  if (el.style.getPropertyValue(a.property) !== a.value) el.style.setProperty(a.property, a.value);
}

const transformOf = (t: UnderImageTransform): string => `translate(${String(t.translate[0])}px, ${String(t.translate[1])}px) scale(${String(t.scale[0])}, ${String(t.scale[1])})`;

/**
 * Load `url` into `img`: resolves on its `load` event, rejects on `error`.
 * Not `img.decode()`: on the map, tiles loaded with `decode()` left about
 * 180 MB of decoded images in the page after a pan and pinch, against about
 * 100 MB with load events.
 */
function loaded(img: HTMLImageElement, url: string): Promise<void> {
  return new Promise((resolve, reject) => {
    img.addEventListener("load", () => resolve(), { once: true });
    img.addEventListener("error", (event) => reject(new TileLoadError({ url, event })), { once: true });
    img.src = url;
  });
}

/** A tile image that did not load (a 404 after a sweep, the network). */
class TileLoadError extends Error {
  name = "TileLoadError";
  readonly event: unknown;
  constructor(options: { url: string; event: unknown }) {
    super(`canvas-loop: tile ${options.url} did not load`);
    this.event = options.event;
  }
}

/**
 * The tile loads of one under layer: a queue that each frame replaces, at
 * most `TILE_LOADS` in flight. A tile shows once it has loaded;
 * a load that settles after its tile was dropped, or after teardown, is
 * ignored.
 */
export class TileLoads {
  #queue: Tile[] = [];
  #inFlight = 0;
  #torn = false;
  readonly #shown: () => void;

  /** `shown` is called after each tile shows. */
  constructor(a: { shown: () => void }) {
    this.#shown = a.shown;
  }

  /** Load `queue` in order: queued work not in it is dropped. */
  replace(queue: Tile[]): void {
    this.#queue = queue;
    this.#pump();
  }

  /** Teardown: drop queued work and ignore every load still in flight. */
  teardown(): void {
    this.#torn = true;
    this.#queue = [];
  }

  #pump(): void {
    while (!this.#torn && this.#inFlight < TILE_LOADS) {
      const tile = this.#queue.shift();
      if (tile === undefined) return;
      if (tile.state !== "queued") continue;
      tile.state = "loading";
      this.#inFlight++;
      loaded(tile.img, tile.url).then(
        () => this.#settled(tile, undefined),
        (error: unknown) => this.#settled(tile, { error }),
      );
    }
  }

  #settled(tile: Tile, failure: { error: unknown } | undefined): void {
    this.#inFlight--;
    if (this.#torn) return;
    if (tile.state === "loading") {
      if (failure === undefined) {
        tile.state = "shown";
        tile.img.hidden = false;
        this.#shown();
      } else {
        tile.state = "dropped";
        tile.img.remove();
        tile.failed(failure.error);
      }
    }
    this.#pump();
  }
}

/** One level's container and its attached tiles by `col-row`. */
interface LevelBox {
  readonly level: StillLevel;
  readonly el: HTMLElement;
  readonly tiles: Map<string, Tile>;
}

/** One built still's level containers and tiles, inside its `.cl-under-still` wrapper. */
export class StillTiles {
  readonly element: HTMLElement;
  readonly #name: string;
  readonly #decl: StillDecl & { scale: number };
  readonly #base: string;
  readonly #boxes: LevelBox[];
  /** Tiles that failed to load, `k/col-row`: never requested again. */
  readonly #failed = new Set<string>();
  #warned = false;

  /** `base` is the still's tile directory URL, ending in `/`. */
  constructor(a: { name: string; decl: StillDecl; base: string }) {
    this.#name = a.name;
    this.#decl = { ...a.decl, scale: a.decl.scale ?? DEFAULT_STILL_SCALE };
    this.#base = a.base;
    this.element = document.createElement("div");
    this.element.className = "cl-under-still";
    // Coarsest first, so finer levels lie above it.
    this.#boxes = stillLevels(this.#decl).map((level) => ({ level, el: document.createElement("div"), tiles: new Map<string, Tile>() })).toReversed();
    for (const box of this.#boxes) {
      box.el.className = "cl-under-level";
      box.el.setAttribute("data-level", String(box.level.k));
      css(box.el, { property: "width", value: `${String(this.#decl.width * box.level.scale)}px` });
      css(box.el, { property: "height", value: `${String(this.#decl.height * box.level.scale)}px` });
      box.el.hidden = true;
      this.element.append(box.el);
    }
  }

  /**
   * Place the still for a frame shown in a `box` of CSS pixels: attach and
   * remove tiles, and return the tiles still to load in the order to load
   * them, and level 0's transform and the declared rectangle in its texels.
   */
  place(under: SubmittedUnder, a: { box: { width: number; height: number } }): { queue: Tile[]; top: { transform: string; width: number; height: number } } {
    const coarsest = this.#boxes.length - 1;
    const k = levelFor({ matrix: under.matrix, ratio: under.ratio, scale: this.#decl.scale, coarsest });
    const queue: Tile[] = [];
    for (const box of this.#boxes) {
      const shown = box.level.k === k || box.level.k === coarsest;
      if (!shown) {
        this.#keep(box, undefined);
        continue;
      }
      const t = underTransform({ matrix: under.matrix, backing: under, box: a.box, still: { scale: box.level.scale } });
      css(box.el, { property: "transform", value: transformOf(t) });
      // A finer level waits for the coarsest (attached first, above): its tiles would otherwise show before the night multiply can cover the still.
      const hide = box.level.k !== coarsest && !this.#coarseSettled();
      if (box.el.hidden !== hide) box.el.hidden = hide;
      const range = box.level.k === coarsest ? allTiles(box.level) : tilesInView(box.level, { t, box: a.box });
      this.#keep(box, range);
      for (const at of tilesByDistance(range, { t, box: a.box })) {
        const tile = box.tiles.get(`${String(at.col)}-${String(at.row)}`);
        if (tile?.state === "queued") queue.push(tile);
      }
    }
    const top = transformOf(underTransform({ matrix: under.matrix, backing: under, box: a.box, still: { scale: this.#decl.scale } }));
    return { queue, top: { transform: top, width: this.#decl.width * this.#decl.scale, height: this.#decl.height * this.#decl.scale } };
  }

  /** No coarsest-level tile is still to load (each shown, or failed and removed). */
  #coarseSettled(): boolean {
    const coarse = this.#boxes[0];
    return coarse === undefined || [...coarse.tiles.values()].every((tile) => tile.state === "shown");
  }

  /** Whether the coarsest level's tiles have loaded (those that failed left out): until then the still's rectangle shows the frame's background. */
  get coarseShown(): boolean {
    const coarse = this.#boxes[0];
    return coarse !== undefined && coarse.tiles.size > 0 && [...coarse.tiles.values()].every((tile) => tile.state === "shown");
  }

  /** Remove every tile not yet shown, so a load still in flight can neither show it nor mark it failed; shown tiles stay. A later frame asks for them again. */
  dropUnfinished(): void {
    for (const box of this.#boxes) {
      for (const [key, tile] of box.tiles) {
        if (tile.state === "shown") continue;
        tile.state = "dropped";
        tile.img.remove();
        box.tiles.delete(key);
      }
    }
  }

  /** The still is not shown: only its coarsest level's tiles stay attached. */
  park(): void {
    for (const box of this.#boxes.slice(1)) this.#keep(box, undefined);
  }

  /** Attach the tiles of `range` that are missing (queued, hidden) and remove the rest; with no range, remove all and hide the level. */
  #keep(box: LevelBox, range: TileRange | undefined): void {
    for (const [key, tile] of box.tiles) {
      const [col = -1, row = -1] = key.split("-").map(Number);
      if (range !== undefined && col >= range.col0 && col <= range.col1 && row >= range.row0 && row <= range.row1) continue;
      tile.state = "dropped";
      tile.img.remove();
      box.tiles.delete(key);
    }
    if (range === undefined) {
      if (!box.el.hidden) box.el.hidden = true;
      return;
    }
    for (let row = range.row0; row <= range.row1; row++) {
      for (let col = range.col0; col <= range.col1; col++) {
        const key = `${String(col)}-${String(row)}`;
        if (!box.tiles.has(key) && !this.#failed.has(`${String(box.level.k)}/${key}`)) box.tiles.set(key, this.#tile(box, { col, row }));
      }
    }
  }

  #tile(box: LevelBox, at: { col: number; row: number }): Tile {
    const rect = tileRect(box.level, at);
    const img = document.createElement("img");
    img.alt = "";
    img.decoding = "async";
    img.draggable = false;
    img.hidden = true;
    img.style.setProperty("left", `${String(at.col * TILE)}px`);
    img.style.setProperty("top", `${String(at.row * TILE)}px`);
    img.style.setProperty("width", `${String(rect.width)}px`);
    img.style.setProperty("height", `${String(rect.height)}px`);
    box.el.append(img);
    const url = `${this.#base}${stillTileFile({ k: box.level.k, ...at })}`;
    return {
      img,
      url,
      state: "queued",
      failed: (error) => {
        const key = `${String(at.col)}-${String(at.row)}`;
        this.#failed.add(`${String(box.level.k)}/${key}`);
        if (box.tiles.get(key)?.img === img) box.tiles.delete(key);
        if (this.#warned) return;
        this.#warned = true;
        console.warn(`canvas-loop: still "${this.#name}": tile ${url} did not load; a coarser level shows there (later failures of this still are not reported)`, error);
      },
    };
  }
}
