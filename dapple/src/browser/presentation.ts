import type { AttachFigureOptions } from "./mount.js";
import { SketchMountError } from "../scene/errors.js";

type Presentation = Pick<AttachFigureOptions, "manifest" | "renderer" | "reducedMotion" | "onWakeChange">;

export function presentationOptions(opts: { [K in keyof Presentation]?: Presentation[K] | undefined }): Presentation {
  return {
    ...(opts.renderer && { renderer: opts.renderer }),
    ...(opts.manifest && { manifest: opts.manifest }),
    ...(opts.reducedMotion !== undefined && { reducedMotion: opts.reducedMotion }),
    ...(opts.onWakeChange && { onWakeChange: opts.onWakeChange }),
  };
}

export function present(canvas: HTMLCanvasElement, opts: Presentation) {
  const preferred = opts.manifest?.renderers?.preferred;
  if (preferred !== undefined && preferred !== "svg" && preferred !== "gpu") throw new SketchMountError({ detail: "renderers.preferred must be gpu or svg" });
  const renderer: Presentation["renderer"] = opts.renderer ?? preferred;
  const description = opts.manifest?.description;
  const previous = canvas.getAttribute("aria-description");
  if (description) canvas.setAttribute("aria-description", description);
  return {
    renderer,
    restore() {
      if (!description || canvas.getAttribute("aria-description") !== description) return;
      if (previous === null) canvas.removeAttribute("aria-description");
      else canvas.setAttribute("aria-description", previous);
    },
  };
}
