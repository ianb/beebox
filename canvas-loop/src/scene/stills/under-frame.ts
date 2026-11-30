// What a host that shows an under still as an image needs of each frame
// (plan:canvas-loop-tiles, Track 4): the scene the canvas presents in its place
// (the foreground group's children, with no background and no still), the
// frame's under placement as it is submitted, and where the image goes.
// DOM-free: the browser surface and the DOM layer share it, and tests run it
// in Node.
import { GpuRenderError } from "../errors.js";
import { mul, snapPlacement } from "../mat.js";
import type { Mat, Scene } from "../nodes.js";
import type { SubmittedFrame } from "../../gpu/renderer.js";
import type { UnderPlacement } from "./under-shape.js";

/** A submitted frame's under placement, with the canvas texture's size in device pixels and the ratio it was drawn at. */
export interface SubmittedUnder extends UnderPlacement {
  readonly width: number;
  readonly height: number;
  readonly ratio: number;
}

/** Where an under still's image goes, in CSS pixels of the canvas's displayed box: translate, then scale (origin top left). */
export interface UnderImageTransform {
  readonly translate: readonly [number, number];
  readonly scale: readonly [number, number];
}

/**
 * The image's transform for a frame: `matrix` maps still units to canvas
 * logical pixels, the frame was drawn into `backing` (device pixels, at
 * `ratio`), and the canvas is shown at `box` CSS pixels. The device
 * translation is snapped as the renderer snaps a placement's, so the image
 * lands where the live still would. The image holds `scale` texels per still
 * unit.
 */
export function underTransform(a: { matrix: Mat; backing: { width: number; height: number; ratio: number }; box: { width: number; height: number }; still: { scale: number } }): UnderImageTransform {
  const { ratio } = a.backing;
  // As the renderer: the canvas's device scale times the placement's matrix, its translation snapped.
  const at = snapPlacement(mul([ratio, 0, 0, ratio, 0, 0], a.matrix), { x: 0, y: 0 });
  const kx = a.box.width / a.backing.width;
  const ky = a.box.height / a.backing.height;
  const perTexel = at[0] / a.still.scale;
  return { translate: [at[4] * kx, at[5] * ky], scale: [perTexel * kx, perTexel * ky] };
}

/**
 * The scene the canvas presents while the still is an image beneath it: the
 * foreground group's children in place of the group (over a transparent
 * canvas the group's layer adds nothing), with neither the leading
 * background (the layer shows its color) nor the still's empty placement.
 * `scene` is a recorded frame of the under shape: `[background?, the v.at
 * chain, group?]`.
 */
export function foregroundOf(scene: Scene, under: UnderPlacement): Scene {
  const at = under.background === undefined ? 0 : 1;
  const [chain, group, ...more] = scene.children.slice(at);
  const shaped = (chain?.kind === "at" || chain?.kind === "place") && (group === undefined || group.kind === "group") && more.length === 0;
  if (!shaped) throw new GpuRenderError({ detail: `a frame with still "${under.still}" under the canvas is not [background?, the still's placement, group?] (${scene.children.map((n) => n.kind).join(", ")})` });
  return { width: scene.width, height: scene.height, children: group?.kind === "group" ? group.children : [] };
}

/**
 * The surface's side of an under layer: which recorded frames present their
 * foreground in place of the scene, and, as each presented frame is
 * submitted, its under placement handed to the host (`undefined` for a frame
 * the layer does not show).
 */
export class UnderScenes {
  readonly #images: ReadonlySet<string> | undefined;
  readonly #onUnder: ((under: SubmittedUnder | undefined) => void) | undefined;
  /** Each recorded scene's presented scene, and each presented scene's under placement. */
  readonly #shown = new WeakMap<Scene, Scene>();
  readonly #under = new WeakMap<Scene, UnderPlacement>();

  constructor(a: { images: ReadonlySet<string> | undefined; onUnder: ((under: SubmittedUnder | undefined) => void) | undefined }) {
    this.#images = a.images;
    this.#onUnder = a.onUnder;
  }

  /** The scene to present for a recorded frame: its foreground when its under still is shown as an image, else the scene itself. */
  shown(rec: { readonly scene: Scene; readonly under?: UnderPlacement }): Scene {
    const { scene, under } = rec;
    if (under === undefined || this.#onUnder === undefined || this.#images?.has(under.still) !== true) return scene;
    let shown = this.#shown.get(scene);
    if (shown === undefined) {
      shown = foregroundOf(scene, under);
      this.#shown.set(scene, shown);
      this.#under.set(shown, under);
    }
    return shown;
  }

  /** `present`'s `submitted`: the presented scene's under placement with the size it was drawn at, or none. */
  readonly submitted = (frame: SubmittedFrame): void => {
    const under = this.#under.get(frame.scene);
    this.#onUnder?.(under === undefined ? undefined : { ...under, width: frame.width, height: frame.height, ratio: frame.ratio });
  };
}
