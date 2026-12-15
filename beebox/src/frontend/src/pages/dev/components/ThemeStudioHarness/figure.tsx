/**
 * A real dapple figure with one control of each kind and the play
 * toolbar, mounted as a card mounts one, so theme-check measures the figure
 * library's own controls on each card material. It declares time, since
 * dapple shows the toolbar only for a figure that has time. Paused on tick
 * 0, so every screenshot draws the same canvas.
 */

import { mountFigure } from "@ianb/dapple/browser";
import type { AcceptsDecl, DeepReadonly, DrawTools, ParamValues, RootDrawing } from "@ianb/dapple";
import { FigureMount, figureFileHelpers, type FigureContext, type FigureSketch } from "../../../../components/FigureView/FigureMount";
import { useViewFileHelpers } from "../../../../hooks/useViewFileHelpers";

const accepts = {
  time: "always",
  params: {
    warmth: { type: "number", min: 0, max: 30, default: 20 },
    "show-labels": { type: "boolean", default: true },
    tray: { type: "select", options: ["seedlings", "cuttings"], default: "seedlings" },
    water: { type: "button" },
  },
} as const satisfies AcceptsDecl;

const FIGURE = {
  accepts,
  size: { width: 240, height: 80 },
  init: (): null => null,
  update: (model: DeepReadonly<null>): null => model,
  // eslint-disable-next-line max-params -- dapple's TEA contract fixes draw(d, model, params)
  draw: (d: DrawTools<typeof accepts>, _model: DeepReadonly<null>, p: ParamValues<typeof accepts.params>): RootDrawing => [
    d.background("#0b0e17"),
    d.circle(40 + p.warmth * 5, 40, 8, { fill: p.tray === "seedlings" ? "#86efac" : "#fb923c" }),
  ],
};

const sketch: FigureSketch = (_lib, { mount }) => mountFigure(mount, { module: FIGURE, autoplay: false, transport: true });

function reportError(error: unknown) { console.error("theme studio figure failed", error); }

export function StudioFigure() {
  const file = useViewFileHelpers("/api");
  const figure: FigureContext = { params: {}, data: {}, meta: {}, file: figureFileHelpers(file) };
  return <FigureMount runtime="dapple" sketch={sketch} figure={figure} onError={reportError} />;
}
