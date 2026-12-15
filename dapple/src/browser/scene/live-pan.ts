// A live SVG's pan and zoom moved by the compositor (history/2026-12-12-svg-plan.md, stage 4).
// Every layer inside the camera's <g> repeats its transform, so a pan that
// set it would make Chrome raster every layer again, every frame. Instead the
// DOM keeps the camera where it was (the anchor) and those layers are moved
// by a CSS transform, the difference between the camera now and the anchor:
// exact for everything inside the camera, and the compositor moves a layer
// without rastering it. The layers are drawn larger than the view by a margin
// (`oversize`), so what a pan brings in is there. When the camera has held
// still for `SETTLE_MS`, or moves past the margin, or zooms by more than half
// again, the anchor is set to the camera (one raster, sharp at the new zoom).
import type { Mat } from "../../scene/nodes.js";
import { transformed } from "../../scene/bounds.js";
import { invert, mul } from "../../scene/mat.js";

/** How long the camera holds still before the anchor follows it. */
const SETTLE_MS = 150;
/** Zoom farther than this from the anchor and the anchor follows at once (the layers are rastered at the anchor's zoom). */
const MAX_ZOOM = 1.5;

/** The figure's size: the scene's, and on the page in CSS pixels. */
export interface FigureBox {
  readonly sceneW: number;
  readonly sceneH: number;
  readonly cssW: number;
  readonly cssH: number;
}

/** Where a layer goes: drawn larger than the figure by a margin on each side, half the figure's size. */
export function oversize(b: FigureBox): { readonly style: string; readonly viewBox: string; readonly mx: number; readonly my: number } {
  if (b.cssW <= 0 || b.cssH <= 0) return { style: "left:0;top:0;width:100%;height:100%", viewBox: `0 0 ${String(b.sceneW)} ${String(b.sceneH)}`, mx: 0, my: 0 };
  const mx = b.cssW / 2;
  const my = b.cssH / 2;
  const sx = (mx * b.sceneW) / b.cssW;
  const sy = (my * b.sceneH) / b.cssH;
  return {
    style: `left:${String(-mx)}px;top:${String(-my)}px;width:${String(b.cssW + 2 * mx)}px;height:${String(b.cssH + 2 * my)}px;transform-origin:${String(mx)}px ${String(my)}px`,
    viewBox: `${String(-sx)} ${String(-sy)} ${String(b.sceneW + 2 * sx)} ${String(b.sceneH + 2 * sy)}`,
    mx,
    my,
  };
}

/** A `matrix(a b c d e f)` transform attribute as a matrix. */
export function parseMatrix(t: string): Mat | undefined {
  const m = /^matrix\(([^)]*)\)$/.exec(t);
  const parts = m?.[1]?.trim().split(/[\s,]+/).map(Number);
  if (parts?.length !== 6 || parts.some((n) => !Number.isFinite(n))) return undefined;
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = parts;
  return [a, b, c, d, e, f];
}

/** This frame's camera, as the DOM keeps it, and the CSS transform for the layers inside it ("" for none). */
export interface PanFrame {
  readonly keep: string | undefined;
  readonly css: string;
}

export class Pan {
  readonly #settled: () => void;
  #anchor: string | undefined;
  #anchorM: Mat | undefined;
  #latest: string | undefined;
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** `settled` is called when the anchor should follow the camera (`settle`), after it held still. */
  constructor(settled: () => void) {
    this.#settled = settled;
  }

  /** The camera's transform this frame (undefined: no camera, or one the compositor cannot move). */
  update(...[cam, box]: [cam: string | undefined, box: FigureBox]): PanFrame {
    const m = cam === undefined ? undefined : parseMatrix(cam);
    if (cam === undefined || m === undefined || box.cssW <= 0 || box.cssH <= 0 || box.sceneW <= 0 || box.sceneH <= 0) return this.#follow(cam);
    if (this.#anchor === undefined || this.#anchorM === undefined) return this.#follow(cam);
    if (cam !== this.#latest) {
      this.#latest = cam;
      clearTimeout(this.#timer);
      this.#timer = setTimeout(this.#settled, SETTLE_MS);
    }
    if (cam === this.#anchor) return { keep: cam, css: "" };
    const inv = invert(this.#anchorM);
    if (inv === undefined) return this.#follow(cam);
    // The camera now = s · anchor, so s moves what the anchor drew to where the camera draws it.
    const s = mul(m, inv);
    const zoom = Math.sqrt(Math.abs(s[0] * s[3] - s[1] * s[2]));
    const o = oversize(box);
    const kx = box.cssW / box.sceneW;
    const ky = box.cssH / box.sceneH;
    const back = invert(s);
    if (back === undefined || zoom > MAX_ZOOM || zoom < 1 / MAX_ZOOM) return this.#follow(cam);
    const view = transformed(back, { x0: 0, y0: 0, x1: box.sceneW, y1: box.sceneH });
    if (!(view.x0 >= -o.mx / kx && view.x1 <= box.sceneW + o.mx / kx &&
          view.y0 >= -o.my / ky && view.y1 <= box.sceneH + o.my / ky)) return this.#follow(cam);
    return { keep: this.#anchor, css: `matrix(${String(s[0])}, ${String((s[1] * ky) / kx)}, ${String((s[2] * kx) / ky)}, ${String(s[3])}, ${String(s[4] * kx)}, ${String(s[5] * ky)})` };
  }

  /** The anchor follows the camera; returns it. */
  settle(): string | undefined {
    clearTimeout(this.#timer);
    this.#timer = undefined;
    return this.#follow(this.#latest).keep;
  }

  cancel(): void {
    clearTimeout(this.#timer);
    this.#timer = undefined;
  }

  #follow(cam: string | undefined): PanFrame {
    this.#anchor = cam;
    this.#latest = cam;
    this.#anchorM = cam === undefined ? undefined : parseMatrix(cam);
    return { keep: cam, css: "" };
  }
}
