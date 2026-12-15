// Strokes kept as data, drawn through a chain of symbols: drag to paint.
// Each finished stroke is a list of pointer points. Symbol `layer-N` places
// `layer-(N-1)` and adds stroke N, so finishing a stroke costs one stroke,
// not the whole page, and each tick draws one symbol plus the stroke in
// progress. Linked from docs/brush-gestures.md and
// docs/draw-symbols.md.
import type { AcceptsDecl, DeepReadonly, Drawing, Msg, ParamValues, ParamsDecl, PointerMsg, RootDrawing, UpdateTools, Vec2, DrawTools } from "@ianb/dapple";

const COLORS = { ochre: "#c98a2b", indigo: "#2f3f73", madder: "#a8382f", sap: "#4d7a3a" } as const;

const params = {
  color: { type: "select", options: ["indigo", "ochre", "madder", "sap"], default: "indigo", label: "Color" },
} as const satisfies ParamsDecl;

export const accepts = { pointer: ["drag"], params } as const satisfies AcceptsDecl;

export const size = { width: 560, height: 380 };

interface Stroke {
  color: string;
  points: readonly Vec2[];
}

export interface Model {
  strokes: readonly Stroke[];
  /** The stroke under the pointer, while the button is down. */
  wet: Stroke | null;
}

export function init(_u: UpdateTools<typeof accepts>): Model {
  return { strokes: [], wet: null };
}

function onPointer(model: DeepReadonly<Model>, msg: PointerMsg, u: UpdateTools<typeof accepts>): Model {
  switch (msg.phase) {
    case "down":
      u.handled("start");
      return { ...model, wet: { color: COLORS[u.params.color], points: [[msg.x, msg.y]] } };
    case "move":
      if (model.wet === null) return model;
      u.handled("paint");
      return { ...model, wet: { ...model.wet, points: [...model.wet.points, [msg.x, msg.y]] } };
    case "up":
      if (model.wet === null) return model;
      u.handled("finish");
      return { strokes: [...model.strokes, model.wet], wet: null };
    case "leave":
      return model;
  }
}

export function update(model: DeepReadonly<Model>, msg: Msg<typeof accepts>, u: UpdateTools<typeof accepts>): Model {
  return onPointer(model, msg, u);
}

function paint(d: DrawTools, stroke: DeepReadonly<Stroke>, seed: number): Drawing {
  return stroke.points.length > 1 && d.curve(stroke.points, false, { stroke: stroke.color, strokeWidth: 22, brush: { preset: "bristle", lightJitter: 0.06 }, gesture: { seed } });
}

/** The paper and the first `count` strokes: the symbol before it, plus one stroke. */
function layer(d: DrawTools, strokes: DeepReadonly<Stroke[]>, count: number): Drawing {
  const symbol = d.symbol({ key: `layer-${count}`, width: d.width, height: d.height }, () => {
    const stroke = strokes[count - 1];
    return stroke === undefined ? d.background("#f2ebdc") : [layer(d, strokes, count - 1), paint(d, stroke, count)];
  });
  return d.use(symbol, 0, 0);
}

export function draw(d: DrawTools, model: DeepReadonly<Model>, _p: ParamValues<typeof params>): RootDrawing {
  return [
    layer(d, model.strokes, model.strokes.length),
    model.wet !== null && paint(d, model.wet, model.strokes.length + 1),
  ];
}
